use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tracing::warn;

use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_preference::SqlitePreferenceRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::repository::preference::PreferenceRepository;
use crate::service::app_error::{lock_db, AppError};

use super::all_accounts::SyncResult;
use super::finish_plan::{finish_input_from_result, plan_finish, FinishInput, SyncEntry};
use super::freshrss::LeaseOnFailure;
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
        matches!(account.kind, ProviderKind::Local) && !startup_ids.contains(account.id.as_ref())
    })
}
