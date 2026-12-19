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
use crate::local_mcp::{Access, Permission};

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Unsupported,
    Blocked,
    Disabled,
    Enabled,
    WriteEnabled,
    ReadUnavailable,
    OtherAccount,
}

#[derive(Serialize)]
pub struct AccessInfo {
    status: Status,
    paired: bool,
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
        let (status, paired) = access
            .snapshot(&state.db, &account_id)
            .map_err(|_| unavailable())?;
        Ok(AccessInfo {
            status,
            paired,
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
            paired: false,
            command: None,
        })
    }
}

#[tauri::command]
pub async fn set_local_mcp_access(
    app: AppHandle,
    window: Webview,
    account_id: String,
    enabled: bool,
    write_access: Option<bool>,
) -> Result<Status, AppError> {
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
        let permission = enabled.then_some(if write_access == Some(true) {
            Permission::Write
        } else {
            Permission::Read
        });
        let notifier = app.clone();
        access
            .set(
                state.db.clone(),
                &account_id,
                permission,
                std::sync::Arc::new(move |account| {
                    let _ = notifier.emit_to(
                        EventTarget::webview("main"),
                        "mcp-labels-changed",
                        account,
                    );
                }),
            )
            .map_err(|_| unavailable())?;
        access
            .snapshot(&state.db, &account_id)
            .map(|(status, _)| status)
            .map_err(|_| unavailable())
    })
    .await
    .map_err(|_| unavailable())?;

    #[cfg(not(any(
        all(debug_assertions, feature = "local-mcp-preview"),
        feature = "local-mcp-direct"
    )))]
    {
        let _ = (app, account_id, enabled, write_access);
        Err(unavailable())
    }
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
pub(super) fn revoke_account(app: &AppHandle, account_id: &str) {
    if let (Some(access), Some(state)) = (app.try_state::<Access>(), app.try_state::<AppState>()) {
        access.retire_stale_account(&state.db, account_id);
    }
}
