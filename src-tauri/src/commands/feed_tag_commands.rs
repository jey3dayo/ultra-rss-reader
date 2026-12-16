use tauri::State;

use crate::commands::dto::AppError;
use crate::commands::{lock_db, AppState};
use crate::domain::feed_tag::{FeedTag, FeedTagChange};
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;

#[tauri::command]
pub fn list_feed_tags(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<Vec<FeedTag>, AppError> {
    let db = lock_db(&state.db)?;
    Ok(SqliteFeedTagRepository::new(db.reader(), &account_id)?.list()?)
}

#[tauri::command]
pub fn create_feed_tag(
    state: State<'_, AppState>,
    account_id: String,
    name: String,
) -> Result<FeedTag, AppError> {
    let db = lock_db(&state.db)?;
    Ok(SqliteFeedTagRepository::new(db.writer(), &account_id)?.create(&name)?)
}

#[tauri::command]
pub fn rename_feed_tag(
    state: State<'_, AppState>,
    account_id: String,
    tag_id: String,
    name: String,
) -> Result<FeedTag, AppError> {
    let db = lock_db(&state.db)?;
    Ok(SqliteFeedTagRepository::new(db.writer(), &account_id)?.rename(&tag_id, &name)?)
}

#[tauri::command]
pub fn delete_feed_tag(
    state: State<'_, AppState>,
    account_id: String,
    tag_id: String,
) -> Result<(), AppError> {
    let db = lock_db(&state.db)?;
    SqliteFeedTagRepository::new(db.writer(), &account_id)?.delete(&tag_id)?;
    Ok(())
}

#[tauri::command]
pub fn add_feed_tag_links(
    state: State<'_, AppState>,
    account_id: String,
    tag_ids: Vec<String>,
    feed_ids: Vec<String>,
) -> Result<(), AppError> {
    let db = lock_db(&state.db)?;
    SqliteFeedTagRepository::new(db.writer(), &account_id)?.change_links(
        FeedTagChange::Add,
        &tag_ids,
        &feed_ids,
    )?;
    Ok(())
}

#[tauri::command]
pub fn remove_feed_tag_links(
    state: State<'_, AppState>,
    account_id: String,
    tag_ids: Vec<String>,
    feed_ids: Vec<String>,
) -> Result<(), AppError> {
    let db = lock_db(&state.db)?;
    SqliteFeedTagRepository::new(db.writer(), &account_id)?.change_links(
        FeedTagChange::Remove,
        &tag_ids,
        &feed_ids,
    )?;
    Ok(())
}
