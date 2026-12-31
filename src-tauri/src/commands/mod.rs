pub mod account_commands;
pub mod article_commands;
pub mod browser_webview_commands;
pub mod credential_storage_commands;
pub mod database_commands;
pub mod dto;
pub mod feed_commands;
pub mod feed_tag_commands;
pub mod feed_tag_sync;
pub mod feed_tag_transfer_commands;
pub mod local_account_sync_commands;
pub mod local_mcp;
pub mod log_commands;
pub mod mute_keyword_commands;
pub mod opml_commands;
pub mod platform_commands;
pub mod preference_commands;
pub mod raindrop_commands;
pub mod settings_profile_commands;
pub mod share_commands;
pub mod sync_commands;
pub mod sync_folder_commands;
mod sync_providers;
pub mod tag_commands;
pub mod updater_commands;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, TryLockError};

use dto::{AppError, AppErrorKind};
use tauri::Url;

use crate::browser_webview::BrowserWebviewTracker;
use crate::infra::db::connection::DbManager;
pub(crate) use crate::service::app_error::{lock_db, APP_STATE_POISONED_ERROR};
use crate::service::sync_scheduler::SchedulerState;

const BROWSER_URL_SCHEME_ERROR: &str = "Only http:// and https:// URLs are supported";
const DATABASE_BUSY_ERROR: &str =
    "Database is busy. Wait for the current operation to finish and try again.";
pub(crate) const DATABASE_MAINTENANCE_BUSY_ERROR: &str =
    "Database maintenance is unavailable while syncing. Try again after sync completes.";

#[cfg(test)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CommandDbLockPolicy {
    TryLockDb,
    BlockingLock,
    AsyncCommandBlockingLock,
    NoDatabaseLock,
}

#[cfg(test)]
pub(crate) fn command_db_lock_policy(command_name: &str) -> Option<CommandDbLockPolicy> {
    let policy = match command_name {
        "get_database_info"
        | "vacuum_database"
        | "backup_database"
        | "export_migration_bundle"
        | "export_feed_tags"
        | "preview_feed_tag_import"
        | "import_feed_tags"
        | "import_opml"
        | "import_settings_profile"
        | "preview_settings_profile_import"
        | "cleanup_feed_integrity_orphans"
        | "check_for_update"
        | "download_update"
        | "restart_app" => CommandDbLockPolicy::TryLockDb,
        "open_in_browser"
        | "check_browser_embed_support"
        | "create_or_update_browser_webview"
        | "set_browser_webview_bounds"
        | "focus_browser_webview"
        | "get_browser_webview_current_url"
        | "go_back_browser_webview"
        | "go_forward_browser_webview"
        | "reload_browser_webview"
        | "close_browser_webview"
        | "copy_to_clipboard"
        | "add_to_reading_list"
        | "has_raindrop_token"
        | "set_raindrop_token"
        | "remove_raindrop_token"
        | "save_to_raindrop"
        | "get_platform_info"
        | "get_dev_runtime_options"
        | "reset_oversized_dev_credentials_store"
        | "get_credential_storage"
        | "discover_feeds"
        | "get_release_history"
        | "get_release_notes"
        | "open_log_dir"
        | "list_notification_history"
        | "clear_notification_history"
        | "record_notification_history_entry"
        | "reveal_exported_opml"
        | "get_sync_state"
        | "record_read_diagnostics_batch" => CommandDbLockPolicy::NoDatabaseLock,
        "list_accounts"
        | "get_account_cloudflare_access"
        | "update_account_sync"
        | "rename_account"
        | "list_folders"
        | "create_folder"
        | "reorder_folders"
        | "reset_folder_order"
        | "list_feeds"
        | "update_feed_display_settings"
        | "get_feed_site_domain_approval"
        | "set_feed_site_domain_approval"
        | "get_account_sync_status"
        | "get_local_feed_sync_statuses"
        | "get_remote_feed_sync_statuses"
        | "get_article"
        | "list_articles"
        | "list_account_articles"
        | "list_feed_article_summaries"
        | "list_feed_starred_counts"
        | "list_folder_articles"
        | "list_feed_tagged_articles"
        | "list_starred_articles"
        | "list_recent_articles"
        | "count_account_unread_articles"
        | "count_feed_tagged_unread_articles"
        | "count_account_starred_articles"
        | "mark_account_read"
        | "mark_account_starred_read"
        | "count_old_unread_articles"
        | "mark_old_unread_read"
        | "unstar_account_articles"
        | "get_feed_integrity_report"
        | "mark_article_read"
        | "record_article_view"
        | "clear_article_view_history"
        | "mark_articles_read"
        | "mark_feed_read"
        | "mark_feed_tag_read"
        | "mark_folder_read"
        | "toggle_article_star"
        | "export_opml_to_file"
        | "export_settings_profile"
        | "export_settings_profile_to_file"
        | "search_articles"
        | "search_feed_tagged_articles"
        | "list_mute_keywords"
        | "create_mute_keyword"
        | "update_mute_keyword"
        | "delete_mute_keyword"
        | "set_mute_auto_mark_read"
        | "get_local_account_sync_settings"
        | "set_local_account_sync_settings"
        | "export_local_account_sync_operations"
        | "import_local_account_sync_operations"
        | "get_preferences"
        | "set_preference"
        | "list_feed_tags"
        | "reorder_feed_tags"
        | "create_feed_tag"
        | "rename_feed_tag"
        | "delete_feed_tag"
        | "add_feed_tag_links"
        | "remove_feed_tag_links"
        | "list_tags"
        | "reorder_tags"
        | "create_tag"
        | "rename_tag"
        | "delete_tag"
        | "create_tag_and_assign_article"
        | "tag_article"
        | "untag_article"
        | "get_article_tags"
        | "list_articles_by_tag"
        | "get_tag_article_counts" => CommandDbLockPolicy::BlockingLock,
        "add_account"
        | "test_account_connection"
        | "update_account_credentials"
        | "delete_account"
        | "set_credential_storage"
        | "add_local_feed"
        | "delete_feed"
        | "rename_feed"
        | "update_feed_url"
        | "rename_folder"
        | "update_feed_folder"
        | "get_feed_tag_sync"
        | "get_local_mcp_access"
        | "set_local_mcp_read_access"
        | "set_local_mcp_organization_access"
        | "configure_feed_tag_sync"
        | "run_feed_tag_sync"
        | "open_sync_folder"
        | "trigger_sync"
        | "trigger_startup_sync"
        | "trigger_wake_sync"
        | "trigger_sync_account"
        | "trigger_sync_feed"
        | "trigger_automatic_sync" => CommandDbLockPolicy::AsyncCommandBlockingLock,
        _ => return None,
    };
    Some(policy)
}

#[derive(Debug)]
pub(crate) struct DatabaseMaintenanceGuard<'a>(&'a AtomicBool);

impl Drop for DatabaseMaintenanceGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub(crate) fn start_database_maintenance(
    syncing: &AtomicBool,
) -> Result<DatabaseMaintenanceGuard<'_>, AppError> {
    syncing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .map(|_| DatabaseMaintenanceGuard(syncing))
        .map_err(|_| database_maintenance_busy_error())
}

pub(crate) fn database_maintenance_busy_error() -> AppError {
    AppError::UserVisibleWithKind {
        message: DATABASE_MAINTENANCE_BUSY_ERROR.to_string(),
        kind: AppErrorKind::DatabaseMaintenanceBusy,
    }
}

pub(crate) fn parse_browser_http_url(url: &str) -> Result<Url, AppError> {
    let parsed: Url = url.parse().map_err(|_| AppError::UserVisible {
        message: BROWSER_URL_SCHEME_ERROR.to_string(),
    })?;

    match parsed.scheme() {
        "http" | "https" if parsed.username().is_empty() && parsed.password().is_none() => {
            Ok(parsed)
        }
        _ => Err(AppError::UserVisible {
            message: BROWSER_URL_SCHEME_ERROR.to_string(),
        }),
    }
}

pub(crate) fn redacted_browser_url_for_display(raw_url: &str) -> String {
    match raw_url.parse::<Url>() {
        Ok(mut url) if url.scheme() == "http" || url.scheme() == "https" => {
            let has_non_origin_parts =
                url.path() != "/" || url.query().is_some() || url.fragment().is_some();
            let _ = url.set_username("");
            let _ = url.set_password(None);
            url.set_path("/");
            url.set_query(None);
            url.set_fragment(None);
            let origin = url.to_string().trim_end_matches('/').to_string();
            if has_non_origin_parts {
                return format!("{origin}/...");
            }
            url.to_string()
        }
        Ok(url) => format!("{}://<redacted>", url.scheme()),
        Err(_) => "<invalid-url>".to_string(),
    }
}

pub(crate) fn redacted_browser_diagnostic_text(value: &str) -> String {
    value
        .split_whitespace()
        .map(redacted_browser_diagnostic_token)
        .collect::<Vec<_>>()
        .join(" ")
}

fn redacted_browser_diagnostic_token(token: &str) -> String {
    let trailing_punctuation = token
        .chars()
        .rev()
        .take_while(|c| matches!(c, ')' | ',' | '.' | ';' | '!' | '?' | ':'))
        .count();
    let (url_token, trailing) = token.split_at(token.len().saturating_sub(trailing_punctuation));

    match url_token.parse::<Url>() {
        Ok(url) if url.scheme() == "http" || url.scheme() == "https" => {
            format!(
                "{}{}",
                redacted_browser_url_for_display(url_token),
                trailing
            )
        }
        _ => token.to_string(),
    }
}

pub(crate) fn try_lock_db(db: &Mutex<DbManager>) -> Result<MutexGuard<'_, DbManager>, AppError> {
    match db.try_lock() {
        Ok(guard) => Ok(guard),
        Err(TryLockError::WouldBlock) => Err(AppError::UserVisibleWithKind {
            message: DATABASE_BUSY_ERROR.to_string(),
            kind: AppErrorKind::DatabaseLocked,
        }),
        Err(TryLockError::Poisoned(error)) => {
            tracing::error!("Database mutex poisoned: {error}");
            Err(AppError::UserVisible {
                message: APP_STATE_POISONED_ERROR.to_string(),
            })
        }
    }
}

pub(crate) fn lock_browser_webview(
    browser_webview: &Mutex<BrowserWebviewTracker>,
) -> Result<MutexGuard<'_, BrowserWebviewTracker>, AppError> {
    browser_webview.lock().map_err(|error| {
        tracing::error!("Browser webview mutex poisoned: {error}");
        AppError::UserVisible {
            message: APP_STATE_POISONED_ERROR.to_string(),
        }
    })
}

pub struct AppState {
    pub db: Arc<Mutex<DbManager>>,
    pub syncing: Arc<AtomicBool>,
    pub(crate) scheduler: Arc<SchedulerState>,
    pub startup_store_read_used: Arc<AtomicBool>,
    pub browser_webview: Mutex<BrowserWebviewTracker>,
    pub(crate) opml_export_reveal: opml_commands::OpmlExportReveal,
}

#[cfg(not(test))]
impl AppState {
    pub(crate) fn new(db: DbManager) -> Self {
        let db = Arc::new(Mutex::new(db));
        let syncing = Arc::new(AtomicBool::new(false));
        let scheduler = Arc::new(SchedulerState::new(Arc::clone(&db), Arc::clone(&syncing)));
        Self {
            db,
            syncing,
            scheduler,
            startup_store_read_used: Arc::new(AtomicBool::new(false)),
            browser_webview: Mutex::new(BrowserWebviewTracker::default()),
            opml_export_reveal: opml_commands::OpmlExportReveal::default(),
        }
    }
}

#[cfg(test)]
mod tests;
