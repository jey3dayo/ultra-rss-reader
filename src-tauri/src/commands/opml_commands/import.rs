use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use tauri::State;

use crate::commands::dto::{AppError, FeedDto};
use crate::commands::start_database_maintenance;
use crate::commands::try_lock_db;
use crate::commands::AppState;
use crate::infra::db::connection::DbManager;
use crate::infra::opml::OpmlFeed;
use crate::service::opml::{import, parse_import_opml};

#[cfg(test)]
pub(crate) use crate::service::opml::validate_opml_feed_url;

#[tauri::command]
pub fn import_opml(
    state: State<'_, AppState>,
    opml_content: String,
    account_id: String,
) -> Result<Vec<FeedDto>, AppError> {
    import_opml_inner(&state.db, &state.syncing, &opml_content, account_id)
}

pub(crate) fn import_opml_inner(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    opml_content: &str,
    account_id: String,
) -> Result<Vec<FeedDto>, AppError> {
    let _maintenance_guard = start_database_maintenance(syncing)?;
    let parsed_feeds = parse_import_opml(opml_content)?;

    let db = try_lock_db(db)?;

    import_opml_in_db(&db, &parsed_feeds, account_id)
}

pub(crate) fn import_opml_in_db(
    db: &DbManager,
    parsed_feeds: &[OpmlFeed],
    account_id: String,
) -> Result<Vec<FeedDto>, AppError> {
    let feeds = import::import_opml_in_db(db, parsed_feeds, account_id)?;
    Ok(feeds.into_iter().map(FeedDto::from).collect())
}
