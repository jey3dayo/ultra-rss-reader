use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::AppHandle;
use tracing::warn;

use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::repository::account::AccountRepository;
use crate::service::app_error::{lock_db, AppError};
use crate::service::sync_scheduler::SchedulerState;

use super::all_accounts::{sync_account_with_mode, SyncResult};
use super::failure_log::{
    log_sync_completion, log_sync_failure, log_sync_request, log_sync_warning, SyncTrigger,
};
use super::finish_plan::{finish_input_from_result, plan_finish, SyncEntry};
use super::progress::{
    emit_sync_event_log_only, emit_sync_warnings, SyncGuard, SyncProgressKind,
    SyncProgressReporter, SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
};
use super::scheduler_state::clear_scheduler_sync_status;
use super::warnings::AccountSyncWarning;

/// Explicit credential access for a single-account sync. `Interactive` is reserved for
/// user-initiated account setup, where it may read the OS store once and grant a lease.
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

pub(crate) async fn run_manual_account_sync(
    app_handle: &AppHandle,
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    scheduler: &SchedulerState,
    account_id: AccountId,
    credential_access: Option<SyncCredentialAccess>,
) -> Result<SyncResult, AppError> {
    if syncing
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
    let _guard = SyncGuard(syncing);

    let account = {
        let db_guard = lock_db(db)?;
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
    match sync_account_with_mode(db, &account, mode).await {
        Ok(outcome) => {
            result.succeeded = 1;
            if let Err(error) = clear_scheduler_sync_status(db, &account.id) {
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
        Err(failure) => {
            warn!(
                account_id = %account.id.as_ref(),
                "Sync failed for account: {}",
                failure.error
            );
            log_sync_failure(SyncTrigger::ManualAccount, &account.kind, &failure.error);
            result.failed.push(failure.to_account_sync_error(&account));
            reporter.emit_account_finished(&account, false);
        }
    }
    log_sync_completion(SyncTrigger::ManualAccount, Some(&account.kind), &result);
    reporter.emit_finished(result.failed.is_empty());
    let plan = plan_finish(&finish_input_from_result(&result), SyncEntry::ManualAccount);
    if plan.enable_automatic {
        scheduler.enable_automatic_sync();
    }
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
