mod account_sync;
mod failure_log;
mod finish_plan;
mod local_feed_health;
mod local_import_export;
mod manual;
mod progress;
mod remote_feed_health;
mod scheduler;

pub(crate) use progress::{
    emit_sync_event_log_only, SyncProgressReporter, SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
};

pub(crate) use crate::service::sync::progress::SYNC_WARNING_EVENT;

pub(crate) use super::sync_providers::ProviderSyncOutcome;
pub use crate::service::sync::purge_old_articles;
pub use account_sync::run_full_sync;
pub(crate) use account_sync::sync_account;
#[cfg(test)]
pub(crate) use account_sync::sync_feed;
pub(crate) use failure_log::{
    log_background_sync_outcome, log_local_feed_fetch_failure, log_sync_failure, log_sync_panic,
    SyncTrigger,
};

#[cfg(not(test))]
pub(crate) use local_feed_health::{
    __cmd__get_local_feed_sync_statuses, __tauri_command_name_get_local_feed_sync_statuses,
};
#[cfg(not(test))]
pub(crate) use manual::{
    __cmd__get_account_sync_status, __cmd__get_sync_state, __cmd__trigger_sync,
    __cmd__trigger_sync_account, __cmd__trigger_sync_feed,
    __tauri_command_name_get_account_sync_status, __tauri_command_name_get_sync_state,
    __tauri_command_name_trigger_sync, __tauri_command_name_trigger_sync_account,
    __tauri_command_name_trigger_sync_feed,
};
#[cfg(not(test))]
pub(crate) use remote_feed_health::{
    __cmd__get_remote_feed_sync_statuses, __tauri_command_name_get_remote_feed_sync_statuses,
};
#[cfg(not(test))]
pub(crate) use scheduler::{
    __cmd__trigger_automatic_sync, __cmd__trigger_startup_sync, __cmd__trigger_wake_sync,
    __tauri_command_name_trigger_automatic_sync, __tauri_command_name_trigger_startup_sync,
    __tauri_command_name_trigger_wake_sync,
};

#[cfg(test)]
use crate::commands::dto::{
    AccountSyncError, AccountSyncWarning, AccountSyncWarningDetail, AccountSyncWarningKind,
    SyncResult,
};
#[cfg(test)]
use crate::domain::types::FeedId;
#[cfg(test)]
use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
#[cfg(test)]
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
#[cfg(test)]
use crate::repository::local_account_sync_settings::LocalAccountSyncSettingsRepository;
#[cfg(test)]
use crate::repository::sync_state::SyncState;
#[cfg(test)]
use crate::repository::sync_state::SyncStateRepository;
#[cfg(test)]
use crate::repository::sync_state::SyncStateScopeKey;
#[cfg(test)]
use crate::service::sync_scheduler::enable_automatic_sync;
#[cfg(test)]
use account_sync::{
    run_local_account_startup_import_supplement, run_startup_sync_and_repair,
    run_sync_for_accounts_with_mode, run_sync_for_accounts_with_progress,
};
pub use local_feed_health::get_local_feed_sync_statuses;
pub use manual::{
    get_account_sync_status, get_sync_state, trigger_sync, trigger_sync_account, trigger_sync_feed,
};
#[cfg(test)]
use progress::{
    next_sync_progress_completed, next_sync_progress_session_id, sync_event_emit_warning, SyncGuard,
};
pub use remote_feed_health::get_remote_feed_sync_statuses;
#[cfg(test)]
use scheduler::{
    clear_scheduler_sync_status, map_account_sync_status, prioritize_startup_sync_accounts,
    record_startup_remote_state_repair_complete, select_startup_repair_only_accounts,
    select_startup_sync_accounts, should_enable_automatic_sync_after_startup,
    startup_remote_state_repair_succeeded,
};
pub use scheduler::{
    run_automatic_sync, trigger_automatic_sync, trigger_startup_sync, trigger_wake_sync,
};
#[cfg(test)]
mod tests;

#[cfg(any(target_os = "macos", test))]
pub(crate) use scheduler::clear_scheduler_backoff;
