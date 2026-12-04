// User-initiated sync commands live here; scheduler-originated entrypoints
// remain in scheduler.rs.
use std::sync::atomic::Ordering;

use serde::Deserialize;
use tauri::State;
use tracing::warn;

use crate::commands::dto::{
    sync_issue_owner_for_app_error, AccountSyncError, AccountSyncStatus, AccountSyncWarning,
    AppError, SyncProgressKind, SyncResult,
};
use crate::commands::lock_db;
use crate::commands::AppState;
use crate::domain::types::{AccountId, FeedId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::sync_state::{SyncStateRepository, SyncStateScopeKey};

use super::account_sync::{
    run_sync_for_accounts_with_mode, sync_account_with_mode, sync_feed_with_mode,
};
use super::failure_log::{
    log_sync_completion, log_sync_failure, log_sync_request, log_sync_warning, SyncTrigger,
};
use super::finish_plan::{plan_finish, FinishInput, SyncEntry};
use super::progress::{
    emit_sync_event_log_only, emit_sync_warnings, SyncGuard, SyncProgressReporter,
    SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
};
use super::scheduler::{
    clear_scheduler_sync_status, enable_automatic_sync, load_bulk_sync_accounts,
    map_account_sync_status, purge_old_articles,
};

/// Explicit credential access for a single-account sync. `Interactive` is reserved for
/// user-initiated account setup, where it may read the OS store once and grant a lease. Startup
/// sync does not use this type: it reads the OS store once per launch when an account has no lease.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SyncCredentialAccess {
    Background,
    Interactive,
}

fn account_sync_mode(
    access: Option<SyncCredentialAccess>,
    account_id: &str,
) -> CredentialLookupMode {
    match access {
        Some(SyncCredentialAccess::Background) => CredentialLookupMode::Background,
        Some(SyncCredentialAccess::Interactive) => CredentialLookupMode::Interactive,
        None => CredentialLookupMode::for_user_sync(account_id),
    }
}

#[tauri::command]
pub async fn trigger_sync(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncResult, AppError> {
    let accounts = load_bulk_sync_accounts(&state.db)?;
    let reporter = SyncProgressReporter::new(
        app_handle.clone(),
        SyncProgressKind::ManualAll,
        accounts.len(),
    );
    let result = run_sync_for_accounts_with_mode(
        &state.db,
        &state.syncing,
        accounts,
        Some(reporter),
        |account| CredentialLookupMode::for_user_sync(account.id.as_ref()),
        SyncTrigger::ManualAll,
        |result| {
            let plan = plan_finish(&FinishInput::from_result(result), SyncEntry::ManualAll);
            if plan.enable_automatic {
                enable_automatic_sync(
                    state.automatic_sync_enabled.as_ref(),
                    state.automatic_sync_notify.as_ref(),
                );
            }
            if plan.purge {
                purge_old_articles(&state.db);
            }
            if plan.emit_warning {
                emit_sync_warnings(&app_handle, result);
            }
            if plan.emit_completed {
                emit_sync_event_log_only(&app_handle, SYNC_COMPLETED_EVENT, ());
            }
            if plan.emit_succeeded {
                emit_sync_event_log_only(&app_handle, SYNC_SUCCEEDED_EVENT, ());
            }
        },
    )
    .await?;
    Ok(result)
}

#[tauri::command]
pub fn get_sync_state(state: State<'_, AppState>) -> Result<bool, AppError> {
    Ok(state.syncing.load(Ordering::SeqCst))
}

#[tauri::command]
pub fn get_account_sync_status(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountSyncStatus, AppError> {
    let account_id = AccountId(account_id);
    let mut status = {
        let db_guard = lock_db(&state.db)?;
        let repo = SqliteSyncStateRepository::new(db_guard.reader());
        let scope_key = SyncStateScopeKey::scheduler().as_string();
        map_account_sync_status(repo.get(&account_id, &scope_key)?)
    };
    let account = {
        let db_guard = lock_db(&state.db)?;
        let repo = SqliteAccountRepository::new(db_guard.reader());
        repo.find_by_id(&account_id)?
    };
    if let Some(account) = account {
        status.waiting_for_credential_access =
            crate::service::sync_scheduler::waiting_for_credential_access(&state.db, &account);
        if !account.sync_enabled {
            status.next_retry_at = None;
        }
    }
    Ok(status)
}

#[tauri::command]
pub async fn trigger_sync_account(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    account_id: String,
    credential_access: Option<SyncCredentialAccess>,
) -> Result<SyncResult, AppError> {
    if state
        .syncing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        log_sync_request(SyncTrigger::ManualAccount, None, false);
        return Ok(SyncResult {
            synced: false,
            total: 0,
            succeeded: 0,
            failed: Vec::new(),
            warnings: Vec::new(),
        });
    }
    let _guard = SyncGuard(&state.syncing);

    let account_id = crate::domain::types::AccountId(account_id);
    let account = {
        let db_guard = lock_db(&state.db)?;
        let repo = SqliteAccountRepository::new(db_guard.reader());
        repo.find_by_id(&account_id)?
            .ok_or_else(|| AppError::UserVisible {
                message: format!("Account not found: {}", account_id.as_ref()),
            })?
    };
    log_sync_request(SyncTrigger::ManualAccount, Some(&account.kind), true);
    if matches!(credential_access, Some(SyncCredentialAccess::Background)) && !account.sync_enabled
    {
        return Ok(SyncResult {
            synced: false,
            total: 0,
            succeeded: 0,
            failed: Vec::new(),
            warnings: Vec::new(),
        });
    }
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
    let mode = account_sync_mode(credential_access, account_id.as_ref());
    match sync_account_with_mode(&state.db, &account, mode).await {
        Ok(outcome) => {
            result.succeeded = 1;
            if let Err(error) = clear_scheduler_sync_status(&state.db, &account.id) {
                warn!(
                    account_id = %account.id.as_ref(),
                    "Failed to clear scheduler sync status after manual sync: {error}"
                );
            }
            result
                .warnings
                .extend(outcome.warnings.into_iter().map(|warning| {
                    log_sync_warning(
                        SyncTrigger::ManualAccount,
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
        Err(e) => {
            warn!(account_id = %account.id.as_ref(), "Sync failed for account: {e}");
            log_sync_failure(SyncTrigger::ManualAccount, &account.kind, &e);
            result.failed.push(AccountSyncError {
                account_id: account.id.as_ref().to_string(),
                account_name: account.name.clone(),
                action_owner: Some(sync_issue_owner_for_app_error(&e)),
                message: e.to_string(),
            });
            reporter.emit_account_finished(&account, false);
        }
    }
    log_sync_completion(SyncTrigger::ManualAccount, Some(&account.kind), &result);
    reporter.emit_finished(result.failed.is_empty());
    let plan = plan_finish(&FinishInput::from_result(&result), SyncEntry::ManualAccount);
    if plan.enable_automatic {
        enable_automatic_sync(
            state.automatic_sync_enabled.as_ref(),
            state.automatic_sync_notify.as_ref(),
        );
    }
    if plan.emit_warning {
        emit_sync_warnings(&app_handle, &result);
    }
    if plan.emit_completed {
        emit_sync_event_log_only(&app_handle, SYNC_COMPLETED_EVENT, ());
    }
    if plan.emit_succeeded {
        emit_sync_event_log_only(&app_handle, SYNC_SUCCEEDED_EVENT, ());
    }
    Ok(result)
}

#[tauri::command]
pub async fn trigger_sync_feed(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    feed_id: String,
) -> Result<SyncResult, AppError> {
    if state
        .syncing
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
    let _guard = SyncGuard(&state.syncing);

    let feed_id = FeedId(feed_id);
    let (account, feed) = {
        let db_guard = lock_db(&state.db)?;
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
        &state.db,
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
        Err(e) => {
            warn!(
                account_id = %account.id.as_ref(),
                feed_id = %feed.id.as_ref(),
                "Sync failed for feed: {e}"
            );
            log_sync_failure(SyncTrigger::ManualFeed, &account.kind, &e);
            result.failed.push(AccountSyncError {
                account_id: account.id.as_ref().to_string(),
                account_name: account.name.clone(),
                action_owner: Some(sync_issue_owner_for_app_error(&e)),
                message: e.to_string(),
            });
            reporter.emit_account_finished(&account, false);
        }
    }

    log_sync_completion(SyncTrigger::ManualFeed, Some(&account.kind), &result);
    reporter.emit_finished(result.failed.is_empty());
    let plan = plan_finish(&FinishInput::from_result(&result), SyncEntry::ManualFeed);
    if plan.emit_warning {
        emit_sync_warnings(&app_handle, &result);
    }
    if plan.emit_completed {
        emit_sync_event_log_only(&app_handle, SYNC_COMPLETED_EVENT, ());
    }
    if plan.emit_succeeded {
        emit_sync_event_log_only(&app_handle, SYNC_SUCCEEDED_EVENT, ());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credential_access_is_a_lowercase_wire_value() {
        let access: SyncCredentialAccess = serde_json::from_str(r#""interactive""#).unwrap();
        assert_eq!(access, SyncCredentialAccess::Interactive);
        assert!(serde_json::from_str::<SyncCredentialAccess>(r#""true""#).is_err());
    }
}
