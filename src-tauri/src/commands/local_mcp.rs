use serde::Serialize;
use tauri::{AppHandle, Webview};

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
use tauri::{Emitter, EventTarget, Manager};

use super::dto::AppError;
#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
use super::AppState;
#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
use crate::local_mcp::Access;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Unsupported,
    Blocked,
    Disabled,
    Enabled,
    Unavailable,
}

#[derive(Serialize)]
pub struct AccessInfo {
    status: Status,
    write_status: Status,
    read_granted: bool,
    command: Option<String>,
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
fn companion_command() -> Option<String> {
    let path = std::env::current_exe()
        .ok()?
        .with_file_name(format!("urr-mcp{}", std::env::consts::EXE_SUFFIX));
    if !path.is_absolute() || !path.symlink_metadata().ok()?.is_file() {
        return None;
    }
    path.into_os_string().into_string().ok()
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
) -> Result<AccessInfo, AppError> {
    if window.label() != "main" {
        return Err(unavailable());
    }
    #[cfg(any(
        all(debug_assertions, feature = "local-mcp-preview"),
        feature = "local-mcp-direct"
    ))]
    return tauri::async_runtime::spawn_blocking(move || {
        let state = app.try_state::<AppState>().ok_or_else(unavailable)?;
        let access = app.try_state::<Access>().ok_or_else(unavailable)?;
        let readiness = access
            .snapshot(&state.db, &account_id)
            .map_err(|_| unavailable())?;
        Ok(AccessInfo {
            status: readiness.read,
            write_status: readiness.write,
            read_granted: readiness.read_granted,
            command: companion_command(),
        })
    })
    .await
    .map_err(|_| unavailable())?;

    #[cfg(not(any(
        all(debug_assertions, feature = "local-mcp-preview"),
        feature = "local-mcp-direct"
    )))]
    {
        let _ = (app, account_id);
        Ok(AccessInfo {
            status: Status::Unsupported,
            write_status: Status::Unsupported,
            read_granted: false,
            command: None,
        })
    }
}

#[tauri::command]
pub async fn set_local_mcp_read_access(
    app: AppHandle,
    window: Webview,
    account_id: String,
    enabled: bool,
) -> Result<(), AppError> {
    if window.label() != "main" {
        return Err(unavailable());
    }
    #[cfg(any(
        all(debug_assertions, feature = "local-mcp-preview"),
        feature = "local-mcp-direct"
    ))]
    return tauri::async_runtime::spawn_blocking(move || {
        let state = app.try_state::<AppState>().ok_or_else(unavailable)?;
        let access = app.try_state::<Access>().ok_or_else(unavailable)?;
        access
            .set_read_grant(&state.db, &account_id, enabled)
            .map_err(|_| unavailable())?;
        refresh(&app);
        Ok(())
    })
    .await
    .map_err(|_| unavailable())?;

    #[cfg(not(any(
        all(debug_assertions, feature = "local-mcp-preview"),
        feature = "local-mcp-direct"
    )))]
    {
        let _ = (app, account_id, enabled);
        Err(unavailable())
    }
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
fn label_notifier(app: AppHandle) -> std::sync::Arc<dyn Fn(&str) + Send + Sync> {
    std::sync::Arc::new(move |account| {
        let _ = app.emit_to(EventTarget::webview("main"), "mcp-labels-changed", account);
    })
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
pub(crate) fn refresh(app: &AppHandle) {
    if let (Some(access), Some(state)) = (app.try_state::<Access>(), app.try_state::<AppState>()) {
        if access
            .refresh(state.db.clone(), label_notifier(app.clone()))
            .is_err()
        {
            tracing::warn!("Could not refresh local MCP access");
        }
    }
}
