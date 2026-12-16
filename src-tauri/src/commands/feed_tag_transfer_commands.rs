use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::commands::dto::{AppError, AppErrorKind};
use crate::commands::{try_lock_db, AppState};
use crate::domain::error::DomainError;
pub use crate::domain::feed_tag::transfer::plan::{ExportSummary, Preview};
use crate::domain::feed_tag::transfer::TagFile;
use crate::infra::db::sqlite_feed_tag::transfer::{import, snapshot, INVALID_TARGET};

fn target_error(error: DomainError) -> AppError {
    match error {
        DomainError::Validation(message) if message == INVALID_TARGET => {
            AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::InvalidFeedTagTransferTarget,
            }
        }
        other => other.into(),
    }
}

fn export_error() -> AppError {
    AppError::UserVisible {
        message: "Failed to export subscription tags".into(),
    }
}

fn save_json(path: &Path, json: &str) -> Result<(), AppError> {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
    {
        return Err(AppError::UserVisibleWithKind {
            message: "Choose a file name ending in .json".into(),
            kind: AppErrorKind::InvalidFeedTagFileExtension,
        });
    }
    let temp = path.with_file_name(format!(".urr-{}.tmp", uuid::Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| export_error())?;
    let written = file
        .write_all(json.as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    written.and_then(|_| fs::rename(&temp, path)).map_err(|_| {
        let _ = fs::remove_file(&temp);
        export_error()
    })
}

#[tauri::command]
pub async fn export_feed_tags(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<Option<ExportSummary>, AppError> {
    let database = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let data = {
            let db = try_lock_db(&database)?;
            snapshot(db.reader(), &account_id).map_err(target_error)?
        };
        let (json, summary) = data.export()?;
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .set_file_name("feed-tags.json")
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|_| export_error())?;
        save_json(&path, &json)?;
        Ok(Some(summary))
    })
    .await
    .map_err(|_| export_error())?
}

#[tauri::command]
pub fn preview_feed_tag_import(
    state: State<'_, AppState>,
    account_id: String,
    tag_json: String,
) -> Result<Preview, AppError> {
    let file = TagFile::parse(&tag_json)?;
    let data = {
        let db = try_lock_db(&state.db)?;
        snapshot(db.reader(), &account_id).map_err(target_error)?
    };
    let (preview, _) = data.plan(&account_id, &file)?;
    Ok(preview)
}

#[tauri::command]
pub fn import_feed_tags(
    state: State<'_, AppState>,
    account_id: String,
    tag_json: String,
    revision: String,
) -> Result<bool, AppError> {
    let file = TagFile::parse(&tag_json)?;
    let db = try_lock_db(&state.db)?;
    import(db.writer(), &account_id, &file, &revision).map_err(target_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_invalid_account_groups_prompt_for_account_settings() {
        let invalid_account = |error| {
            matches!(
                target_error(error),
                AppError::UserVisibleWithKind {
                    kind: AppErrorKind::InvalidFeedTagTransferTarget,
                    ..
                }
            )
        };
        use crate::infra::db::connection::DbManager;
        use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
        use crate::infra::db::test_fixtures::AccountFixture;

        let db = DbManager::new_in_memory().unwrap();
        let conn = db.writer();
        AccountFixture::local("a").insert(conn);
        let repo = SqliteFeedTagRepository::new(conn, "a").unwrap();
        repo.create("Comic").unwrap();
        assert!(invalid_account(snapshot(conn, "missing").err().unwrap()));
        assert!(!invalid_account(repo.create("Comic").unwrap_err()));
    }

    #[test]
    fn only_replaces_the_selected_json_and_leaves_no_staging_file() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("feed-tags.JSON");
        let other = dir.path().join("untouched.db");
        fs::write(&target, "original").unwrap();
        fs::write(&other, "other").unwrap();
        for invalid in [&other, &dir.path().join("no-extension")] {
            assert!(matches!(
                save_json(invalid, "secret"),
                Err(AppError::UserVisibleWithKind {
                    kind: AppErrorKind::InvalidFeedTagFileExtension,
                    ..
                })
            ));
        }
        save_json(&target, "{}").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "{}");
        assert_eq!(fs::read_to_string(other).unwrap(), "other");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }
}
