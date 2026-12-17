use serde::Serialize;
use tauri::{AppHandle, Webview};

#[cfg(all(debug_assertions, feature = "local-mcp-preview"))]
use tauri::Manager;

use super::dto::AppError;
#[cfg(all(debug_assertions, feature = "local-mcp-preview"))]
use super::AppState;
#[cfg(all(debug_assertions, feature = "local-mcp-preview"))]
use crate::local_mcp::Access;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Unsupported,
    Blocked,
    Disabled,
    Enabled,
    OtherAccount,
}

fn unavailable() -> AppError {
    AppError::UserVisible {
        message: "Local MCP access is unavailable".into(),
    }
}

#[tauri::command]
pub async fn get_local_mcp_access(
    app: AppHandle,
    window: Webview,
    account_id: String,
) -> Result<Status, AppError> {
    if window.label() != "main" {
        return Err(unavailable());
    }
    #[cfg(all(debug_assertions, feature = "local-mcp-preview"))]
    return tauri::async_runtime::spawn_blocking(move || {
        let state = app.try_state::<AppState>().ok_or_else(unavailable)?;
        let access = app.try_state::<Access>().ok_or_else(unavailable)?;
        Ok(access.status(&state.db, &account_id))
    })
    .await
    .map_err(|_| unavailable())?;

    #[cfg(not(all(debug_assertions, feature = "local-mcp-preview")))]
    {
        let _ = (app, account_id);
        Ok(Status::Unsupported)
    }
}

#[tauri::command]
pub async fn set_local_mcp_access(
    app: AppHandle,
    window: Webview,
    account_id: String,
    enabled: bool,
) -> Result<Status, AppError> {
    if window.label() != "main" {
        return Err(unavailable());
    }
    #[cfg(all(debug_assertions, feature = "local-mcp-preview"))]
    return tauri::async_runtime::spawn_blocking(move || {
        let state = app.try_state::<AppState>().ok_or_else(unavailable)?;
        let access = app.try_state::<Access>().ok_or_else(unavailable)?;
        access
            .set(state.db.clone(), &account_id, enabled)
            .map_err(|_| unavailable())?;
        Ok(access.status(&state.db, &account_id))
    })
    .await
    .map_err(|_| unavailable())?;

    #[cfg(not(all(debug_assertions, feature = "local-mcp-preview")))]
    {
        let _ = (app, account_id, enabled);
        Err(unavailable())
    }
}

#[cfg(all(debug_assertions, feature = "local-mcp-preview"))]
pub(super) fn revoke_account(app: &AppHandle, account_id: &str) {
    if let Some(access) = app.try_state::<Access>() {
        access.revoke_account(account_id);
    }
}
