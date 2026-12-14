use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::AppHandle;
use tracing::warn;

use crate::domain::account::Account;
use crate::domain::feed::Feed;
use crate::domain::provider::ProviderKind;
use crate::domain::types::FeedId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::infra::provider::local::LocalProvider;
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;
use crate::service::app_error::{lock_db, AppError};

use super::account_failure::SyncFailure;
use super::all_accounts::SyncResult;
use super::failure_log::{
    log_sync_completion, log_sync_failure, log_sync_request, log_sync_warning, SyncTrigger,
};
use super::finish_plan::{finish_input_from_result, plan_finish, SyncEntry};
use super::freshrss::sync_freshrss_feed;
use super::local_feed::sync_local_feed;
use super::progress::{
    emit_sync_event_log_only, emit_sync_warnings, SyncGuard, SyncProgressKind,
    SyncProgressReporter, SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
};
use super::provider_outcome::ProviderSyncOutcome;
use super::warnings::AccountSyncWarning;

pub(crate) async fn run_manual_feed_sync(
    app_handle: &AppHandle,
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    feed_id: FeedId,
) -> Result<SyncResult, AppError> {
    if syncing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        log_sync_request(SyncTrigger::ManualFeed, None, false);
        return Ok(SyncResult {
            synced: false,
            total: 0,
            succeeded: 0,
            failed: Vec::new(),
            warnings: Vec::new(),
        });
    }
    let _guard = SyncGuard(syncing);

    let (account, feed) = {
        let db_guard = lock_db(db)?;
        let feed_repo = SqliteFeedRepository::new(db_guard.reader());
        let account_repo = SqliteAccountRepository::new(db_guard.reader());
        let feed = feed_repo
            .find_by_id(&feed_id)?
            .ok_or_else(|| AppError::UserVisible {
                message: format!("Feed not found: {}", feed_id.as_ref()),
            })?;
        let account =
            account_repo
                .find_by_id(&feed.account_id)?
                .ok_or_else(|| AppError::UserVisible {
                    message: format!("Account not found: {}", feed.account_id.as_ref()),
                })?;
        (account, feed)
    };

    log_sync_request(SyncTrigger::ManualFeed, Some(&account.kind), true);
    let reporter =
        SyncProgressReporter::new(app_handle.clone(), SyncProgressKind::ManualAccount, 1);
    reporter.emit_started(Some(&account));
    reporter.emit_account_started(&account);

    let mut result = SyncResult {
        synced: true,
        total: 1,
        succeeded: 0,
        failed: Vec::new(),
        warnings: Vec::new(),
    };

    match sync_feed_with_mode(
        db,
        &account,
        &feed,
        CredentialLookupMode::for_user_sync(account.id.as_ref()),
    )
    .await
    {
        Ok(outcome) => {
            result.succeeded = 1;
            result
                .warnings
                .extend(outcome.warnings.into_iter().map(|warning| {
                    log_sync_warning(
                        SyncTrigger::ManualFeed,
                        &account.kind,
                        warning.kind,
                        &warning.detail,
                    );
                    AccountSyncWarning {
                        account_id: account.id.as_ref().to_string(),
                        account_name: account.name.clone(),
                        kind: warning.kind,
                        message: warning.message,
                        retry_at: warning.retry_at,
                        retry_in_seconds: warning.retry_in_seconds,
                        detail: warning.detail,
                    }
                }));
            reporter.emit_account_finished(&account, true);
        }
        Err(failure) => {
            warn!(
                account_id = %account.id.as_ref(),
                feed_id = %feed.id.as_ref(),
                "Sync failed for feed: {}",
                failure.error
            );
            log_sync_failure(SyncTrigger::ManualFeed, &account.kind, &failure.error);
            result.failed.push(failure.to_account_sync_error(&account));
            reporter.emit_account_finished(&account, false);
        }
    }

    log_sync_completion(SyncTrigger::ManualFeed, Some(&account.kind), &result);
    reporter.emit_finished(result.failed.is_empty());
    let plan = plan_finish(&finish_input_from_result(&result), SyncEntry::ManualFeed);
    if plan.emit_warning {
        emit_sync_warnings(app_handle, &result);
    }
    if plan.emit_completed {
        emit_sync_event_log_only(app_handle, SYNC_COMPLETED_EVENT, ());
    }
    if plan.emit_succeeded {
        emit_sync_event_log_only(app_handle, SYNC_SUCCEEDED_EVENT, ());
    }
    Ok(result)
}

#[cfg(test)]
pub(crate) async fn sync_feed(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &Feed,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    sync_feed_with_mode(db, account, feed, CredentialLookupMode::Background).await
}

async fn sync_feed_with_mode(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &Feed,
    mode: CredentialLookupMode,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    match account.kind {
        ProviderKind::Local => {
            let provider = LocalProvider::new();
            sync_local_feed(db, &provider, &account.id, feed).await?;
            Ok(ProviderSyncOutcome::default())
        }
        ProviderKind::FreshRss => sync_freshrss_feed(db, account, feed, mode).await,
        ProviderKind::Quarantined => Err(AppError::UserVisible {
            message: "Account configuration is quarantined".into(),
        }
        .into()),
    }
}
