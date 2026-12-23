use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tracing::warn;

use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_preference::SqlitePreferenceRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::repository::account::AccountRepository;
use crate::repository::preference::PreferenceRepository;
use crate::service::app_error::{lock_db, AppError};
use crate::service::sync_scheduler::SchedulerState;

use super::account_failure::SyncFailure;
use super::all_accounts::{run_sync_for_accounts_guarded, SyncResult};
use super::failure_log::{log_sync_completion, log_sync_failure, log_sync_warning, SyncTrigger};
use super::finish_plan::{
    finish_input_from_result, plan_finish, FinishInput, FinishPlan, SyncEntry,
};
use super::freshrss::{repair_greader_remote_state, GReaderSession, LeaseOnFailure, SessionError};
use super::local_import_export::run_local_account_auto_import;
use super::progress::{SyncGuard, SyncProgressReporter};
use super::purge_old_articles;
use super::warnings::{AccountSyncWarning, AccountSyncWarningDetail, AccountSyncWarningKind};

const STARTUP_REMOTE_STATE_REPAIR_KEY: &str = "startup_remote_state_repair_v1";
const STARTUP_REMOTE_STATE_REPAIR_VALUE: &str = "done";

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

pub(crate) fn startup_credential_policy(
    store_read_used: &AtomicBool,
    startup_sync_accounts: &[Account],
) -> StartupCredentialPolicy {
    if startup_sync_accounts.is_empty() || store_read_used.swap(true, Ordering::SeqCst) {
        StartupCredentialPolicy::Background
    } else {
        StartupCredentialPolicy::ReadStore
    }
}

pub(crate) fn startup_remote_state_repair_pending(db: &Mutex<DbManager>) -> Result<bool, AppError> {
    let db_guard = lock_db(db)?;
    let preference_repo = SqlitePreferenceRepository::new(db_guard.reader());
    Ok(preference_repo
        .get(STARTUP_REMOTE_STATE_REPAIR_KEY)?
        .as_deref()
        != Some(STARTUP_REMOTE_STATE_REPAIR_VALUE))
}

pub(crate) fn prioritize_startup_sync_accounts(
    accounts: Vec<Account>,
    preferred_account_id: Option<&str>,
) -> Vec<Account> {
    let Some(preferred_account_id) = preferred_account_id else {
        return accounts;
    };

    let (preferred, mut others): (Vec<_>, Vec<_>) = accounts
        .into_iter()
        .partition(|account| account.id.as_ref() == preferred_account_id);
    let mut prioritized = preferred;
    prioritized.append(&mut others);
    prioritized
}

fn mark_startup_remote_state_repair_complete(db: &Mutex<DbManager>) -> Result<(), AppError> {
    let db_guard = lock_db(db)?;
    let preference_repo = SqlitePreferenceRepository::new(db_guard.writer());
    preference_repo.set(
        STARTUP_REMOTE_STATE_REPAIR_KEY,
        STARTUP_REMOTE_STATE_REPAIR_VALUE,
    )?;
    Ok(())
}

fn startup_remote_state_repair_marker_warning(error: &AppError) -> AccountSyncWarning {
    AccountSyncWarning {
        account_id: "startup".to_string(),
        account_name: "Startup sync".to_string(),
        kind: AccountSyncWarningKind::Generic,
        message: format!(
            "Startup remote-state repair completed, but the completion marker could not be saved: {error}"
        ),
        retry_at: None,
        retry_in_seconds: None,
        detail: AccountSyncWarningDetail::StartupRepairMarkerFailed {
            message: error.to_string(),
        },
    }
}

pub(crate) fn record_startup_remote_state_repair_complete(
    db: &Mutex<DbManager>,
    sync_result: &mut SyncResult,
) {
    if let Err(error) = mark_startup_remote_state_repair_complete(db) {
        warn!(
            "Startup remote-state repair completed but marker save failed; repair will be retried on next startup: {error}"
        );
        sync_result
            .warnings
            .push(startup_remote_state_repair_marker_warning(&error));
    }
}

pub(crate) fn startup_remote_state_repair_succeeded(
    startup_sync_accounts: &[Account],
    repair_only_accounts: &[Account],
    repaired_account_ids: &[String],
    sync_result: &SyncResult,
) -> bool {
    if !sync_result.synced {
        return false;
    }

    let repaired_account_ids = repaired_account_ids
        .iter()
        .map(String::as_str)
        .collect::<std::collections::HashSet<_>>();

    if !repair_only_accounts.is_empty() {
        return repair_only_accounts
            .iter()
            .all(|account| repaired_account_ids.contains(account.id.as_ref()));
    }

    let failed_ids = sync_result
        .failed
        .iter()
        .map(|failure| failure.account_id.as_str())
        .collect::<std::collections::HashSet<_>>();

    startup_sync_accounts
        .iter()
        .filter(|account| matches!(account.kind, ProviderKind::FreshRss))
        .all(|account| !failed_ids.contains(account.id.as_ref()))
}

pub(crate) fn should_enable_automatic_sync_after_startup(
    sync_result: &SyncResult,
    startup_sync_accounts: &[Account],
    _repair_only_accounts: &[Account],
) -> bool {
    let input = FinishInput {
        has_startup_targets: !startup_sync_accounts.is_empty(),
        ..finish_input_from_result(sync_result)
    };
    plan_finish(&input, SyncEntry::Startup).enable_automatic
}

pub(crate) fn select_startup_sync_accounts(accounts: &[Account]) -> Vec<Account> {
    accounts
        .iter()
        .filter(|account| account.sync_enabled && account.sync_on_startup)
        .cloned()
        .collect()
}

pub(crate) fn select_startup_repair_only_accounts(accounts: &[Account]) -> Vec<Account> {
    accounts
        .iter()
        .filter(|account| {
            matches!(account.kind, ProviderKind::FreshRss)
                && account.sync_enabled
                && !account.sync_on_startup
        })
        .cloned()
        .collect()
}

pub(crate) fn select_startup_import_supplement_accounts<'a>(
    all_accounts: &'a [Account],
    startup_sync_accounts: &'a [Account],
) -> impl Iterator<Item = &'a Account> {
    let startup_ids = startup_sync_accounts
        .iter()
        .map(|account| account.id.as_ref())
        .collect::<std::collections::HashSet<_>>();

    all_accounts.iter().filter(move |account| {
        matches!(account.kind, ProviderKind::Local)
            && account.sync_enabled
            && !startup_ids.contains(account.id.as_ref())
    })
}

pub(crate) async fn run_startup_sync(
    db: &Mutex<DbManager>,
    flags: StartupSyncFlags<'_>,
    scheduler: &SchedulerState,
    preferred_account_id: Option<&str>,
    make_reporter: impl FnOnce(usize) -> Option<SyncProgressReporter>,
    notify: impl FnOnce(FinishPlan, &SyncResult),
) -> Result<SyncResult, AppError> {
    let all_accounts = {
        let db_guard = lock_db(db)?;
        let account_repo = SqliteAccountRepository::new(db_guard.reader());
        account_repo.find_all()?
    };
    let startup_sync_accounts = select_startup_sync_accounts(&all_accounts);
    let startup_sync_accounts =
        prioritize_startup_sync_accounts(startup_sync_accounts, preferred_account_id);
    let local_startup_import_warnings =
        run_local_account_startup_import_supplement(db, &all_accounts, &startup_sync_accounts);
    let repair_pending = startup_remote_state_repair_pending(db)?;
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
        db,
        flags,
        make_reporter,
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
                record_startup_remote_state_repair_complete(db, &mut outcome.sync_result);
            }

            if should_enable_automatic_sync_after_startup(
                &outcome.sync_result,
                &startup_sync_accounts,
                &repair_only_accounts,
            ) {
                scheduler.enable_automatic_sync();
            }
            let plan = plan_finish(
                &finish_input_from_result(&outcome.sync_result),
                SyncEntry::Startup,
            );
            if plan.purge {
                purge_old_articles(db);
            }
            notify(plan, &outcome.sync_result);
        },
    )
    .await?;
    Ok(outcome.sync_result)
}

pub(crate) fn run_local_account_startup_import_supplement(
    db: &Mutex<DbManager>,
    all_accounts: &[Account],
    startup_sync_accounts: &[Account],
) -> Vec<AccountSyncWarning> {
    select_startup_import_supplement_accounts(all_accounts, startup_sync_accounts)
        .filter_map(|account| {
            run_local_account_auto_import(db, &account.id).map(|warning| AccountSyncWarning {
                account_id: account.id.as_ref().to_string(),
                account_name: account.name.clone(),
                kind: warning.kind,
                message: warning.message,
                retry_at: warning.retry_at,
                retry_in_seconds: warning.retry_in_seconds,
                detail: warning.detail,
            })
        })
        .collect()
}

pub(crate) struct StartupSyncFlags<'a> {
    pub(crate) syncing: &'a AtomicBool,
    pub(crate) store_read_used: &'a AtomicBool,
}

pub(crate) struct StartupSyncAndRepairOutcome {
    pub(crate) sync_result: SyncResult,
    pub(crate) repaired_account_ids: Vec<String>,
}

fn log_startup_finish_result(outcome: &StartupSyncAndRepairOutcome, finish_warning_start: usize) {
    for warning in outcome
        .sync_result
        .warnings
        .iter()
        .skip(finish_warning_start)
    {
        log_sync_warning(
            SyncTrigger::Startup,
            &ProviderKind::FreshRss,
            warning.kind,
            &warning.detail,
        );
    }
    log_sync_completion(SyncTrigger::Startup, None, &outcome.sync_result);
}

/// Runs repair and sync under one guard, holding it through finish and completion logging.
pub(crate) async fn run_startup_sync_and_repair(
    db: &Mutex<DbManager>,
    flags: StartupSyncFlags<'_>,
    make_reporter: impl FnOnce(usize) -> Option<SyncProgressReporter>,
    startup_sync_accounts: Vec<Account>,
    repair_only_accounts: Vec<Account>,
    local_startup_import_warnings: Vec<AccountSyncWarning>,
    finish: impl FnOnce(&mut StartupSyncAndRepairOutcome),
) -> Result<StartupSyncAndRepairOutcome, AppError> {
    let StartupSyncFlags {
        syncing,
        store_read_used,
    } = flags;
    if syncing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        tracing::info!("Sync already in progress, skipping startup sync");
        let mut outcome = StartupSyncAndRepairOutcome {
            sync_result: SyncResult {
                synced: false,
                total: 0,
                succeeded: 0,
                failed: Vec::new(),
                warnings: local_startup_import_warnings,
            },
            repaired_account_ids: Vec::new(),
        };
        let finish_warning_start = outcome.sync_result.warnings.len();
        finish(&mut outcome);
        log_startup_finish_result(&outcome, finish_warning_start);
        return Ok(outcome);
    }
    let _guard = SyncGuard(syncing);

    let mut repaired_account_ids = Vec::new();
    let mut repair_failures = Vec::new();
    for account in &repair_only_accounts {
        match GReaderSession::establish(account).await {
            Ok(session) => match repair_greader_remote_state(db, account, &session).await {
                Ok(()) => repaired_account_ids.push(account.id.as_ref().to_string()),
                Err(error) => {
                    log_sync_failure(SyncTrigger::StartupRepair, &account.kind, &error);
                    repair_failures.push(SyncFailure::from(error).to_account_sync_error(account));
                }
            },
            Err(error @ SessionError::MissingUsername) => {
                error.log_skip_with_context(account, "remote-state repair");
                repaired_account_ids.push(account.id.as_ref().to_string());
            }
            Err(error) => {
                let failure = SyncFailure::from(error);
                log_sync_failure(SyncTrigger::StartupRepair, &account.kind, &failure.error);
                repair_failures.push(failure.to_account_sync_error(account));
            }
        }
    }

    let mut sync_result = if startup_sync_accounts.is_empty() {
        SyncResult {
            synced: !repaired_account_ids.is_empty(),
            total: repair_only_accounts.len(),
            succeeded: repaired_account_ids.len(),
            failed: repair_failures.clone(),
            warnings: Vec::new(),
        }
    } else {
        let reporter = make_reporter(startup_sync_accounts.len());
        let credentials = startup_credential_policy(store_read_used, &startup_sync_accounts);
        let mut result = run_sync_for_accounts_guarded(
            db,
            startup_sync_accounts,
            reporter,
            credentials,
            SyncTrigger::Startup,
        )
        .await?;
        result.total += repair_only_accounts.len();
        result.succeeded += repaired_account_ids.len();
        result.failed.extend(repair_failures.clone());
        if !repair_failures.is_empty() {
            result.synced = true;
        }
        result
    };
    sync_result.warnings.extend(local_startup_import_warnings);

    let mut outcome = StartupSyncAndRepairOutcome {
        sync_result,
        repaired_account_ids,
    };
    let finish_warning_start = outcome.sync_result.warnings.len();
    finish(&mut outcome);
    log_startup_finish_result(&outcome, finish_warning_start);
    Ok(outcome)
}
