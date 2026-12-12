use std::future::Future;

use serde::Serialize;

use crate::service::sync::progress::emit_sync_event_log_only;
use crate::service::sync::provider_outcome::ProviderSyncOutcome;

use super::backoff::active_retry_at;
use super::scheduling::{check_wake_sync_shutdown, wait_for_scheduler_sync_guard};
use super::*;

const WAKE_SYNC_SLOT_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum WakeSyncAccountResult {
    Succeeded {
        account_id: String,
    },
    Failed {
        account_id: String,
        message: String,
    },
    Backoff {
        account_id: String,
        retry_at: String,
    },
    WaitingForCredentialAccess {
        account_id: String,
    },
}

pub(crate) async fn run_wake_sync<F>(
    app_handle: &AppHandle,
    state: &SchedulerState,
    sync: impl FnMut(Account) -> F + Send,
) -> Result<Vec<WakeSyncAccountResult>, WakeSyncError>
where
    F: Future<Output = Result<ProviderSyncOutcome, AppError>> + Send,
{
    run_wake_sync_with(state, Some(app_handle), sync).await
}

pub(super) async fn run_wake_sync_with<F>(
    state: &SchedulerState,
    app_handle: Option<&AppHandle>,
    sync: impl FnMut(Account) -> F + Send,
) -> Result<Vec<WakeSyncAccountResult>, WakeSyncError>
where
    F: Future<Output = Result<ProviderSyncOutcome, AppError>> + Send,
{
    let _guard = wait_for_scheduler_sync_guard(
        &state.syncing,
        &state.shutdown_draining,
        WAKE_SYNC_SLOT_TIMEOUT,
    )
    .await?;
    let mut schedules = state.sync_schedules.lock().await;
    check_wake_sync_shutdown(&state.shutdown_draining)?;
    let (account_ids, mut results) =
        select_wake_accounts(&state.db, &mut schedules.wake_scheduled_accounts)?;
    if account_ids.is_empty() {
        return Ok(results);
    }

    let reporter = app_handle.map(|app_handle| {
        let reporter = SyncProgressReporter::new(
            app_handle.clone(),
            SyncProgressKind::Automatic,
            account_ids.len(),
        );
        reporter.emit_started(None);
        reporter
    });
    let batch =
        run_wake_accounts(state, &mut schedules, account_ids, reporter.as_ref(), sync).await?;
    if batch.any_synced {
        state.enable_automatic_sync();
    }
    let clean = batch.all_succeeded
        && batch.warnings.is_empty()
        && results
            .iter()
            .all(|result| !matches!(result, WakeSyncAccountResult::Failed { .. }));
    if let Some(reporter) = reporter {
        reporter.emit_finished(batch.any_synced);
    }
    if let Some(app_handle) = app_handle {
        if !batch.warnings.is_empty() {
            emit_sync_event_log_only(app_handle, SYNC_WARNING_EVENT, batch.warnings);
        }
        if batch.any_synced {
            emit_sync_event_log_only(app_handle, SYNC_COMPLETED_EVENT, ());
            if clean {
                emit_sync_event_log_only(app_handle, SYNC_SUCCEEDED_EVENT, ());
            }
        }
    }
    results.extend(batch.results);
    Ok(results)
}

fn select_wake_accounts(
    db: &Mutex<DbManager>,
    wake_scheduled_accounts: &mut HashSet<AccountId>,
) -> DomainResult<(Vec<AccountId>, Vec<WakeSyncAccountResult>)> {
    let mut eligible = Vec::new();
    let mut deferred = Vec::new();
    for account in load_scheduler_accounts(db)?
        .into_iter()
        .filter(|account| account.sync_on_wake)
    {
        let account_id = account.id.as_ref().to_string();
        clear_invalid_scheduler_next_retry_at(db, &account.id);
        match active_retry_at(db, &account.id) {
            Ok(Some(retry_at)) => {
                wake_scheduled_accounts.insert(account.id);
                deferred.push(WakeSyncAccountResult::Backoff {
                    account_id,
                    retry_at,
                });
            }
            Ok(None) if waiting_for_credential_access(db, &account) => {
                deferred.push(WakeSyncAccountResult::WaitingForCredentialAccess { account_id });
            }
            Ok(None) => eligible.push(account.id),
            Err(error) => deferred.push(WakeSyncAccountResult::Failed {
                account_id,
                message: AppError::from(error).to_string(),
            }),
        }
    }
    Ok((eligible, deferred))
}

struct WakeSyncBatch {
    results: Vec<WakeSyncAccountResult>,
    warnings: Vec<AccountSyncWarning>,
    any_synced: bool,
    all_succeeded: bool,
}

async fn run_wake_accounts<F>(
    state: &SchedulerState,
    schedules: &mut ScheduleBook,
    account_ids: Vec<AccountId>,
    reporter: Option<&SyncProgressReporter>,
    mut sync: impl FnMut(Account) -> F + Send,
) -> Result<WakeSyncBatch, WakeSyncError>
where
    F: Future<Output = Result<ProviderSyncOutcome, AppError>> + Send,
{
    let mut batch = WakeSyncBatch {
        results: Vec::with_capacity(account_ids.len()),
        warnings: Vec::new(),
        any_synced: false,
        all_succeeded: true,
    };
    for account_id in account_ids {
        let latest_account = match load_scheduler_account(&state.db, &account_id) {
            Ok(Some(account)) if account.included_in_bulk_sync() && account.sync_on_wake => account,
            Ok(_) => continue,
            Err(error) => {
                batch.all_succeeded = false;
                batch.results.push(WakeSyncAccountResult::Failed {
                    account_id: account_id.0,
                    message: AppError::from(error).to_string(),
                });
                continue;
            }
        };
        check_wake_sync_shutdown(&state.shutdown_draining)?;
        let outcome = run_background_account_sync(
            &state.db,
            &mut schedules.accounts,
            &latest_account,
            reporter,
            &mut batch.warnings,
            sync(latest_account.clone()),
        )
        .await;
        batch.results.push(match outcome {
            Ok(schedule_updated) => {
                batch.any_synced = true;
                batch.all_succeeded &= schedule_updated;
                WakeSyncAccountResult::Succeeded {
                    account_id: account_id.0,
                }
            }
            Err(error) => {
                schedules.wake_scheduled_accounts.insert(account_id.clone());
                batch.all_succeeded = false;
                WakeSyncAccountResult::Failed {
                    account_id: account_id.0,
                    message: error.to_string(),
                }
            }
        });
    }
    Ok(batch)
}
