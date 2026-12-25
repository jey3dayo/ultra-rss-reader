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
    read_granted: bool,
    organization_granted: bool,
    organization_status: Status,
    legacy_inbox_only: bool,
    command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    client_args: Option<[String; 2]>,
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
            read_granted: readiness.read_granted,
            organization_granted: readiness.organization_granted,
            organization_status: readiness.organization,
            legacy_inbox_only: readiness.legacy_inbox_only,
            command: companion_command(),
            client_args: access.client_args().map_err(|_| unavailable())?,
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
            read_granted: false,
            organization_granted: false,
            organization_status: Status::Unsupported,
            legacy_inbox_only: false,
            command: None,
            client_args: None,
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
    set_access(app, window, account_id, enabled, false).await
}

#[tauri::command]
pub async fn set_local_mcp_organization_access(
    app: AppHandle,
    window: Webview,
    account_id: String,
    enabled: bool,
) -> Result<(), AppError> {
    set_access(app, window, account_id, enabled, true).await
}

async fn set_access(
    app: AppHandle,
    window: Webview,
    account_id: String,
    enabled: bool,
    organization: bool,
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
        if organization {
            access.set_organization_grant(&state.db, &account_id, enabled)
        } else {
            access.set_read_grant(&state.db, &account_id, enabled)
        }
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
        let _ = (app, account_id, enabled, organization);
        Err(unavailable())
    }
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
fn notifier(app: AppHandle, event: &'static str) -> std::sync::Arc<dyn Fn(&str) + Send + Sync> {
    std::sync::Arc::new(move |account| {
        let _ = app.emit_to(EventTarget::webview("main"), event, account);
    })
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
pub(crate) fn refresh(app: &AppHandle) {
    if let (Some(access), Some(state)) = (app.try_state::<Access>(), app.try_state::<AppState>()) {
        if access
            .refresh(
                state.db.clone(),
                state.syncing.clone(),
                notifier(app.clone(), "mcp-labels-changed"),
                notifier(app.clone(), "mcp-folders-changed"),
                notifier(app.clone(), "mcp-unsubscribed"),
                notifier(app.clone(), "mcp-mute-keywords-changed"),
            )
            .is_err()
        {
            tracing::warn!("Could not refresh local MCP access");
        }
    }
}
