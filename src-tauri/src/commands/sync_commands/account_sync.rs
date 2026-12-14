use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::AppHandle;

use crate::commands::dto::{AccountSyncWarning, AppError, SyncProgressKind};
use crate::commands::sync_providers::{repair_greader_remote_state, GReaderSession, SessionError};
use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::infra::db::connection::DbManager;

use super::failure_log::{log_sync_completion, log_sync_failure, log_sync_warning, SyncTrigger};
use super::progress::{SyncGuard, SyncProgressReporter};

mod startup;

pub(crate) use crate::service::sync::account_failure::SyncFailure;
#[cfg(test)]
pub(crate) use crate::service::sync::all_accounts::run_sync_for_accounts_with_progress;
#[cfg(all(test, target_os = "macos"))]
pub(super) use crate::service::sync::all_accounts::sync_account_with_lease_policy;
#[cfg(all(test, target_os = "macos"))]
pub(crate) use crate::service::sync::all_accounts::sync_account_with_mode;
pub(crate) use crate::service::sync::all_accounts::{
    run_full_sync_with_progress, run_sync_for_accounts_guarded, run_sync_for_accounts_with_mode,
    sync_account, SyncResult,
};
#[cfg(test)]
pub(super) use crate::service::sync::freshrss::LeaseOnFailure;
#[cfg(test)]
pub(super) use crate::service::sync::freshrss::{
    release_lease_after_failed_interactive_sync, sync_feed_with_session_result,
    sync_freshrss_account_with_session_result, sync_greader_account_and_confirm_connection,
};
pub(crate) use crate::service::sync::local_import_export::run_local_account_auto_import;
#[cfg(test)]
pub(crate) use crate::service::sync::single_feed::sync_feed;
#[cfg(test)]
pub(super) use crate::service::sync::startup::{
    startup_credential_policy, StartupCredentialPolicy,
};
pub(crate) use startup::{
    run_local_account_startup_import_supplement, run_startup_sync_and_repair, StartupSyncFlags,
};

pub use crate::service::sync::all_accounts::run_full_sync;
