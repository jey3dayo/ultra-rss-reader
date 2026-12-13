use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::AppHandle;
use tracing::warn;

use crate::commands::dto::{AccountSyncWarning, AppError, SyncProgressKind, SyncResult};
use crate::commands::sync_providers::{
    repair_greader_remote_state, sync_local_feed, GReaderSession, SessionError,
};
use crate::domain::account::Account;
use crate::domain::feed::Feed;
use crate::domain::provider::ProviderKind;
use crate::infra::db::connection::DbManager;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::infra::provider::local::LocalProvider;
use crate::service::sync::local_feed::sync_local_account_feeds;

use super::failure_log::{
    log_sync_completion, log_sync_failure, log_sync_request, log_sync_warning, SyncTrigger,
};
use super::local_import_export::{run_local_account_auto_export, run_local_account_auto_import};
use super::progress::{SyncGuard, SyncProgressReporter};
use super::scheduler::{clear_scheduler_sync_status, load_bulk_sync_accounts};
use super::ProviderSyncOutcome;

mod startup;

pub(crate) use crate::service::sync::account_failure::SyncFailure;
pub(super) use crate::service::sync::freshrss::LeaseOnFailure;
#[cfg(test)]
pub(super) use crate::service::sync::freshrss::{
    release_lease_after_failed_interactive_sync, sync_feed_with_session_result,
    sync_freshrss_account_with_session_result, sync_greader_account_and_confirm_connection,
};
use crate::service::sync::freshrss::{sync_freshrss_account, sync_freshrss_feed};
#[cfg(test)]
pub(super) use startup::startup_credential_policy;
pub(crate) use startup::{
    run_local_account_startup_import_supplement, run_startup_sync_and_repair, StartupSyncFlags,
};

/// Sync a single account, returning warnings on soft anomalies and Err on hard failures.
pub(crate) async fn sync_account(
    db: &Mutex<DbManager>,
    account: &Account,
) -> Result<ProviderSyncOutcome, AppError> {
    sync_account_with_mode(db, account, CredentialLookupMode::Background)
        .await
        .map_err(|failure| failure.error)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StartupCredentialPolicy {
    Background,
    ReadStore,
}

impl StartupCredentialPolicy {
    pub(super) fn mode_for(self, account: &Account) -> CredentialLookupMode {
        match self {
            Self::Background => CredentialLookupMode::Background,
            Self::ReadStore => CredentialLookupMode::for_startup_sync(account.id.as_ref()),
        }
    }

    pub(super) fn lease_on_failure(self) -> LeaseOnFailure {
        match self {
            Self::Background => LeaseOnFailure::Release,
            Self::ReadStore => LeaseOnFailure::Keep,
        }
    }
}

pub(crate) async fn sync_account_with_mode(
    db: &Mutex<DbManager>,
    account: &Account,
    mode: CredentialLookupMode,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    sync_account_with_lease_policy(db, account, mode, LeaseOnFailure::Release).await
}

pub(super) async fn sync_account_with_lease_policy(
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

#[cfg(test)]
pub(crate) async fn sync_feed(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &Feed,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    sync_feed_with_mode(db, account, feed, CredentialLookupMode::Background).await
}

pub(crate) async fn sync_feed_with_mode(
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

/// Run a full sync for all accounts. Shared by `trigger_sync` command and the background scheduler.
///
/// Uses `syncing` as a concurrent-execution guard: if another sync is already
/// in progress the call returns a `SyncResult { synced: false, .. }` immediately.
pub async fn run_full_sync(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
) -> Result<SyncResult, AppError> {
    run_full_sync_with_progress(db, syncing, None).await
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

/// `finish` runs while the `syncing` guard is still held, so post-sync work
/// such as purging cannot overlap database maintenance.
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

/// Runs the account-sync body assuming the `syncing` flag/[`SyncGuard`] is
/// already held by the caller. Callers that need to hold the guard across
/// additional work (e.g. a startup remote-state repair step that must not
/// race with a concurrent sync) should acquire the CAS themselves and call
/// this function directly instead of `run_sync_for_accounts_with_progress`,
/// which would otherwise fail its own CAS against the caller's guard.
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

    // Sync accounts concurrently using join_all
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
