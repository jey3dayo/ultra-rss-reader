use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Updater, UpdaterExt};
#[cfg(any(target_os = "macos", test))]
use tokio::sync::Mutex;
use tracing::warn;

use super::dto::{AppError, ReleaseHistoryDto, ReleaseNotesDto};
use super::AppState;

mod db_policy;
mod policy;
mod release_notes;
mod state;

pub use policy::UpdateInfo;
pub(crate) use policy::{
    emit_update_event_log_only, is_updater_manual_check_configured,
    pending_update_metadata_matches, update_policy_error, updater_endpoint_error_message,
    updater_initialization_error_message, DownloadProgress, UpdateReady,
};
use policy::{make_pending_update_handle, make_update_info};
#[cfg(not(test))]
pub(crate) use state::is_update_download_in_flight;
pub(crate) use state::next_download_session_id;
pub use state::PendingUpdate;

#[cfg(any(target_os = "macos", test))]
use state::PendingUpdateSlot;
#[cfg(any(target_os = "macos", test))]
pub(crate) use state::{resolve_post_download_install, PostDownloadInstall};

pub(crate) use state::{DownloadGuard, PendingUpdateHandle, SyncInstallGuard};

fn build_updater(app: &AppHandle) -> Result<Updater, AppError> {
    app.updater_builder()
        .configure_client(|client| client.tls_backend_rustls())
        .build()
        .map_err(|error| AppError::Retryable {
            message: updater_initialization_error_message(error),
        })
}

// Module compiles on all platforms so its tests run in CI, but the
// restart_preserving_dock_icon function is macOS-only.
mod restart_macos;

#[tauri::command]
pub async fn restart_app(app: AppHandle) -> Result<(), AppError> {
    let state = app.state::<AppState>();
    let _guard = SyncInstallGuard::acquire(state.syncing.as_ref())?;

    // Install any update downloaded-but-not-yet-installed before restarting.
    // This deferred path covers non-macOS platforms and macOS updates that
    // could not be installed when the download finished.
    // After a macOS immediate install there is nothing pending here.
    let pending = app.state::<PendingUpdate>();
    let (take_generation, pending_update) = {
        let mut slot = pending.0.lock().await;
        if state::is_update_download_in_flight() {
            return Err(super::database_maintenance_busy_error());
        }
        slot.take()
    };
    if let Some(pending_update) = pending_update {
        if let Some(bytes) = pending_update.downloaded_bytes.as_ref() {
            if let Err(error) = install_verified_update(&state, &pending_update, bytes) {
                pending
                    .0
                    .lock()
                    .await
                    .restore_if_unchanged(take_generation, pending_update);
                return Err(error.into_app_error());
            }
        }
    }

    #[cfg(target_os = "macos")]
    restart_macos::restart_preserving_dock_icon(&app);

    #[cfg(not(target_os = "macos"))]
    app.restart()
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<Option<UpdateInfo>, AppError> {
    if !is_updater_manual_check_configured(app.config()) {
        return Ok(None);
    }

    let pending = app.state::<PendingUpdate>();
    let (generation, previous) = {
        let mut slot = pending.0.lock().await;
        if state::is_update_download_in_flight() {
            return Err(super::database_maintenance_busy_error());
        }
        if let Some(handle) = slot.current().filter(|h| h.downloaded_bytes.is_some()) {
            return Ok(Some(make_update_info(handle, false)));
        }
        slot.take()
    };

    let update = build_updater(&app)?
        .check()
        .await
        .map_err(|error| AppError::Retryable {
            message: updater_endpoint_error_message(error),
        })?;
    let Some(update) = update else {
        return Ok(None);
    };
    if let Some(message) = update_policy_error(&update) {
        warn!("{message}");
        return Ok(None);
    }

    let policy = db_policy::fetch_verified_policy(&update).await?;
    let current_schema = db_policy::current_schema(&app.state::<AppState>())?;
    let requires_confirmation = policy.requires_confirmation(current_schema)?;
    let mut handle = make_pending_update_handle(update, generation.to_string(), policy);
    if let Some(previous) = previous.filter(|previous| {
        previous.version == handle.version
            && previous.update.signature == handle.update.signature
            && previous.update.download_url == handle.update.download_url
            && previous.db_policy == handle.db_policy
            && previous.consent_schema == Some(current_schema)
    }) {
        handle.consent_schema = previous.consent_schema;
    }
    let info = make_update_info(&handle, requires_confirmation);
    if !pending
        .0
        .lock()
        .await
        .restore_if_unchanged(generation, handle)
    {
        return Err(db_policy::unavailable());
    }
    Ok(Some(info))
}

#[tauri::command]
pub async fn get_release_history(page: u32) -> Result<ReleaseHistoryDto, AppError> {
    release_notes::fetch_release_history(page).await
}

#[tauri::command]
pub async fn get_release_notes(version: String) -> Result<ReleaseNotesDto, AppError> {
    release_notes::fetch_release_notes(&version).await
}

/// Downloads the pending update in the background. `SyncInstallGuard` is
/// intentionally not held for the network transfer: it is only acquired for
/// the brief install step, so sync and other database-maintenance operations
/// are not blocked for the full download duration.
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    candidate_id: String,
    review: bool,
    language: String,
) -> Result<bool, AppError> {
    let session_id = next_download_session_id();
    let guard = DownloadGuard::acquire(session_id)?;
    let pending = app.state::<PendingUpdate>();
    let state = app.state::<AppState>();
    let (generation, mut handle, current_schema, requires_confirmation) = {
        let mut slot = pending.0.lock().await;
        let handle = slot
            .current()
            .filter(|handle| {
                handle.candidate_id == candidate_id && handle.downloaded_bytes.is_none()
            })
            .ok_or_else(db_policy::unavailable)?;
        validate_pending_handle(handle)?;
        let current_schema = db_policy::current_schema(&state)?;
        let requires_confirmation = handle.db_policy.requires_confirmation(current_schema)?;
        let (generation, handle) = slot.take();
        (
            generation,
            handle.ok_or_else(db_policy::unavailable)?,
            current_schema,
            requires_confirmation,
        )
    };

    if requires_confirmation && handle.consent_schema != Some(current_schema) {
        let confirmed = review
            && db_policy::confirm_database_update(
                &app,
                &language,
                &handle.version,
                current_schema,
                handle.db_policy.schema,
            )
            .await;
        if !confirmed {
            pending
                .0
                .lock()
                .await
                .restore_if_unchanged(generation, handle);
            return Ok(false);
        }
        handle.consent_schema = Some(current_schema);
    }

    let bytes = match fetch_update_bytes(&app, session_id, &handle).await {
        Ok(bytes) => bytes,
        Err(error) => {
            pending
                .0
                .lock()
                .await
                .restore_if_unchanged(generation, handle);
            return Err(error);
        }
    };
    if !guard.is_current() {
        return Err(db_policy::unavailable());
    }
    let bytes = handle.db_policy.verify_artifact(bytes)?;
    finish_update_download(&app, generation, handle, bytes).await?;
    emit_update_event_log_only(&app, "update-ready", UpdateReady { session_id });
    Ok(true)
}

async fn fetch_update_bytes(
    app: &AppHandle,
    session_id: u64,
    handle: &PendingUpdateHandle,
) -> Result<Vec<u8>, AppError> {
    let app_handle = app.clone();
    let mut total_downloaded: usize = 0;
    let mut last_percent: Option<u8> = None;
    let mut last_emitted: Option<Option<u8>> = None;

    handle
        .update
        .download(
            move |chunk_length, content_length| {
                total_downloaded += chunk_length;
                let percent =
                    next_download_progress_percent(total_downloaded, content_length, last_percent);
                last_percent = percent;
                if !should_emit_download_progress(last_emitted, percent) {
                    return;
                }
                last_emitted = Some(percent);
                emit_update_event_log_only(
                    &app_handle,
                    "update-download-progress",
                    DownloadProgress {
                        session_id,
                        percent,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|e| AppError::UserVisible {
            message: format!("Failed to download update: {e}"),
        })
}

async fn finish_update_download(
    app: &AppHandle,
    generation: u64,
    mut handle: PendingUpdateHandle,
    bytes: db_policy::VerifiedPackage,
) -> Result<(), AppError> {
    let pending = app.state::<PendingUpdate>();
    let mut slot = pending.0.lock().await;
    if slot.generation() != generation {
        return Err(db_policy::unavailable());
    }

    #[cfg(target_os = "macos")]
    {
        let state = app.state::<AppState>();
        if let PostDownloadInstall::Immediate(sync_guard) =
            resolve_post_download_install(SyncInstallGuard::acquire(state.syncing.as_ref()))
        {
            drop(slot);
            let result = install_verified_update(&state, &handle, &bytes);
            drop(sync_guard);
            handle.downloaded_bytes = Some(bytes);
            return finish_immediate_install(&pending.0, generation, handle, result).await;
        };
    }

    handle.downloaded_bytes = Some(bytes);
    slot.replace(Some(handle));
    Ok(())
}

#[cfg(any(target_os = "macos", test))]
async fn finish_immediate_install<T>(
    slot: &Mutex<PendingUpdateSlot<T>>,
    generation: u64,
    handle: T,
    result: Result<(), InstallFailure>,
) -> Result<(), AppError> {
    match result {
        Ok(()) => Ok(()),
        Err(InstallFailure::Rejected(error)) => Err(error),
        Err(InstallFailure::Retry(error)) => {
            warn!(
                ?error,
                "Deferring verified update installation until restart"
            );
            if slot.lock().await.restore_if_unchanged(generation, handle) {
                Ok(())
            } else {
                Err(db_policy::unavailable())
            }
        }
    }
}

enum InstallFailure {
    Rejected(AppError),
    Retry(AppError),
}

impl InstallFailure {
    fn into_app_error(self) -> AppError {
        match self {
            Self::Rejected(error) | Self::Retry(error) => error,
        }
    }
}

fn validate_pending_handle(handle: &PendingUpdateHandle) -> Result<(), AppError> {
    if !pending_update_metadata_matches(&handle.version, &handle.source, &handle.update) {
        return Err(db_policy::unavailable());
    }
    if let Some(message) = update_policy_error(&handle.update) {
        return Err(AppError::UserVisible { message });
    }
    Ok(())
}

fn install_verified_update(
    state: &AppState,
    handle: &PendingUpdateHandle,
    bytes: &db_policy::VerifiedPackage,
) -> Result<(), InstallFailure> {
    validate_pending_handle(handle).map_err(InstallFailure::Rejected)?;
    let current_schema = db_policy::current_schema(state).map_err(InstallFailure::Retry)?;
    handle
        .db_policy
        .authorize_install(current_schema, handle.consent_schema)
        .map_err(InstallFailure::Rejected)?;
    handle.update.install(bytes).map_err(|error| {
        InstallFailure::Retry(AppError::UserVisible {
            message: format!("Failed to install update: {error}"),
        })
    })
}

#[cfg(test)]
mod tests;

fn next_download_progress_percent(
    total_downloaded: usize,
    content_length: Option<u64>,
    last_percent: Option<u8>,
) -> Option<u8> {
    let percent = content_length.and_then(|total| {
        if total == 0 {
            return None;
        }
        Some(((total_downloaded as f64 / total as f64) * 100.0).min(100.0) as u8)
    });
    match (percent, last_percent) {
        (Some(percent), Some(last_percent)) => Some(percent.max(last_percent)),
        (Some(percent), None) => Some(percent),
        (None, last_percent) => last_percent,
    }
}

fn should_emit_download_progress(last_emitted: Option<Option<u8>>, percent: Option<u8>) -> bool {
    last_emitted != Some(percent)
}
