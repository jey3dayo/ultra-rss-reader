use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::State;
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

use crate::commands::dto::AppError;
use crate::commands::AppState;
use crate::infra::db::connection::DbManager;
use crate::service::opml::export::{
    generate_export_opml_in_db, validate_opml_export_path, write_opml_export_atomic,
};

const EXPORT_REVEAL_TTL: Duration = Duration::from_secs(120);

#[derive(Serialize)]
pub struct OpmlExportReceipt {
    file_name: String,
    export_id: String,
}

struct SavedOpmlExport {
    path: PathBuf,
    id: Uuid,
    expires_at: Instant,
}

#[derive(Default)]
pub(crate) struct OpmlExportReveal(Mutex<Option<SavedOpmlExport>>);

impl OpmlExportReveal {
    fn remember(&self, path: PathBuf) -> OpmlExportReceipt {
        let file_name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let id = Uuid::new_v4();
        let mut saved = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        *saved = Some(SavedOpmlExport {
            path,
            id,
            expires_at: Instant::now() + EXPORT_REVEAL_TTL,
        });
        OpmlExportReceipt {
            file_name,
            export_id: id.to_string(),
        }
    }

    fn path_for(&self, export_id: &str) -> Option<PathBuf> {
        let id = Uuid::parse_str(export_id).ok()?;
        let saved = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let export = saved.as_ref()?;
        (export.id == id && Instant::now() < export.expires_at).then(|| export.path.clone())
    }
}

fn reveal_error() -> AppError {
    AppError::UserVisible {
        message: "Could not open the OPML save location.".to_owned(),
    }
}

#[tauri::command]
pub fn export_opml_to_file(
    state: State<'_, AppState>,
    account_id: String,
    path: String,
) -> Result<OpmlExportReceipt, AppError> {
    let path = validate_opml_export_path(path)?;
    let db = crate::commands::lock_db(&state.db)?;
    export_opml_to_file_in_db(&db, account_id, &path)?;
    Ok(state.opml_export_reveal.remember(path))
}

#[tauri::command]
pub fn reveal_exported_opml(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    window: tauri::Webview,
    export_id: String,
) -> Result<(), AppError> {
    if window.label() != "main" {
        return Err(reveal_error());
    }
    let path = state
        .opml_export_reveal
        .path_for(&export_id)
        .ok_or_else(reveal_error)?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|_| reveal_error())
}

pub(crate) fn export_opml_to_file_in_db(
    db: &DbManager,
    account_id: String,
    path: &Path,
) -> Result<(), AppError> {
    let opml = generate_export_opml_in_db(db, account_id)?;
    write_opml_export_atomic(path, &opml)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_latest_unexpired_export_receipt_resolves_to_its_saved_path() {
        let reveal = OpmlExportReveal::default();
        let first_path = Path::new("first").join("feeds.opml");
        let second_path = Path::new("second").join("feeds.txt.opml");
        let first = reveal.remember(first_path.clone());
        assert_eq!(reveal.path_for(&first.export_id), Some(first_path));

        let second = reveal.remember(second_path.clone());
        assert_eq!(second.file_name, "feeds.txt.opml");
        assert!(reveal.path_for(&first.export_id).is_none());
        assert!(reveal.path_for("second/feeds.txt.opml").is_none());
        assert_eq!(reveal.path_for(&second.export_id), Some(second_path));

        if let Some(saved) = reveal.0.lock().unwrap().as_mut() {
            saved.expires_at = Instant::now();
        }
        assert!(reveal.path_for(&second.export_id).is_none());
    }

    #[test]
    fn successful_export_has_a_display_name_for_an_unnamed_request() {
        let root = tempfile::tempdir().unwrap();
        let nested = root.path().join("nested");
        std::fs::create_dir(&nested).unwrap();
        let requested = nested.join("..");
        assert!(requested.file_name().is_none());

        let path = validate_opml_export_path(requested.to_str().unwrap().to_owned()).unwrap();
        write_opml_export_atomic(&path, "<opml />").unwrap();

        let receipt = OpmlExportReveal::default().remember(path);
        assert_eq!(receipt.file_name, "feeds.opml");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn reveals_the_original_non_utf8_linux_file_name() {
        use std::os::unix::ffi::OsStringExt;

        let root = tempfile::tempdir().unwrap();
        let path = root
            .path()
            .join(std::ffi::OsString::from_vec(b"feeds-\xff.opml".to_vec()));
        write_opml_export_atomic(&path, "<opml />").unwrap();

        let reveal = OpmlExportReveal::default();
        let receipt = reveal.remember(path.clone());
        assert_eq!(receipt.file_name, "feeds-�.opml");
        let revealed = reveal.path_for(&receipt.export_id).unwrap();
        assert_eq!(revealed, path);
        assert_eq!(std::fs::read_to_string(revealed).unwrap(), "<opml />");
    }

    #[test]
    fn reveals_the_saved_path_after_lock_poisoning() {
        let reveal = OpmlExportReveal::default();
        let path = PathBuf::from("feeds.opml");
        let receipt = reveal.remember(path.clone());
        let result = std::panic::catch_unwind(|| {
            let _saved = reveal.0.lock().unwrap();
            panic!("synthetic poisoned receipt");
        });

        assert!(result.is_err());
        assert_eq!(reveal.path_for(&receipt.export_id), Some(path));
    }
}
