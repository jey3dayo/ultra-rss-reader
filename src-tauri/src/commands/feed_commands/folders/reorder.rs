use tauri::State;

use crate::commands::dto::{AppError, FolderDto};
use crate::commands::AppState;
use crate::domain::account::FolderOrderMode;
use crate::domain::error::DomainError;
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_folder::SqliteFolderRepository;
use crate::repository::account::AccountRepository;
use crate::repository::folder::FolderRepository;

use super::super::lock_db;

fn apply_folder_sort_order_ids(
    tx: &rusqlite::Transaction<'_>,
    account_id: &AccountId,
    ordered_folder_ids: &[String],
) -> Result<(), AppError> {
    let folder_repo = SqliteFolderRepository::new(tx);
    let existing_ids: std::collections::HashSet<String> = folder_repo
        .find_ids_by_account(account_id)?
        .into_iter()
        .collect();

    let mut seen_ids = std::collections::HashSet::with_capacity(ordered_folder_ids.len());
    let is_exact_folder_set = existing_ids.len() == ordered_folder_ids.len()
        && ordered_folder_ids.iter().all(|folder_id| {
            existing_ids.contains(folder_id) && seen_ids.insert(folder_id.as_str())
        });
    if !is_exact_folder_set {
        return Err(AppError::UserVisible {
            message: "Folder list is out of date. Try again.".into(),
        });
    }

    folder_repo.set_sort_orders(account_id, ordered_folder_ids)?;
    Ok(())
}

pub(crate) fn reorder_folders_in_db(
    db: &DbManager,
    account_id: String,
    ordered_folder_ids: Vec<String>,
) -> Result<Vec<FolderDto>, AppError> {
    let account_id = AccountId(account_id);
    let tx = db
        .writer()
        .unchecked_transaction()
        .map_err(|error| DomainError::Persistence(error.to_string()))?;
    let account_repo = SqliteAccountRepository::new(&tx);
    if account_repo.find_by_id(&account_id)?.is_none() {
        return Err(AppError::UserVisible {
            message: "Account not found".into(),
        });
    }

    apply_folder_sort_order_ids(&tx, &account_id, &ordered_folder_ids)?;
    account_repo.set_folder_order_mode(&account_id, FolderOrderMode::Manual)?;

    tx.commit()
        .map_err(|error| DomainError::Persistence(error.to_string()))?;

    let folder_repo = SqliteFolderRepository::new(db.reader());
    let folders = folder_repo.find_by_account(&account_id)?;
    Ok(folders.into_iter().map(FolderDto::from).collect())
}

pub(crate) fn reset_folder_order_in_db(
    db: &DbManager,
    account_id: String,
    ordered_folder_ids: Vec<String>,
) -> Result<Vec<FolderDto>, AppError> {
    let account_id = AccountId(account_id);
    let tx = db
        .writer()
        .unchecked_transaction()
        .map_err(|error| DomainError::Persistence(error.to_string()))?;
    let account_repo = SqliteAccountRepository::new(&tx);
    if account_repo.find_by_id(&account_id)?.is_none() {
        return Err(AppError::UserVisible {
            message: "Account not found".into(),
        });
    }

    apply_folder_sort_order_ids(&tx, &account_id, &ordered_folder_ids)?;
    account_repo.set_folder_order_mode(&account_id, FolderOrderMode::Name)?;

    tx.commit()
        .map_err(|error| DomainError::Persistence(error.to_string()))?;

    let folder_repo = SqliteFolderRepository::new(db.reader());
    let folders = folder_repo.find_by_account(&account_id)?;
    Ok(folders.into_iter().map(FolderDto::from).collect())
}

#[tauri::command]
pub fn reorder_folders(
    state: State<'_, AppState>,
    account_id: String,
    ordered_folder_ids: Vec<String>,
) -> Result<Vec<FolderDto>, AppError> {
    let db = lock_db(&state.db)?;
    reorder_folders_in_db(&db, account_id, ordered_folder_ids)
}

#[tauri::command]
pub fn reset_folder_order(
    state: State<'_, AppState>,
    account_id: String,
    ordered_folder_ids: Vec<String>,
) -> Result<Vec<FolderDto>, AppError> {
    let db = lock_db(&state.db)?;
    reset_folder_order_in_db(&db, account_id, ordered_folder_ids)
}
