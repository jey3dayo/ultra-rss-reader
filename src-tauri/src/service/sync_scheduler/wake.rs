use std::future::Future;

use crate::commands::dto::WakeSyncAccountResult;
use crate::commands::sync_commands::{emit_sync_event_log_only, ProviderSyncOutcome};
use crate::commands::AppState;

use super::backoff::active_retry_at;
use super::scheduling::wait_for_scheduler_sync_guard;
use super::*;

pub(crate) async fn run_wake_sync(
    app_handle: &AppHandle,
    state: &AppState,
) -> Result<Vec<WakeSyncAccountResult>, AppError> {
    let _guard = wait_for_scheduler_sync_guard(&state.syncing).await;
    if state.shutdown_draining.load(Ordering::SeqCst) {
        return Err(AppError::UserVisible {
            message: "Wake sync interrupted by app shutdown".to_string(),
        });
    }
    let (accounts, mut results) = select_wake_accounts(&state.db)?;
    if accounts.is_empty() {
        return Ok(results);
    }

    let mut schedules = state.sync_schedules.0.lock().await;
    let reporter = SyncProgressReporter::new(
        app_handle.clone(),
        SyncProgressKind::Automatic,
        accounts.len(),
    );
    reporter.emit_started(None);
    let batch = run_wake_accounts(
        &state.db,
        &mut schedules,
        &accounts,
        Some(&reporter),
        |account| sync_account(&state.db, account),
    )
    .await;
    let clean = batch.all_succeeded
        && batch.warnings.is_empty()
        && results
            .iter()
            .all(|result| !matches!(result, WakeSyncAccountResult::Failed { .. }));
    reporter.emit_finished(batch.any_synced);
    if !batch.warnings.is_empty() {
        emit_sync_event_log_only(app_handle, SYNC_WARNING_EVENT, batch.warnings);
    }
    if batch.any_synced {
        enable_automatic_sync(&state.automatic_sync_enabled, &state.automatic_sync_notify);
        emit_sync_event_log_only(app_handle, SYNC_COMPLETED_EVENT, ());
        if clean {
            emit_sync_event_log_only(app_handle, SYNC_SUCCEEDED_EVENT, ());
        }
    }
    results.extend(batch.results);
    Ok(results)
}

pub(super) fn select_wake_accounts(
    db: &Mutex<DbManager>,
) -> DomainResult<(Vec<Account>, Vec<WakeSyncAccountResult>)> {
    let mut eligible = Vec::new();
    let mut deferred = Vec::new();
    for account in load_scheduler_accounts(db)?
        .into_iter()
        .filter(|account| account.sync_on_wake)
    {
        let account_id = account.id.as_ref().to_string();
        clear_invalid_scheduler_next_retry_at(db, &account.id);
        match active_retry_at(db, &account.id) {
            Ok(Some(retry_at)) => deferred.push(WakeSyncAccountResult::Backoff {
                account_id,
                retry_at,
            }),
            Ok(None) if waiting_for_credential_access(db, &account) => {
                deferred.push(WakeSyncAccountResult::WaitingForCredentialAccess { account_id });
            }
            Ok(None) => eligible.push(account),
            Err(error) => deferred.push(WakeSyncAccountResult::Failed {
                account_id,
                message: AppError::from(error).to_string(),
            }),
        }
    }
    Ok((eligible, deferred))
}

pub(super) struct WakeSyncBatch {
    pub(super) results: Vec<WakeSyncAccountResult>,
    warnings: Vec<AccountSyncWarning>,
    any_synced: bool,
    all_succeeded: bool,
}

pub(super) async fn run_wake_accounts<'a, F>(
    db: &Mutex<DbManager>,
    schedules: &mut HashMap<String, AccountSchedule>,
    accounts: &'a [Account],
    reporter: Option<&SyncProgressReporter>,
    mut sync: impl FnMut(&'a Account) -> F + Send,
) -> WakeSyncBatch
where
    F: Future<Output = Result<ProviderSyncOutcome, AppError>> + Send,
{
    let mut batch = WakeSyncBatch {
        results: Vec::with_capacity(accounts.len()),
        warnings: Vec::new(),
        any_synced: false,
        all_succeeded: true,
    };
    for account in accounts {
        let account_id = account.id.as_ref().to_string();
        let outcome = run_background_account_sync(
            db,
            schedules,
            account,
            reporter,
            &mut batch.warnings,
            sync(account),
        )
        .await;
        batch.results.push(match outcome {
            Ok(schedule_updated) => {
                batch.any_synced = true;
                batch.all_succeeded &= schedule_updated;
                WakeSyncAccountResult::Succeeded { account_id }
            }
            Err(error) => {
                batch.all_succeeded = false;
                WakeSyncAccountResult::Failed {
                    account_id,
                    message: error.to_string(),
                }
            }
        });
    }
    batch
}
