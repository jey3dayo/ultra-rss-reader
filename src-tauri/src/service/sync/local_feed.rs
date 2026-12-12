use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::article::Article;
use crate::domain::error::DomainError;
use crate::domain::feed::Feed;
use crate::domain::provider::{FeedIdentifier, ProviderKind, PullResult, PullScope, SyncCursor};
use crate::domain::types::{AccountId, ArticleId, FeedId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_article::{
    mark_muted_unread_as_read_for_feed_with_conn, mark_muted_unread_as_read_with_conn,
    upsert_articles_with_conn,
};
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::infra::provider::local::LocalProvider;
use crate::infra::provider::traits::FeedProvider;
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::sync_state::{
    normalize_http_etag_validator, normalize_http_last_modified_validator, SyncState,
    SyncStateRepository, SyncStateScopeKey,
};
use crate::service::app_error::{lock_db, AppError};
use crate::service::article_materializer::article_from_remote_entry;

use super::failure_log::{log_local_feed_fetch_failure, redacted_feed_host_class};
use super::provider_outcome::{LocalFeedSyncErrorKind, LocalFeedSyncStatus, ProviderSyncWarning};
use super::warnings::{AccountSyncWarningDetail, AccountSyncWarningKind};

const PRIVATE_ADDRESS_BLOCKED_MESSAGE: &str =
    crate::domain::url_policy::PRIVATE_URL_VALIDATION_MESSAGE;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct LocalFeedFailureRecord {
    error_kind: LocalFeedSyncErrorKind,
    attempted_at: String,
    diagnostic_id: String,
}

fn local_feed_error_kind(error: &DomainError) -> LocalFeedSyncErrorKind {
    match error {
        DomainError::Validation(message) if message == PRIVATE_ADDRESS_BLOCKED_MESSAGE => {
            LocalFeedSyncErrorKind::PrivateAddressBlocked
        }
        DomainError::Validation(_) => LocalFeedSyncErrorKind::Validation,
        DomainError::Network(_)
        | DomainError::ResponseHeaderTimeout { .. }
        | DomainError::RateLimit(_)
        | DomainError::RateLimitWithRetryAfter { .. } => LocalFeedSyncErrorKind::Network,
        DomainError::Parse(_) => LocalFeedSyncErrorKind::Parse,
        DomainError::Persistence(_) | DomainError::DatabasePersistence { .. } => {
            LocalFeedSyncErrorKind::Persistence
        }
        _ => LocalFeedSyncErrorKind::Other,
    }
}

pub(crate) fn load_local_feed_sync_statuses(
    conn: &rusqlite::Connection,
    account_id: &AccountId,
) -> Result<Vec<LocalFeedSyncStatus>, AppError> {
    let account = SqliteAccountRepository::new(conn)
        .find_by_id(account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Account not found".to_string(),
        })?;
    if account.kind != ProviderKind::Local {
        return Ok(Vec::new());
    }

    let feed_repo = SqliteFeedRepository::new(conn);
    let sync_state_repo = SqliteSyncStateRepository::new(conn);
    feed_repo
        .find_by_account(account_id)?
        .into_iter()
        .map(|feed| {
            let saved_state = sync_state_repo.get(account_id, local_feed_scope_key(&feed.url))?;
            Ok(local_feed_sync_status(&feed.id, saved_state))
        })
        .collect()
}

fn local_feed_failure_record(last_error: &str) -> Option<LocalFeedFailureRecord> {
    let record = serde_json::from_str::<LocalFeedFailureRecord>(last_error).ok()?;
    (chrono::DateTime::parse_from_rfc3339(&record.attempted_at).is_ok()
        && Uuid::parse_str(&record.diagnostic_id).is_ok())
    .then_some(record)
}

pub(crate) fn local_feed_sync_status(
    feed_id: &FeedId,
    state: Option<SyncState>,
) -> LocalFeedSyncStatus {
    let failure = state
        .as_ref()
        .and_then(|state| state.last_error.as_deref())
        .and_then(local_feed_failure_record);
    let has_error = state
        .as_ref()
        .is_some_and(|state| state.last_error.is_some());
    let last_success_at = state
        .as_ref()
        .and_then(|state| state.last_success_at.clone())
        .filter(|value| chrono::DateTime::parse_from_rfc3339(value).is_ok());
    LocalFeedSyncStatus {
        feed_id: feed_id.as_ref().to_string(),
        last_attempt_at: if has_error {
            failure.as_ref().map(|record| record.attempted_at.clone())
        } else {
            last_success_at.clone()
        },
        last_success_at,
        error_kind: if has_error && failure.is_none() {
            Some(LocalFeedSyncErrorKind::Other)
        } else {
            failure.as_ref().map(|record| record.error_kind)
        },
        error_count: state.as_ref().map_or(0, |state| state.error_count.max(0)),
        diagnostic_id: failure.as_ref().map(|record| record.diagnostic_id.clone()),
    }
}

fn failed_local_feed_sync_state(
    account_id: &AccountId,
    scope_key: &SyncStateScopeKey,
    saved_state: Option<SyncState>,
    record: &LocalFeedFailureRecord,
) -> Result<SyncState, AppError> {
    let mut state = saved_state.unwrap_or_else(|| SyncState {
        account_id: account_id.clone(),
        scope_key: scope_key.as_string(),
        timestamp_usec: None,
        continuation: None,
        etag: None,
        last_modified: None,
        last_success_at: None,
        last_error: None,
        error_count: 0,
        next_retry_at: None,
    });
    let status = serde_json::to_string(record).map_err(|error| AppError::UserVisible {
        message: format!("Persistence error: Failed to encode local feed sync status: {error}"),
    })?;
    state.last_error = Some(status);
    state.error_count = state.error_count.max(0).saturating_add(1);
    Ok(state)
}

pub(crate) fn local_feed_scope_key(feed_url: &str) -> SyncStateScopeKey {
    SyncStateScopeKey::local_feed(feed_url)
}

fn load_local_feed_sync_state(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
    scope_key: &SyncStateScopeKey,
) -> Result<Option<SyncState>, AppError> {
    let db_guard = lock_db(db)?;
    Ok(SqliteSyncStateRepository::new(db_guard.reader()).get(account_id, scope_key)?)
}

/// Commit articles and sync-state updates in a single transaction.
fn commit_local_feed_sync_result(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
    feed: &Feed,
    articles: &[Article],
    next_states: &[SyncState],
) -> Result<(), AppError> {
    let db_guard = lock_db(db)?;
    let tx = db_guard
        .writer()
        .unchecked_transaction()
        .map_err(DomainError::from)?;
    let feed_repo = SqliteFeedRepository::new(&tx);
    if !articles.is_empty() {
        upsert_articles_with_conn(&tx, articles)?;
        let candidate_ids = articles
            .iter()
            .map(|article| article.id.clone())
            .collect::<Vec<ArticleId>>();
        mark_muted_unread_as_read_with_conn(&tx, account_id, Some(&candidate_ids))?;
    } else {
        mark_muted_unread_as_read_for_feed_with_conn(&tx, account_id, &feed.id)?;
    }
    feed_repo.recalculate_unread_count(&feed.id)?;

    let sync_state_repo = SqliteSyncStateRepository::new(&tx);
    for next_state in next_states {
        sync_state_repo.save(next_state)?;
    }
    tx.commit().map_err(DomainError::from)?;
    Ok(())
}

fn persist_local_feed_fetch_failure(
    db: &Mutex<DbManager>,
    state: &SyncState,
    error_kind: LocalFeedSyncErrorKind,
    diagnostic_id: &str,
) -> Result<(), AppError> {
    let db_guard = lock_db(db).map_err(|storage_error| {
        log::error!(
            target: "sync",
            "event=feed-fetch-status-persist-failed diagnostic_id={} fetch_error_kind={} storage_error_kind={}",
            diagnostic_id,
            error_kind.diagnostic_label(),
            storage_error.diagnostic_kind()
        );
        AppError::UserVisible {
            message: format!(
                "Persistence error: Could not save local feed sync status after {} fetch failure: {storage_error}",
                error_kind.diagnostic_label()
            ),
        }
    })?;
    if let Err(persistence_error) = SqliteSyncStateRepository::new(db_guard.writer()).save(state) {
        log::error!(
            target: "sync",
            "event=feed-fetch-status-persist-failed diagnostic_id={} fetch_error_kind={}",
            diagnostic_id,
            error_kind.diagnostic_label()
        );
        return Err(AppError::from(persistence_error));
    }
    Ok(())
}

fn record_local_feed_failure(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
    feed: &Feed,
    saved_state: Option<SyncState>,
    error_kind: LocalFeedSyncErrorKind,
    error: &AppError,
    response_header_timeout: Option<Duration>,
) -> Result<(), AppError> {
    let record = LocalFeedFailureRecord {
        error_kind,
        attempted_at: chrono::Utc::now().to_rfc3339(),
        diagnostic_id: Uuid::new_v4().to_string(),
    };
    log_local_feed_fetch_failure(
        redacted_feed_host_class(&feed.url),
        error,
        error_kind,
        &record.diagnostic_id,
        response_header_timeout,
    );
    let scope_key = local_feed_scope_key(&feed.url);
    let state = failed_local_feed_sync_state(account_id, &scope_key, saved_state, &record)?;
    persist_local_feed_fetch_failure(db, &state, error_kind, &record.diagnostic_id)
}

fn local_feed_effective_scope_key(
    requested_scope_key: &SyncStateScopeKey,
    result: &PullResult,
) -> SyncStateScopeKey {
    result
        .entries
        .iter()
        .find_map(|entry| match &entry.source_feed_id {
            FeedIdentifier::Local { feed_url } => Some(local_feed_scope_key(feed_url)),
            FeedIdentifier::Remote { .. } => None,
        })
        .unwrap_or_else(|| requested_scope_key.clone())
}

fn local_feed_validator_states_for_scope_keys(
    next_state: SyncState,
    requested_scope_key: &SyncStateScopeKey,
) -> Vec<SyncState> {
    let requested_scope_key = requested_scope_key.as_string();
    if requested_scope_key == next_state.scope_key {
        return vec![next_state];
    }

    let mut requested_state = next_state.clone();
    requested_state.scope_key = requested_scope_key;
    vec![next_state, requested_state]
}

pub(crate) async fn sync_local_feed(
    db: &Mutex<DbManager>,
    provider: &LocalProvider,
    account_id: &AccountId,
    feed: &Feed,
) -> Result<(), AppError> {
    let scope_key = local_feed_scope_key(&feed.url);
    let saved_state = load_local_feed_sync_state(db, account_id, &scope_key)?;
    let scope = PullScope::Feed(FeedIdentifier::Local {
        feed_url: feed.url.clone(),
    });

    let result = provider
        .pull_entries(
            scope,
            saved_state.as_ref().map(|state| SyncCursor {
                continuation: None,
                since: None,
                etag: normalize_http_etag_validator(state.etag.clone()),
                last_modified: normalize_http_last_modified_validator(state.last_modified.clone()),
            }),
        )
        .await;
    let result = match result {
        Ok(result) => result,
        Err(error) => {
            let error_kind = local_feed_error_kind(&error);
            let response_header_timeout = match &error {
                DomainError::ResponseHeaderTimeout { elapsed } => Some(*elapsed),
                _ => None,
            };
            let app_error = AppError::from(error);
            record_local_feed_failure(
                db,
                account_id,
                feed,
                saved_state,
                error_kind,
                &app_error,
                response_header_timeout,
            )?;
            return Err(app_error);
        }
    };

    let articles: Vec<Article> = if result.not_modified {
        Vec::new()
    } else {
        result
            .entries
            .iter()
            .map(|entry| article_from_remote_entry(account_id, feed, entry))
            .collect()
    };

    let effective_scope_key = local_feed_effective_scope_key(&scope_key, &result);
    let next_state = SyncState {
        account_id: account_id.clone(),
        scope_key: effective_scope_key.as_string(),
        timestamp_usec: None,
        continuation: None,
        etag: normalize_http_etag_validator(
            result
                .next_cursor
                .as_ref()
                .and_then(|cursor| cursor.etag.clone()),
        ),
        last_modified: normalize_http_last_modified_validator(
            result
                .next_cursor
                .as_ref()
                .and_then(|cursor| cursor.last_modified.clone()),
        ),
        last_success_at: Some(chrono::Utc::now().to_rfc3339()),
        last_error: None,
        error_count: 0,
        next_retry_at: None,
    };
    let next_states = local_feed_validator_states_for_scope_keys(next_state, &scope_key);
    if let Err(error) = commit_local_feed_sync_result(db, account_id, feed, &articles, &next_states)
    {
        record_local_feed_failure(
            db,
            account_id,
            feed,
            saved_state,
            LocalFeedSyncErrorKind::Persistence,
            &error,
            None,
        )?;
        return Err(error);
    }

    Ok(())
}

fn load_local_account_feeds(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
) -> Result<Vec<Feed>, AppError> {
    let db_guard = lock_db(db)?;
    Ok(SqliteFeedRepository::new(db_guard.reader()).find_by_account(account_id)?)
}

pub(crate) async fn sync_local_account_feeds(
    db: &Mutex<DbManager>,
    provider: &LocalProvider,
    account_id: &AccountId,
    warnings: &mut Vec<ProviderSyncWarning>,
) -> Result<(), AppError> {
    let feeds = load_local_account_feeds(db, account_id)?;
    for feed in &feeds {
        if let Err(error) = sync_local_feed(db, provider, account_id, feed).await {
            if error.diagnostic_kind() == "persistence" {
                return Err(error);
            }
            warnings.push(local_feed_sync_warning(feed, &error));
        }
    }
    Ok(())
}

fn local_feed_sync_warning(feed: &Feed, error: &AppError) -> ProviderSyncWarning {
    ProviderSyncWarning {
        kind: AccountSyncWarningKind::Generic,
        message: format!("Local feed '{}' failed during sync: {error}", feed.title),
        retry_at: None,
        retry_in_seconds: None,
        detail: AccountSyncWarningDetail::LocalFeedSyncFailed {
            feed_title: feed.title.clone(),
            message: error.to_string(),
        },
    }
}

#[cfg(test)]
mod tests;
