use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::State;

use crate::commands::dto::{
    AccountSyncStatus, AppError, SyncProgressKind, SyncResult, WakeSyncAccountResult,
};
use crate::commands::lock_db;
use crate::commands::AppState;
use crate::domain::account::Account;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::repository::account::AccountRepository;
use crate::repository::sync_state::SyncState;

pub(crate) use crate::service::sync::all_accounts::load_bulk_sync_accounts;
use crate::service::sync::finish_plan::{plan_finish, SyncEntry};
use crate::service::sync::purge_old_articles;
/// Clears the retry backoff without recording a sync; `last_success_at` is shown as "Last synced".
#[cfg(any(target_os = "macos", test))]
pub(crate) use crate::service::sync::scheduler_state::clear_scheduler_backoff;
#[cfg(test)]
pub(crate) use crate::service::sync::scheduler_state::clear_scheduler_sync_status;
use crate::service::sync::startup::{
    prioritize_startup_sync_accounts, record_startup_remote_state_repair_complete,
    select_startup_repair_only_accounts, select_startup_sync_accounts,
    should_enable_automatic_sync_after_startup, startup_remote_state_repair_pending,
    startup_remote_state_repair_succeeded,
};
use crate::service::sync_scheduler::WakeSyncError;

use super::account_sync::{
    run_full_sync_with_progress, run_local_account_startup_import_supplement,
    run_startup_sync_and_repair, run_sync_for_accounts_with_mode, sync_account, StartupSyncFlags,
};
use super::failure_log::SyncTrigger;
use super::finish_plan::finish_input_from_result;
use super::progress::emit_sync_warnings;
use super::{
    emit_sync_event_log_only, SyncProgressReporter, SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
};

pub(crate) fn map_account_sync_status(sync_state: Option<SyncState>) -> AccountSyncStatus {
    match sync_state {
        Some(sync_state) => AccountSyncStatus {
            last_success_at: sync_state.last_success_at,
            last_error: sync_state.last_error,
            error_count: sync_state.error_count,
            next_retry_at: sync_state.next_retry_at,
            waiting_for_credential_access: false,
        },
        None => AccountSyncStatus {
            last_success_at: None,
            last_error: None,
            error_count: 0,
            next_retry_at: None,
            waiting_for_credential_access: false,
        },
    }
}

#[tauri::command]
pub async fn trigger_startup_sync(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    preferred_account_id: Option<String>,
) -> Result<SyncResult, AppError> {
    let all_accounts = {
        let db_guard = lock_db(&state.db)?;
        let account_repo = SqliteAccountRepository::new(db_guard.reader());
        account_repo.find_all()?
    };
    let startup_sync_accounts = select_startup_sync_accounts(&all_accounts);
    let startup_sync_accounts =
        prioritize_startup_sync_accounts(startup_sync_accounts, preferred_account_id.as_deref());
    let local_startup_import_warnings = run_local_account_startup_import_supplement(
        &state.db,
        &all_accounts,
        &startup_sync_accounts,
    );
    let repair_pending = startup_remote_state_repair_pending(&state.db)?;
    let repair_only_accounts = if repair_pending {
        select_startup_repair_only_accounts(&all_accounts)
    } else {
        Vec::new()
    };

    if startup_sync_accounts.is_empty() && repair_only_accounts.is_empty() {
        return Ok(SyncResult {
            synced: false,
            total: 0,
            succeeded: 0,
            failed: Vec::new(),
            warnings: local_startup_import_warnings,
        });
    }

    let outcome = run_startup_sync_and_repair(
        &state.db,
        StartupSyncFlags {
            syncing: &state.syncing,
            store_read_used: &state.startup_store_read_used,
        },
        Some(app_handle.clone()),
        startup_sync_accounts.clone(),
        repair_only_accounts.clone(),
        local_startup_import_warnings,
        |outcome| {
            if repair_pending
                && startup_remote_state_repair_succeeded(
                    &startup_sync_accounts,
                    &repair_only_accounts,
                    &outcome.repaired_account_ids,
                    &outcome.sync_result,
                )
            {
                record_startup_remote_state_repair_complete(&state.db, &mut outcome.sync_result);
            }

            if should_enable_automatic_sync_after_startup(
                &outcome.sync_result,
                &startup_sync_accounts,
                &repair_only_accounts,
            ) {
                state.scheduler.enable_automatic_sync();
            }
            let plan = plan_finish(
                &finish_input_from_result(&outcome.sync_result),
                SyncEntry::Startup,
            );
            if plan.purge {
                purge_old_articles(&state.db);
            }
            if plan.emit_warning {
                emit_sync_warnings(&app_handle, &outcome.sync_result);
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
    Ok(outcome.sync_result)
}

pub async fn run_automatic_sync(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    automatic_sync_enabled: &AtomicBool,
) -> Result<SyncResult, AppError> {
    run_automatic_sync_with_progress(db, syncing, automatic_sync_enabled, None).await
}

pub(crate) async fn run_automatic_sync_with_progress(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    automatic_sync_enabled: &AtomicBool,
    reporter: Option<SyncProgressReporter>,
) -> Result<SyncResult, AppError> {
    if !automatic_sync_enabled.load(Ordering::SeqCst) {
        tracing::info!("Automatic sync is disabled until the first manual sync completes");
        return Ok(SyncResult {
            synced: false,
            total: 0,
            succeeded: 0,
            failed: Vec::new(),
            warnings: Vec::new(),
        });
    }

    run_full_sync_with_progress(db, syncing, reporter).await
}

pub(crate) async fn run_automatic_sync_for_accounts_with_progress(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    automatic_sync_enabled: bool,
    accounts: Vec<Account>,
    reporter: Option<SyncProgressReporter>,
    finish: impl FnOnce(&SyncResult),
) -> Result<SyncResult, AppError> {
    if !automatic_sync_enabled {
        tracing::info!("Automatic sync is disabled until the first manual sync completes");
        return Ok(SyncResult {
            synced: false,
            total: 0,
            succeeded: 0,
            failed: Vec::new(),
            warnings: Vec::new(),
        });
    }

    run_sync_for_accounts_with_mode(
        db,
        syncing,
        accounts,
        reporter,
        |_| CredentialLookupMode::Background,
        SyncTrigger::Background,
        finish,
    )
    .await
}

#[tauri::command]
pub async fn trigger_automatic_sync(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncResult, AppError> {
    let accounts = load_bulk_sync_accounts(&state.db)?;
    let reporter = SyncProgressReporter::new(
        app_handle.clone(),
        SyncProgressKind::Automatic,
        accounts.len(),
    );
    run_automatic_sync_for_accounts_with_progress(
        &state.db,
        &state.syncing,
        state.scheduler.is_automatic_sync_enabled(),
        accounts,
        Some(reporter),
        |result| {
            let plan = plan_finish(&finish_input_from_result(result), SyncEntry::Automatic);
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
    .await
}

#[tauri::command]
pub async fn trigger_wake_sync(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<WakeSyncAccountResult>, AppError> {
    let db = &state.db;
    crate::service::sync_scheduler::run_wake_sync(
        &app_handle,
        &state.scheduler,
        |account| async move { sync_account(db, &account).await },
    )
    .await
    .map_err(AppError::from)
}

impl From<WakeSyncError> for AppError {
    fn from(error: WakeSyncError) -> Self {
        match error {
            WakeSyncError::SlotTimedOut => Self::Retryable {
                message: "Wake sync timed out waiting for the current sync to finish".to_string(),
            },
            WakeSyncError::Shutdown => Self::UserVisible {
                message: "Wake sync interrupted by app shutdown".to_string(),
            },
            WakeSyncError::Domain(error) => Self::from(error),
        }
    }
}
