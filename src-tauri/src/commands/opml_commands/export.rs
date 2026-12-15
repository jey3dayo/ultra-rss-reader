use std::path::Path;

use tauri::State;

use crate::commands::dto::AppError;
use crate::commands::AppState;
use crate::infra::db::connection::DbManager;
use crate::service::opml::export::{
    generate_export_opml_in_db, validate_opml_export_path, write_opml_export_atomic,
};

#[tauri::command]
pub fn export_opml_to_file(
    state: State<'_, AppState>,
    account_id: String,
    path: String,
) -> Result<(), AppError> {
    let path = validate_opml_export_path(path)?;
    let db = crate::commands::lock_db(&state.db)?;
    export_opml_to_file_in_db(&db, account_id, &path)
}

pub(crate) fn export_opml_to_file_in_db(
    db: &DbManager,
    account_id: String,
    path: &Path,
) -> Result<(), AppError> {
    let opml = generate_export_opml_in_db(db, account_id)?;
    write_opml_export_atomic(path, &opml)
}
