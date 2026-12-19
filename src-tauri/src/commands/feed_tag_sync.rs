use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::commands::dto::AppError;
use crate::commands::AppState;
use crate::service::feed_tag_sync::{configure, failed, run, status, Outcome, Setting, Status};

#[tauri::command]
pub async fn get_feed_tag_sync(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<Status, AppError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || status(&db, &account_id))
        .await
        .map_err(|_| failed())?
}

#[tauri::command]
pub async fn configure_feed_tag_sync(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
    setting: Setting,
) -> Result<bool, AppError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = if matches!(setting, Setting::Choose | Setting::ChangeFolder) {
            let Some(file) = app.dialog().file().blocking_pick_folder() else {
                return Ok(false);
            };
            let path = file.into_path().map_err(|_| failed())?;
            Some(path.to_str().ok_or_else(failed)?.to_owned())
        } else {
            None
        };
        #[cfg(any(
            all(debug_assertions, feature = "local-mcp-preview"),
            feature = "local-mcp-direct"
        ))]
        let refresh = matches!(
            setting,
            Setting::Choose
                | Setting::Resume { .. }
                | Setting::Pause
                | Setting::Disconnect
                | Setting::ChangeFolder
                | Setting::DisableInbox
                | Setting::EnableInbox
        );
        configure(&db, &account_id, setting, path)?;
        #[cfg(any(
            all(debug_assertions, feature = "local-mcp-preview"),
            feature = "local-mcp-direct"
        ))]
        if refresh {
            super::local_mcp::refresh(&app);
        }
        Ok(true)
    })
    .await
    .map_err(|_| failed())?
}

#[tauri::command]
pub async fn run_feed_tag_sync(state: State<'_, AppState>) -> Result<Vec<Outcome>, AppError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || run(&db))
        .await
        .map_err(|_| failed())?
}
