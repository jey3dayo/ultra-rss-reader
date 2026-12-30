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
#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct",
    test
))]
use std::path::{Component, Path, PathBuf};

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

/// Selects the MCP companion command for `current_exe`.
///
/// Packaged Windows installs run from a `WindowsApps` directory; those use
/// the stable App Execution Alias under `%LOCALAPPDATA%\Microsoft\WindowsApps`
/// so copied client settings survive Store updates that replace the versioned
/// package directory. Direct builds, non-Windows hosts, and a missing or
/// empty `LOCALAPPDATA` fall back to the `urr-mcp` exe adjacent to
/// `current_exe`.
#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct",
    test
))]
fn companion_candidate(current_exe: &Path, local_app_data: Option<&Path>) -> PathBuf {
    let exe_name = format!("urr-mcp{}", std::env::consts::EXE_SUFFIX);
    if is_packaged_path(current_exe) {
        if let Some(local_app_data) = local_app_data {
            if !local_app_data.as_os_str().is_empty() {
                return local_app_data
                    .join("Microsoft")
                    .join("WindowsApps")
                    .join(exe_name);
            }
        }
    }
    current_exe.with_file_name(exe_name)
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct",
    test
))]
fn is_packaged_path(current_exe: &Path) -> bool {
    current_exe.components().any(|component| {
        matches!(
            component,
            Component::Normal(segment) if segment.eq_ignore_ascii_case("WindowsApps")
        )
    })
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
fn local_app_data_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let value = std::env::var_os("LOCALAPPDATA")?;
        if value.is_empty() {
            return None;
        }
        Some(PathBuf::from(value))
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
fn companion_command() -> Option<String> {
    let current_exe = std::env::current_exe().ok()?;
    let candidate = companion_candidate(&current_exe, local_app_data_dir().as_deref());
    if !candidate.is_absolute() || !candidate.is_file() {
        return None;
    }
    candidate.into_os_string().into_string().ok()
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

#[cfg(test)]
mod tests {
    use super::{companion_candidate, is_packaged_path};
    use std::ffi::OsStr;
    use std::path::Path;

    fn exe_name() -> String {
        format!("urr-mcp{}", std::env::consts::EXE_SUFFIX)
    }

    fn assert_adjacent(candidate: &Path, current_exe: &Path) {
        let name = exe_name();
        assert_eq!(candidate.parent(), current_exe.parent());
        assert_eq!(candidate.file_name(), Some(OsStr::new(&name)));
    }

    #[test]
    fn packaged_windowsapps_path_uses_app_execution_alias() {
        let name = exe_name();
        let current_exe = Path::new(
            "C:/Program Files/WindowsApps/jey3dayo.UltraRSSReader_0.71.0.0_x64__DAA3319B/ultra-rss-reader.exe",
        );
        let local_app_data = Path::new("C:/Users/tester/AppData/Local");
        let candidate = companion_candidate(current_exe, Some(local_app_data));

        assert_eq!(candidate.file_name(), Some(OsStr::new(&name)));
        assert_eq!(
            candidate.parent().and_then(Path::file_name),
            Some(OsStr::new("WindowsApps"))
        );
        assert_eq!(
            candidate
                .parent()
                .and_then(Path::parent)
                .and_then(Path::file_name),
            Some(OsStr::new("Microsoft"))
        );
        assert_eq!(
            candidate
                .parent()
                .and_then(Path::parent)
                .and_then(Path::parent),
            Some(local_app_data)
        );
    }

    #[test]
    fn direct_build_path_uses_adjacent_companion() {
        let current_exe = Path::new("C:/Program Files/Ultra RSS Reader/ultra-rss-reader.exe");
        let candidate = companion_candidate(
            current_exe,
            Some(Path::new("C:/Users/tester/AppData/Local")),
        );
        assert_adjacent(&candidate, current_exe);
    }

    #[test]
    fn packaged_path_without_local_app_data_falls_back_to_adjacent() {
        let current_exe = Path::new(
            "C:/Program Files/WindowsApps/jey3dayo.UltraRSSReader_0.71.0.0_x64__DAA3319B/ultra-rss-reader.exe",
        );
        let candidate = companion_candidate(current_exe, None);
        assert_adjacent(&candidate, current_exe);
    }

    #[test]
    fn packaged_path_with_empty_local_app_data_falls_back_to_adjacent() {
        let current_exe = Path::new(
            "C:/Program Files/WindowsApps/jey3dayo.UltraRSSReader_0.71.0.0_x64__DAA3319B/ultra-rss-reader.exe",
        );
        let candidate = companion_candidate(current_exe, Some(Path::new("")));
        assert_adjacent(&candidate, current_exe);
    }

    #[test]
    fn windowsapps_component_detection_is_case_insensitive() {
        assert!(is_packaged_path(Path::new(
            "C:/Program Files/windowsapps/pkg/ultra-rss-reader.exe"
        )));
        assert!(!is_packaged_path(Path::new(
            "C:/Program Files/Ultra RSS Reader/ultra-rss-reader.exe"
        )));
        assert!(!is_packaged_path(Path::new(
            "C:/Program Files/WindowsAppsBackup/pkg/ultra-rss-reader.exe"
        )));
    }
}
