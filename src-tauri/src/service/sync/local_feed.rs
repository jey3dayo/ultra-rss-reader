use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::article::Article;
use crate::domain::error::DomainError;
use crate::domain::feed::Feed;
use crate::domain::provider::{FeedIdentifier, ProviderKind, PullScope, SyncCursor};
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

#[derive(Debug)]
pub(super) struct LocalFeedFailure {
    kind: LocalFeedSyncErrorKind,
    error: AppError,
}

impl From<DomainError> for LocalFeedFailure {
    fn from(error: DomainError) -> Self {
        Self {
            kind: local_feed_error_kind(&error),
            error: error.into(),
        }
    }
}

impl LocalFeedFailure {
    fn other(error: AppError) -> Self {
        Self {
            kind: LocalFeedSyncErrorKind::Other,
            error,
        }
    }

    fn persistence(message: String) -> Self {
        Self {
            kind: LocalFeedSyncErrorKind::Persistence,
            error: AppError::UserVisible {
                message: format!("Persistence error: {message}"),
            },
        }
    }

    pub(super) fn into_warning(
        self,
        feed_title: &str,
        provider: &ProviderKind,
    ) -> Result<ProviderSyncWarning, AppError> {
        if self.kind == LocalFeedSyncErrorKind::Persistence {
            return Err(self.error);
        }
        let phase = if *provider == ProviderKind::FreshRss {
            "provider sync"
        } else {
            "sync"
        };
        let message = self.error.to_string();
        Ok(ProviderSyncWarning {
            kind: AccountSyncWarningKind::Generic,
            message: format!("Local feed '{feed_title}' failed during {phase}: {message}"),
            retry_at: None,
            retry_in_seconds: None,
            detail: AccountSyncWarningDetail::LocalFeedSyncFailed {
                feed_title: feed_title.to_string(),
                message,
            },
        })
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
            let saved_state = sync_state_repo.get_local_feed(&feed)?;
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
) -> Result<SyncState, LocalFeedFailure> {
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
    let status = serde_json::to_string(record).map_err(|error| {
        LocalFeedFailure::persistence(format!("Failed to encode local feed sync status: {error}"))
    })?;
    state.scope_key = scope_key.as_string();
    state.last_error = Some(status);
    state.error_count = state.error_count.max(0).saturating_add(1);
    Ok(state)
}

pub(crate) fn local_feed_scope_key(feed: &Feed) -> SyncStateScopeKey {
    SyncStateScopeKey::local_feed(&feed.id, &feed.url)
}

fn load_local_feed_sync_state(
    db: &Mutex<DbManager>,
    feed: &Feed,
) -> Result<Option<SyncState>, LocalFeedFailure> {
    let db_guard = lock_db(db).map_err(LocalFeedFailure::other)?;
    Ok(SqliteSyncStateRepository::new(db_guard.reader()).get_local_feed(feed)?)
}

/// Commit articles and sync-state updates in a single transaction.
fn commit_local_feed_sync_result(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
    feed: &Feed,
    articles: &[Article],
    next_state: &SyncState,
) -> Result<(), LocalFeedFailure> {
    let db_guard = lock_db(db).map_err(LocalFeedFailure::other)?;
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

    SqliteSyncStateRepository::new(&tx).save(next_state)?;
    tx.commit().map_err(DomainError::from)?;
    Ok(())
}

fn persist_local_feed_fetch_failure(
    db: &Mutex<DbManager>,
    state: &SyncState,
    error_kind: LocalFeedSyncErrorKind,
    diagnostic_id: &str,
) -> Result<(), LocalFeedFailure> {
    let db_guard = lock_db(db).map_err(|storage_error| {
        log::error!(
            target: "sync",
            "event=feed-fetch-status-persist-failed diagnostic_id={} fetch_error_kind={} storage_error_kind={}",
            diagnostic_id,
            error_kind.diagnostic_label(),
            storage_error.diagnostic_kind()
        );
        LocalFeedFailure::persistence(format!(
            "Could not save local feed sync status after {} fetch failure: {storage_error}",
            error_kind.diagnostic_label()
        ))
    })?;
    if let Err(persistence_error) = SqliteSyncStateRepository::new(db_guard.writer()).save(state) {
        log::error!(
            target: "sync",
            "event=feed-fetch-status-persist-failed diagnostic_id={} fetch_error_kind={}",
            diagnostic_id,
            error_kind.diagnostic_label()
        );
        return Err(persistence_error.into());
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
) -> Result<(), LocalFeedFailure> {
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
    let scope_key = local_feed_scope_key(feed);
    let state = failed_local_feed_sync_state(account_id, &scope_key, saved_state, &record)?;
    persist_local_feed_fetch_failure(db, &state, error_kind, &record.diagnostic_id)
}

pub(crate) async fn sync_local_feed(
    db: &Mutex<DbManager>,
    provider: &LocalProvider,
    account_id: &AccountId,
    feed: &Feed,
) -> Result<(), AppError> {
    sync_local_feed_classified(db, provider, account_id, feed)
        .await
        .map_err(|failure| failure.error)
}

pub(super) async fn sync_local_feed_classified(
    db: &Mutex<DbManager>,
    provider: &LocalProvider,
    account_id: &AccountId,
    feed: &Feed,
) -> Result<(), LocalFeedFailure> {
    let scope_key = local_feed_scope_key(feed).as_string();
    let saved_state = load_local_feed_sync_state(db, feed)?;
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
            let response_header_timeout = match &error {
                DomainError::ResponseHeaderTimeout { elapsed } => Some(*elapsed),
                _ => None,
            };
            let failure = LocalFeedFailure::from(error);
            record_local_feed_failure(
                db,
                account_id,
                feed,
                saved_state,
                failure.kind,
                &failure.error,
                response_header_timeout,
            )?;
            return Err(failure);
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

    let next_state = SyncState {
        account_id: account_id.clone(),
        scope_key,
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
    if let Err(failure) =
        commit_local_feed_sync_result(db, account_id, feed, &articles, &next_state)
    {
        record_local_feed_failure(
            db,
            account_id,
            feed,
            saved_state,
            LocalFeedSyncErrorKind::Persistence,
            &failure.error,
            None,
        )?;
        return Err(failure);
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
        if let Err(failure) = sync_local_feed_classified(db, provider, account_id, feed).await {
            warnings.push(failure.into_warning(&feed.title, &ProviderKind::Local)?);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
