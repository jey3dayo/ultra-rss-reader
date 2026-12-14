use std::path::{Path, PathBuf};

use tauri::State;

use crate::commands::dto::AppError;
use crate::commands::AppState;
use crate::infra::db::connection::DbManager;
use crate::service::opml::export::generate_export_opml_in_db;

const OPML_EXPORT_PATH_EMPTY_MESSAGE: &str = "OPML export path cannot be empty";
const OPML_EXPORT_WRITE_ERROR_PREFIX: &str = "Failed to write OPML export";
const OPML_EXPORT_EXTENSION_CONFLICT_PREFIX: &str =
    "A file already exists at the auto-generated .opml path";
const OPML_EXPORT_FILE_EXTENSION: &str = "opml";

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

pub(crate) fn validate_opml_export_path(path: String) -> Result<PathBuf, AppError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::UserVisible {
            message: OPML_EXPORT_PATH_EMPTY_MESSAGE.to_string(),
        });
    }
    let requested = PathBuf::from(trimmed);
    let resolved = ensure_opml_extension(requested.clone());

    // The OS save dialog only confirms overwrite for the exact name the user
    // typed. When we auto-append ".opml" the resolved path is a different
    // file the dialog never asked about, so silently replacing it here would
    // bypass that confirmation. Only the auto-append case needs this check:
    // an explicit ".opml" path already went through the dialog's own prompt.
    if resolved != requested && resolved.exists() {
        return Err(AppError::UserVisible {
            message: format!(
                "{OPML_EXPORT_EXTENSION_CONFLICT_PREFIX}: {}",
                crate::infra::db::backup::redacted_path_label(&resolved)
            ),
        });
    }

    Ok(resolved)
}

/// Contract: auto_appends_extension. Append ".opml" when the selected path
/// does not already have the extension; never replace a user-provided
/// extension because the OS dialog confirmed overwrite for that exact name.
pub(crate) fn ensure_opml_extension(path: PathBuf) -> PathBuf {
    let has_opml_extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(OPML_EXPORT_FILE_EXTENSION));
    if has_opml_extension {
        return path;
    }

    let Some(file_name) = path.file_name() else {
        return path.with_file_name("feeds.opml");
    };
    let mut file_name = file_name.to_os_string();
    file_name.push(".opml");
    path.with_file_name(file_name)
}

pub(crate) fn opml_export_temp_path(path: &Path) -> PathBuf {
    let mut file_name = path
        .file_name()
        .map(std::ffi::OsStr::to_os_string)
        .unwrap_or_else(|| std::ffi::OsString::from("feeds.opml"));
    file_name.push(".tmp");
    path.with_file_name(file_name)
}

/// Contract: TempFileThenRename with temp cleanup on failure
/// (same shape as infra/db/backup/mod.rs::copy_backup_file_atomic).
pub(crate) fn write_opml_export_atomic(path: &Path, contents: &str) -> Result<(), AppError> {
    let temp_path = opml_export_temp_path(path);
    if temp_path.exists() {
        std::fs::remove_file(&temp_path)
            .map_err(|error| opml_export_write_error(&temp_path, &error))?;
    }
    std::fs::write(&temp_path, contents).map_err(|error| {
        let _ = std::fs::remove_file(&temp_path);
        opml_export_write_error(path, &error)
    })?;
    std::fs::rename(&temp_path, path).map_err(|error| {
        let _ = std::fs::remove_file(&temp_path);
        opml_export_write_error(path, &error)
    })?;
    Ok(())
}

pub(crate) fn opml_export_write_error(path: &Path, error: &std::io::Error) -> AppError {
    tracing::error!(
        error = %error,
        path = %crate::infra::db::backup::redacted_path_label(path),
        "failed to write OPML export"
    );
    AppError::UserVisible {
        message: format!(
            "{OPML_EXPORT_WRITE_ERROR_PREFIX}: {error} ({})",
            crate::infra::db::backup::redacted_path_label(path)
        ),
    }
}
