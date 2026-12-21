use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use crate::commands::dto::AppError;
use crate::commands::AppState;
use crate::domain::account::Account;
use crate::domain::local_account_sync::LocalSyncAccountId;
use crate::domain::provider::ProviderKind;
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
use crate::infra::local_account_sync_files::load_local_sync_operation_dir;
use crate::repository::account::AccountRepository;
use crate::repository::local_account_sync_settings::{
    LocalAccountSyncSettings, LocalAccountSyncSettingsRepository,
};
use crate::service::local_account_sync::{
    export_local_account_sync_folder, import_local_account_sync_folder,
    pending_local_account_sync_operation_count,
};
use crate::service::sync_folder::sync_folder_display_name;

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct LocalAccountSyncSettingsDto {
    pub account_id: String,
    pub sync_folder_name: String,
    pub sync_folder_path: String,
    pub sync_account_id: String,
    pub device_id: String,
    pub enabled: bool,
    pub last_sync_at: Option<String>,
    pub outbox_count: Option<usize>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct LocalAccountSyncImportReportDto {
    pub loaded_operations: usize,
    pub foreign_operations_skipped: usize,
    pub applied_operations: usize,
    pub rejected_operations: usize,
    pub rejected_files: usize,
    pub conflicted_candidates: usize,
    pub applied: bool,
    pub folders_upserted: usize,
    pub feeds_upserted: usize,
    pub article_states_applied: usize,
    pub tags_upserted: usize,
    pub tags_removed: usize,
    pub article_tags_added: usize,
    pub article_tags_removed: usize,
    pub mute_keywords_upserted: usize,
    pub mute_keywords_removed: usize,
    pub unmatched_article_keys: usize,
    pub skipped_removed_tags: usize,
    pub conflict_count: usize,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct LocalAccountSyncExportReportDto {
    pub operations_written: usize,
}

pub(crate) fn ensure_local_account(account: &Account) -> Result<(), AppError> {
    if matches!(account.kind, ProviderKind::Local) {
        Ok(())
    } else {
        Err(AppError::UserVisible {
            message: "Local account sync folders are only available for Local accounts".to_string(),
        })
    }
}

fn normalize_sync_folder_path(path: String) -> Result<String, AppError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::UserVisible {
            message: "Local sync folder path cannot be empty".to_string(),
        });
    }
    Ok(trimmed.to_string())
}

/// Merges an incoming `set_local_account_sync_settings` request with the
/// existing persisted settings (if any).
///
/// When the sync folder path changes, `last_export_digest` is reset to
/// `None` instead of carried forward: the previous digest describes state
/// exported to the *old* folder, so keeping it would make
/// `export_local_account_sync_folder_if_changed` believe the new (likely
/// empty) folder already has the latest state and skip exporting into it.
fn merge_local_account_sync_settings_update(
    account_id: AccountId,
    sync_folder_path: String,
    enabled: bool,
    existing: Option<&LocalAccountSyncSettings>,
) -> LocalAccountSyncSettings {
    let folder_path_changed =
        existing.is_some_and(|settings| settings.sync_folder_path != sync_folder_path);
    LocalAccountSyncSettings {
        account_id,
        sync_folder_path,
        sync_account_id: existing
            .map(|settings| settings.sync_account_id.clone())
            .unwrap_or_default(),
        device_id: existing
            .map(|settings| settings.device_id.clone())
            .unwrap_or_default(),
        enabled,
        last_export_digest: if folder_path_changed {
            None
        } else {
            existing.and_then(|settings| settings.last_export_digest.clone())
        },
    }
}

/// Reuses the folder's identity for a first-time connection only when every
/// readable operation agrees on one sync account. Multiple identities are
/// intentionally kept isolated because they can represent a shared folder.
fn adopt_sync_account_id_from_folder(
    sync_folder_path: &Path,
    generated_sync_account_id: LocalSyncAccountId,
) -> Result<LocalSyncAccountId, AppError> {
    let load_report = load_local_sync_operation_dir(sync_folder_path)?;
    let distinct_sync_account_ids = load_report
        .operations
        .into_iter()
        .map(|operation| operation.sync_account_id)
        .collect::<BTreeSet<_>>();

    match distinct_sync_account_ids.len() {
        1 => {
            let adopted_sync_account_id = distinct_sync_account_ids
                .into_iter()
                .next()
                .expect("one distinct sync account ID should be present");
            tracing::info!(
                sync_account_id_length = adopted_sync_account_id.0.len(),
                "Adopted the existing local sync account ID from the sync folder"
            );
            Ok(adopted_sync_account_id)
        }
        0 => Ok(generated_sync_account_id),
        distinct_count => {
            tracing::warn!(
                distinct_sync_account_ids = distinct_count,
                "Found multiple local sync account IDs; keeping the newly generated ID"
            );
            Ok(generated_sync_account_id)
        }
    }
}

fn prepare_local_account_sync_settings_update(
    account_id: AccountId,
    sync_folder_path: String,
    enabled: bool,
    existing: Option<&LocalAccountSyncSettings>,
) -> Result<LocalAccountSyncSettings, AppError> {
    let mut settings =
        merge_local_account_sync_settings_update(account_id, sync_folder_path, enabled, existing);
    if existing.is_none() {
        settings.sync_account_id = adopt_sync_account_id_from_folder(
            Path::new(&settings.sync_folder_path),
            settings.sync_account_id,
        )?;
    }
    Ok(settings)
}

fn local_sync_status_fields(
    db: &DbManager,
    settings_repo: &SqliteLocalAccountSyncSettingsRepository<'_>,
    account_id: &AccountId,
    settings: &LocalAccountSyncSettings,
) -> (Option<String>, Option<usize>) {
    let last_sync_at = match settings_repo.load_last_sync_at(account_id) {
        Ok(value) => value,
        Err(error) => {
            tracing::warn!("Failed to read local sync last sync time: {error}");
            None
        }
    };
    let outbox_count = match pending_local_account_sync_operation_count(db, account_id, settings) {
        Ok(count) => Some(count),
        Err(error) => {
            tracing::warn!("Failed to count pending local sync operations: {error}");
            None
        }
    };
    (last_sync_at, outbox_count)
}

fn settings_to_dto(
    settings: LocalAccountSyncSettings,
    last_sync_at: Option<String>,
    outbox_count: Option<usize>,
) -> LocalAccountSyncSettingsDto {
    let sync_folder_name = sync_folder_display_name(&settings.sync_folder_path).unwrap_or_default();
    LocalAccountSyncSettingsDto {
        account_id: settings.account_id.0,
        sync_folder_name,
        sync_folder_path: settings.sync_folder_path,
        sync_account_id: settings.sync_account_id.0,
        device_id: settings.device_id.0,
        enabled: settings.enabled,
        last_sync_at,
        outbox_count,
    }
}

#[tauri::command]
pub fn get_local_account_sync_settings(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<Option<LocalAccountSyncSettingsDto>, AppError> {
    let account_id = AccountId(account_id);
    let db = crate::commands::lock_db(&state.db)?;
    let account_repo = SqliteAccountRepository::new(db.reader());
    let account = account_repo
        .find_by_id(&account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Account not found".to_string(),
        })?;
    ensure_local_account(&account)?;

    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(db.reader());
    let Some(settings) = settings_repo.find_by_account_id(&account_id)? else {
        return Ok(None);
    };
    let (last_sync_at, outbox_count) =
        local_sync_status_fields(&db, &settings_repo, &account_id, &settings);
    Ok(Some(settings_to_dto(settings, last_sync_at, outbox_count)))
}

#[tauri::command]
pub fn set_local_account_sync_settings(
    state: State<'_, AppState>,
    account_id: String,
    sync_folder_path: String,
    enabled: bool,
) -> Result<LocalAccountSyncSettingsDto, AppError> {
    let account_id = AccountId(account_id);
    let sync_folder_path = normalize_sync_folder_path(sync_folder_path)?;
    let db = crate::commands::lock_db(&state.db)?;
    let account_repo = SqliteAccountRepository::new(db.reader());
    let account = account_repo
        .find_by_id(&account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Account not found".to_string(),
        })?;
    ensure_local_account(&account)?;

    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());
    let existing = settings_repo.find_by_account_id(&account_id)?;
    let settings = prepare_local_account_sync_settings_update(
        account_id,
        sync_folder_path,
        enabled,
        existing.as_ref(),
    )?;
    settings_repo.save(&settings)?;
    let (last_sync_at, outbox_count) =
        local_sync_status_fields(&db, &settings_repo, &settings.account_id, &settings);
    Ok(settings_to_dto(settings, last_sync_at, outbox_count))
}

#[tauri::command]
pub fn import_local_account_sync_operations(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<LocalAccountSyncImportReportDto, AppError> {
    let account_id = AccountId(account_id);
    let db = crate::commands::lock_db(&state.db)?;
    let account_repo = SqliteAccountRepository::new(db.reader());
    let account = account_repo
        .find_by_id(&account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Account not found".to_string(),
        })?;
    ensure_local_account(&account)?;

    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(db.reader());
    let settings = settings_repo
        .find_by_account_id(&account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Local sync folder is not configured".to_string(),
        })?;
    if !settings.enabled {
        return Err(AppError::UserVisible {
            message: "Local sync folder is disabled".to_string(),
        });
    }

    let report = import_local_account_sync_folder(
        &db,
        &account_id,
        &settings.sync_account_id,
        &PathBuf::from(&settings.sync_folder_path),
    )?;
    Ok(LocalAccountSyncImportReportDto {
        loaded_operations: report.loaded_operations,
        foreign_operations_skipped: report.foreign_operations_skipped,
        applied_operations: report.applied_operations,
        rejected_operations: report.rejected_operations,
        rejected_files: report.rejected_files,
        conflicted_candidates: report.conflicted_candidates,
        applied: report.applied,
        folders_upserted: report.apply_report.folders_upserted,
        feeds_upserted: report.apply_report.feeds_upserted,
        article_states_applied: report.apply_report.article_states_applied,
        tags_upserted: report.apply_report.tags_upserted,
        tags_removed: report.apply_report.tags_removed,
        article_tags_added: report.apply_report.article_tags_added,
        article_tags_removed: report.apply_report.article_tags_removed,
        mute_keywords_upserted: report.apply_report.mute_keywords_upserted,
        mute_keywords_removed: report.apply_report.mute_keywords_removed,
        unmatched_article_keys: report.apply_report.unmatched_article_keys,
        skipped_removed_tags: report.apply_report.skipped_removed_tags,
        conflict_count: report.apply_report.conflict_count,
    })
}

#[tauri::command]
pub fn export_local_account_sync_operations(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<LocalAccountSyncExportReportDto, AppError> {
    let account_id = AccountId(account_id);
    let db = crate::commands::lock_db(&state.db)?;
    let account_repo = SqliteAccountRepository::new(db.reader());
    let account = account_repo
        .find_by_id(&account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Account not found".to_string(),
        })?;
    ensure_local_account(&account)?;

    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(db.reader());
    let settings = settings_repo
        .find_by_account_id(&account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Local sync folder is not configured".to_string(),
        })?;
    if !settings.enabled {
        return Err(AppError::UserVisible {
            message: "Local sync folder is disabled".to_string(),
        });
    }

    let report = export_local_account_sync_folder(&db, &account_id, &settings)?;
    Ok(LocalAccountSyncExportReportDto {
        operations_written: report.operations_written,
    })
}

#[cfg(test)]
mod tests;
