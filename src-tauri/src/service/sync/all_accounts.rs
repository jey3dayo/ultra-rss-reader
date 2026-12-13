use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::AppHandle;
use tracing::warn;

use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::infra::provider::local::LocalProvider;
use crate::repository::account::AccountRepository;
use crate::service::app_error::{lock_db, AppError};
use crate::service::sync::account_failure::SyncFailure;
use crate::service::sync::failure_log::{
    log_sync_completion, log_sync_failure, log_sync_request, log_sync_warning, SyncTrigger,
};
use crate::service::sync::finish_plan::{finish_input_from_result, plan_finish, SyncEntry};
use crate::service::sync::freshrss::{sync_freshrss_account, LeaseOnFailure};
use crate::service::sync::local_feed::sync_local_account_feeds;
use crate::service::sync::local_import_export::{
    run_local_account_auto_export, run_local_account_auto_import,
};
use crate::service::sync::progress::{
    emit_sync_event_log_only, emit_sync_warnings, SyncGuard, SyncProgressKind,
    SyncProgressReporter, SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
};
use crate::service::sync::provider_outcome::ProviderSyncOutcome;
use crate::service::sync::purge_old_articles;
use crate::service::sync::scheduler_state::clear_scheduler_sync_status;
use crate::service::sync::warnings::AccountSyncWarning;
use crate::service::sync_scheduler::SchedulerState;

#[derive(Debug, Serialize, Clone)]
pub struct SyncResult {
    /// Whether any sync actually ran (false = skipped because already in progress)
    pub synced: bool,
    pub total: usize,
    pub succeeded: usize,
    pub failed: Vec<crate::service::sync::account_failure::AccountSyncError>,
    pub warnings: Vec<AccountSyncWarning>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StartupCredentialPolicy {
    Background,
    ReadStore,
}

impl StartupCredentialPolicy {
    pub(crate) fn mode_for(self, account: &Account) -> CredentialLookupMode {
        match self {
            Self::Background => CredentialLookupMode::Background,
            Self::ReadStore => CredentialLookupMode::for_startup_sync(account.id.as_ref()),
        }
    }

    pub(crate) fn lease_on_failure(self) -> LeaseOnFailure {
        match self {
            Self::Background => LeaseOnFailure::Release,
            Self::ReadStore => LeaseOnFailure::Keep,
        }
    }
}

pub(crate) fn load_bulk_sync_accounts(db: &Mutex<DbManager>) -> Result<Vec<Account>, AppError> {
    let db_guard = lock_db(db)?;
    let account_repo = SqliteAccountRepository::new(db_guard.reader());
    Ok(account_repo
        .find_all()?
        .into_iter()
        .filter(|account| account.included_in_bulk_sync())
        .collect())
}

pub(crate) async fn sync_account(
    db: &Mutex<DbManager>,
    account: &Account,
) -> Result<ProviderSyncOutcome, AppError> {
    sync_account_with_mode(db, account, CredentialLookupMode::Background)
        .await
        .map_err(|failure| failure.error)
}

pub(crate) async fn sync_account_with_mode(
    db: &Mutex<DbManager>,
    account: &Account,
    mode: CredentialLookupMode,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    sync_account_with_lease_policy(db, account, mode, LeaseOnFailure::Release).await
}

pub(crate) async fn sync_account_with_lease_policy(
    db: &Mutex<DbManager>,
    account: &Account,
    mode: CredentialLookupMode,
    lease_on_failure: LeaseOnFailure,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    match account.kind {
        ProviderKind::Local => {
            let provider = LocalProvider::new();
            let mut warnings = Vec::new();
            if let Some(warning) = run_local_account_auto_import(db, &account.id) {
                warnings.push(warning);
            }
            sync_local_account_feeds(db, &provider, &account.id, &mut warnings).await?;
            if let Some(warning) = run_local_account_auto_export(db, &account.id) {
                warnings.push(warning);
            }
            Ok(ProviderSyncOutcome { warnings })
        }
        ProviderKind::FreshRss => sync_freshrss_account(db, account, mode, lease_on_failure).await,
        ProviderKind::Quarantined => Err(AppError::UserVisible {
            message: "Account configuration is quarantined".into(),
        }
        .into()),
    }
}

pub async fn run_full_sync(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
) -> Result<SyncResult, AppError> {
    run_full_sync_with_progress(db, syncing, None).await
}

pub(crate) async fn run_manual_full_sync(
    app_handle: &AppHandle,
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    scheduler: &SchedulerState,
) -> Result<SyncResult, AppError> {
    let accounts = load_bulk_sync_accounts(db)?;
    let reporter = SyncProgressReporter::new(
        app_handle.clone(),
        SyncProgressKind::ManualAll,
        accounts.len(),
    );
    run_sync_for_accounts_with_mode(
        db,
        syncing,
        accounts,
        Some(reporter),
        |account| CredentialLookupMode::for_user_sync(account.id.as_ref()),
        SyncTrigger::ManualAll,
        |result| {
            let plan = plan_finish(&finish_input_from_result(result), SyncEntry::ManualAll);
            if plan.enable_automatic {
                scheduler.enable_automatic_sync();
            }
            if plan.purge {
                purge_old_articles(db);
            }
            if plan.emit_warning {
                emit_sync_warnings(app_handle, result);
            }
            if plan.emit_completed {
                emit_sync_event_log_only(app_handle, SYNC_COMPLETED_EVENT, ());
            }
            if plan.emit_succeeded {
                emit_sync_event_log_only(app_handle, SYNC_SUCCEEDED_EVENT, ());
            }
        },
    )
    .await
}

pub(crate) async fn run_full_sync_with_progress(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    reporter: Option<SyncProgressReporter>,
) -> Result<SyncResult, AppError> {
    let accounts = load_bulk_sync_accounts(db)?;
    run_sync_for_accounts_with_progress(db, syncing, accounts, reporter).await
}

pub(crate) async fn run_sync_for_accounts_with_progress(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    accounts: Vec<Account>,
    reporter: Option<SyncProgressReporter>,
) -> Result<SyncResult, AppError> {
    run_sync_for_accounts_with_mode(
        db,
        syncing,
        accounts,
        reporter,
        |_| CredentialLookupMode::Background,
        SyncTrigger::Background,
        |_| {},
    )
    .await
}

pub(crate) async fn run_sync_for_accounts_with_mode(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    accounts: Vec<Account>,
    reporter: Option<SyncProgressReporter>,
    mode: impl Fn(&Account) -> CredentialLookupMode,
    trigger: SyncTrigger,
    finish: impl FnOnce(&SyncResult),
) -> Result<SyncResult, AppError> {
    if syncing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        if matches!(trigger, SyncTrigger::ManualAll) {
            log_sync_request(trigger, None, false);
        } else {
            tracing::info!("Sync already in progress, skipping");
        }
        return Ok(SyncResult {
            synced: false,
            total: 0,
            succeeded: 0,
            failed: Vec::new(),
            warnings: Vec::new(),
        });
    }
    let _guard = SyncGuard(syncing);
    if matches!(trigger, SyncTrigger::ManualAll) {
        log_sync_request(trigger, None, true);
    }

    let result = run_sync_for_accounts_guarded_with_mode(
        db,
        accounts,
        reporter,
        mode,
        LeaseOnFailure::Release,
        trigger,
    )
    .await?;
    finish(&result);
    log_sync_completion(trigger, None, &result);
    Ok(result)
}

pub(crate) async fn run_sync_for_accounts_guarded(
    db: &Mutex<DbManager>,
    accounts: Vec<Account>,
    reporter: Option<SyncProgressReporter>,
    credentials: StartupCredentialPolicy,
    trigger: SyncTrigger,
) -> Result<SyncResult, AppError> {
    run_sync_for_accounts_guarded_with_mode(
        db,
        accounts,
        reporter,
        |account| credentials.mode_for(account),
        credentials.lease_on_failure(),
        trigger,
    )
    .await
}

async fn run_sync_for_accounts_guarded_with_mode(
    db: &Mutex<DbManager>,
    accounts: Vec<Account>,
    reporter: Option<SyncProgressReporter>,
    mode: impl Fn(&Account) -> CredentialLookupMode,
    lease_on_failure: LeaseOnFailure,
    trigger: SyncTrigger,
) -> Result<SyncResult, AppError> {
    let total = accounts.len();
    let mut succeeded = 0usize;
    let mut failed = Vec::new();
    let mut warnings = Vec::new();

    if let Some(reporter) = reporter.as_ref() {
        reporter.emit_started(None);
    }

    let futures: Vec<_> = accounts
        .into_iter()
        .map(|account| {
            let reporter = reporter.clone();
            let mode = mode(&account);
            async move {
                if let Some(reporter) = reporter.as_ref() {
                    reporter.emit_account_started(&account);
                }
                let result =
                    sync_account_with_lease_policy(db, &account, mode, lease_on_failure).await;
                if let Some(reporter) = reporter.as_ref() {
                    reporter.emit_account_finished(&account, result.is_ok());
                }
                (account, result)
            }
        })
        .collect();
    let results = futures::future::join_all(futures).await;

    for (account, result) in results {
        match result {
            Ok(outcome) => {
                succeeded += 1;
                if let Err(error) = clear_scheduler_sync_status(db, &account.id) {
                    warn!(
                        account_id = %account.id.as_ref(),
                        "Failed to clear scheduler sync status after manual sync: {error}"
                    );
                }
                warnings.extend(outcome.warnings.into_iter().map(|warning| {
                    log_sync_warning(trigger, &account.kind, warning.kind, &warning.detail);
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
            }
            Err(failure) => {
                warn!(account_id = %account.id.as_ref(), "Sync failed for account: {}", failure.error);
                log_sync_failure(trigger, &account.kind, &failure.error);
                failed.push(failure.to_account_sync_error(&account));
            }
        }
    }

    if let Some(reporter) = reporter.as_ref() {
        reporter.emit_finished(failed.is_empty());
    }

    Ok(SyncResult {
        synced: true,
        total,
        succeeded,
        failed,
        warnings,
    })
}
