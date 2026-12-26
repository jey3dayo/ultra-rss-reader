use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;

use crate::domain::account::Account;
#[cfg(test)]
use crate::domain::error::PROVIDER_RETRY_AFTER_MAX_SECONDS;
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
#[cfg(test)]
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::repository::account::AccountRepository;
#[cfg(test)]
use crate::repository::sync_state::{SyncState, SyncStateRepository, SyncStateScopeKey};
use crate::service::app_error::AppError;
use crate::service::sync::failure_log::{
    log_background_sync_outcome, log_sync_failure, log_sync_panic, SyncTrigger,
};
use crate::service::sync::progress::{
    SyncProgressKind, SyncProgressReporter, SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
    SYNC_WARNING_EVENT,
};
use crate::service::sync::provider_outcome::ProviderSyncOutcome;
use crate::service::sync::warnings::{
    AccountSyncWarning, AccountSyncWarningDetail, AccountSyncWarningKind,
};

mod accounts;
mod backoff;
mod lifecycle;
mod outcomes;
mod scheduling;
mod wake;

pub(crate) use scheduling::WakeSyncError;
#[cfg(test)]
pub(crate) use tests::exercise_first_wake_failure_retry;
pub(crate) use wake::run_wake_sync;
pub use wake::WakeSyncAccountResult;

pub(crate) use backoff::waiting_for_credential_access;
#[cfg(test)]
use backoff::{
    backoff_persistence_failure_warning, calculate_backoff, calculate_backoff_secs,
    clear_invalid_next_retry_at, increment_error_count, retry_after_seconds_from_app_error,
};
use backoff::{
    clear_invalid_scheduler_next_retry_at, complete_failed_account_sync, is_in_backoff,
    persisted_retry_next_sync, push_scheduler_warning, reset_error_count,
};
#[cfg(test)]
use scheduling::account_interval;
use scheduling::{
    acquire_scheduler_sync_guard, prune_deleted_account_schedules, schedule_completed_account_sync,
    schedule_failed_account_sync, select_due_accounts_for_tick, upsert_account_schedule,
    AccountSchedule, ScheduleBook,
};

use accounts::*;
use lifecycle::*;
pub use lifecycle::{drain_sync_scheduler_shutdown, request_sync_scheduler_shutdown};
use outcomes::*;

const SCHEDULER_TICK_INTERVAL_SECS: u64 = 10;
const DEFAULT_SYNC_INTERVAL_SECS: u64 = 3_600;
const MAX_BACKOFF_SHIFT_BITS: u32 = 10;
const MAX_BACKOFF_MULTIPLIER: u64 = 1 << MAX_BACKOFF_SHIFT_BITS;

const TICK_INTERVAL: Duration = Duration::from_secs(SCHEDULER_TICK_INTERVAL_SECS);
const MAX_BACKOFF: Duration = Duration::from_secs(DEFAULT_SYNC_INTERVAL_SECS);
const MAX_SCHEDULER_WARNINGS_PER_TICK: usize = 16;
const MAX_ACCOUNTS_PER_SCHEDULER_TICK: usize = 1;
static INVALID_NEXT_RETRY_CLEANUP_FAILURES: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
static SCHEDULER_LIFECYCLE: OnceLock<Mutex<SchedulerLifecycle>> = OnceLock::new();

/// Start a background task that periodically syncs accounts based on their
/// individual `sync_interval_secs` settings.
///
/// Each account is tracked independently. On failure, exponential backoff
/// is applied using `sync_state.error_count`. On success, `error_count` is
/// reset and the next sync is scheduled at `now + sync_interval_secs`.
#[cfg(not(test))]
pub(crate) fn start_sync_scheduler<F>(
    app_handle: AppHandle,
    state: Arc<SchedulerState>,
    mut sync: impl FnMut(Account) -> F + Send + 'static,
) where
    F: Future<Output = Result<ProviderSyncOutcome, AppError>> + Send + 'static,
{
    tracing::info!("Starting background sync scheduler");

    let scheduler_start = {
        let Ok(mut lifecycle) = scheduler_lifecycle().lock() else {
            tracing::warn!("Background sync scheduler start skipped: lifecycle lock poisoned");
            return;
        };
        let Some(scheduler_start) = prepare_scheduler_start(&mut lifecycle) else {
            tracing::warn!("Background sync scheduler already running; duplicate start skipped");
            return;
        };
        scheduler_start
    };

    let shutdown = scheduler_start.shutdown;
    let running = scheduler_start.running;
    let task = tauri::async_runtime::spawn(async move {
        let _running_guard = SchedulerTaskRunningGuard(running);
        loop {
            tokio::select! {
                () = tokio::time::sleep(TICK_INTERVAL) => {}
                () = wait_for_automatic_sync_enabled(
                    &state.automatic_sync_enabled,
                    &state.automatic_sync_notify,
                ), if !state.is_automatic_sync_enabled() => continue,
                () = shutdown.wait() => {
                    tracing::info!("Background sync scheduler stopped");
                    return;
                }
            }

            run_scheduler_tick_with(Some(&app_handle), &state, Instant::now(), &mut sync).await;
        }
    });

    let Ok(mut lifecycle) = scheduler_lifecycle().lock() else {
        tracing::warn!("Background sync scheduler start skipped: lifecycle lock poisoned");
        task.abort();
        return;
    };
    register_scheduler_task(&mut lifecycle, task);
}

pub(crate) struct SchedulerState {
    db: Arc<Mutex<DbManager>>,
    syncing: Arc<AtomicBool>,
    shutdown_draining: AtomicBool,
    automatic_sync_enabled: AtomicBool,
    automatic_sync_notify: Notify,
    sync_schedules: tokio::sync::Mutex<ScheduleBook>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MainWindowCloseDecision {
    StartShutdownDrain,
    BlockNativeOperationInFlight,
    IgnoreAlreadyDraining,
}

impl SchedulerState {
    pub(crate) fn new(db: Arc<Mutex<DbManager>>, syncing: Arc<AtomicBool>) -> Self {
        Self {
            db,
            syncing,
            shutdown_draining: AtomicBool::new(false),
            automatic_sync_enabled: AtomicBool::new(false),
            automatic_sync_notify: Notify::new(),
            sync_schedules: Default::default(),
        }
    }

    pub(crate) fn enable_automatic_sync(&self) {
        enable_automatic_sync(&self.automatic_sync_enabled, &self.automatic_sync_notify);
    }

    pub(crate) fn is_automatic_sync_enabled(&self) -> bool {
        self.automatic_sync_enabled.load(Ordering::SeqCst)
    }

    pub(crate) fn begin_shutdown_drain(
        &self,
        update_download_in_flight: bool,
    ) -> MainWindowCloseDecision {
        if self.shutdown_draining.load(Ordering::SeqCst) {
            return MainWindowCloseDecision::IgnoreAlreadyDraining;
        }
        if update_download_in_flight {
            return MainWindowCloseDecision::BlockNativeOperationInFlight;
        }
        let Some(guard) = acquire_scheduler_sync_guard(&self.syncing) else {
            return MainWindowCloseDecision::BlockNativeOperationInFlight;
        };

        let was_draining = self.shutdown_draining.swap(true, Ordering::SeqCst);
        drop(guard);
        if was_draining {
            MainWindowCloseDecision::IgnoreAlreadyDraining
        } else {
            MainWindowCloseDecision::StartShutdownDrain
        }
    }
}

pub(crate) fn enable_automatic_sync(
    automatic_sync_enabled: &AtomicBool,
    automatic_sync_notify: &Notify,
) {
    if !automatic_sync_enabled.swap(true, Ordering::SeqCst) {
        automatic_sync_notify.notify_waiters();
    }
}

async fn run_scheduler_tick_with<F>(
    app_handle: Option<&AppHandle>,
    state: &SchedulerState,
    now: Instant,
    mut sync: impl FnMut(Account) -> F + Send,
) where
    F: Future<Output = Result<ProviderSyncOutcome, AppError>> + Send,
{
    if state.shutdown_draining.load(Ordering::SeqCst) {
        return;
    }
    let Ok(mut schedules) = state.sync_schedules.try_lock() else {
        return;
    };

    let automatic = state.is_automatic_sync_enabled();
    let Some(accounts) =
        load_tick_accounts_or_report_failure(app_handle, state, &mut schedules, automatic, now)
    else {
        return;
    };

    let due_accounts =
        select_scheduler_due_accounts(&state.db, &accounts, &schedules.accounts, now);
    if due_accounts.is_empty() {
        return;
    }

    let _sync_guard = match acquire_scheduler_sync_guard(state.syncing.as_ref()) {
        Some(guard) => guard,
        None => {
            tracing::debug!("Skipping scheduled sync: another sync in progress");
            return;
        }
    };
    if state.shutdown_draining.load(Ordering::SeqCst) {
        return;
    }

    let outcome = run_due_account_syncs(
        &state.db,
        &mut schedules.accounts,
        due_accounts,
        app_handle,
        &mut sync,
    )
    .await;
    if let Some(app_handle) = app_handle {
        emit_scheduler_tick_finish(
            app_handle,
            &state.db,
            outcome.any_synced,
            outcome.all_succeeded,
            outcome.warnings,
            automatic,
        );
    }
}

fn load_tick_accounts_or_report_failure(
    app_handle: Option<&AppHandle>,
    state: &SchedulerState,
    schedules: &mut ScheduleBook,
    automatic: bool,
    now: Instant,
) -> Option<Vec<Account>> {
    match scheduler_tick_accounts(&state.db, schedules, automatic, now) {
        Ok(accounts) => Some(accounts),
        Err(error) => {
            tracing::warn!("Skipping scheduled sync: failed to load accounts: {error}");
            if let Some(app_handle) = app_handle {
                if let Err(emit_error) = app_handle.emit(
                    SYNC_WARNING_EVENT,
                    vec![scheduler_load_failure_warning(&error)],
                ) {
                    tracing::warn!("Failed to emit sync-warning event: {emit_error}");
                }
            }
            None
        }
    }
}

struct TickSyncOutcome {
    any_synced: bool,
    all_succeeded: bool,
    warnings: Vec<AccountSyncWarning>,
}

async fn run_due_account_syncs<F>(
    db: &Mutex<DbManager>,
    schedules: &mut HashMap<String, AccountSchedule>,
    due_accounts: Vec<&Account>,
    app_handle: Option<&AppHandle>,
    sync: &mut impl FnMut(Account) -> F,
) -> TickSyncOutcome
where
    F: Future<Output = Result<ProviderSyncOutcome, AppError>> + Send,
{
    let mut outcome = TickSyncOutcome {
        any_synced: false,
        all_succeeded: true,
        warnings: Vec::new(),
    };
    let reporter = app_handle.map(|app_handle| {
        let reporter = SyncProgressReporter::new(
            app_handle.clone(),
            SyncProgressKind::Automatic,
            due_accounts.len(),
        );
        reporter.emit_started(None);
        reporter
    });

    for account in due_accounts {
        if let Ok(schedule_updated) = run_background_account_sync(
            db,
            schedules,
            account,
            reporter.as_ref(),
            &mut outcome.warnings,
            sync(account.clone()),
        )
        .await
        {
            outcome.any_synced = true;
            outcome.all_succeeded &= schedule_updated;
        } else {
            outcome.all_succeeded = false;
        }
    }

    if let Some(reporter) = reporter {
        reporter.emit_finished(outcome.any_synced);
    }
    outcome
}

fn scheduler_tick_accounts(
    db: &Mutex<DbManager>,
    schedules: &mut ScheduleBook,
    automatic: bool,
    now: Instant,
) -> DomainResult<Vec<Account>> {
    if !automatic && schedules.wake_scheduled_accounts.is_empty() {
        return Ok(Vec::new());
    }

    let mut accounts = load_scheduler_accounts(db)?;
    prune_deleted_account_schedules(&mut schedules.accounts, &accounts);
    if automatic {
        schedules.wake_scheduled_accounts.clear();
    } else {
        accounts.retain(|account| {
            account.sync_on_wake && schedules.wake_scheduled_accounts.contains(&account.id)
        });
        let eligible_ids: HashSet<_> = accounts.iter().map(|account| &account.id).collect();
        schedules
            .wake_scheduled_accounts
            .retain(|id| eligible_ids.contains(id));
    }

    refresh_account_schedules(db, &mut schedules.accounts, &accounts, now);
    Ok(accounts)
}

fn refresh_account_schedules(
    db: &Mutex<DbManager>,
    schedules: &mut HashMap<String, AccountSchedule>,
    accounts: &[Account],
    now: Instant,
) {
    // Ensure every account has a schedule entry and keep existing
    // entries aligned with account setting changes.
    for account in accounts {
        let id = account.id.as_ref().to_string();
        let persisted_retry_next_sync = persisted_retry_next_sync(db, &account.id, now);
        upsert_account_schedule(schedules, id, account, now, persisted_retry_next_sync);
    }
}

fn select_scheduler_due_accounts<'a>(
    db: &Mutex<DbManager>,
    accounts: &'a [Account],
    schedules: &HashMap<String, AccountSchedule>,
    now: Instant,
) -> Vec<&'a Account> {
    select_due_accounts_for_tick(accounts, schedules, now, usize::MAX)
        .into_iter()
        .filter(|account| {
            // Repair corrupt retry state before the pure backoff check reads it.
            clear_invalid_scheduler_next_retry_at(db, &account.id);
            !is_in_backoff(db, &account.id)
        })
        .filter(|account| !backoff::waiting_for_credential_access(db, account))
        .take(MAX_ACCOUNTS_PER_SCHEDULER_TICK)
        .collect()
}

pub async fn wait_for_automatic_sync_enabled(
    automatic_sync_enabled: &std::sync::atomic::AtomicBool,
    automatic_sync_notify: &tokio::sync::Notify,
) {
    loop {
        let notified = automatic_sync_notify.notified();
        tokio::pin!(notified);
        // Register the waiter before checking the flag so an
        // enable_automatic_sync() that lands between the check and the
        // await cannot be missed (lost wakeup).
        notified.as_mut().enable();
        if automatic_sync_enabled.load(Ordering::SeqCst) {
            return;
        }
        notified.await;
    }
}

#[cfg(test)]
mod tests;
