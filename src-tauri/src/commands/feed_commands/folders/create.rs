use rusqlite::params;
use tauri::State;

use crate::commands::dto::{AppError, FolderDto};
use crate::commands::AppState;
use crate::domain::error::DomainError;
use crate::domain::types::{AccountId, FolderId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_folder::SqliteFolderRepository;
use crate::repository::account::AccountRepository;
use crate::repository::folder::FolderRepository;

use super::super::{
    lock_db, FOLDER_LOCAL_NAME_UNIQUE_INDEX, FOLDER_NAME_UNIQUE_INDEX,
    FOLDER_SORT_ORDER_UNIQUE_INDEX,
};
use super::validate_folder_name;

fn classify_create_folder_persistence_error(error: DomainError, name: &str) -> AppError {
    match &error {
        DomainError::Persistence(message)
            if message.contains(FOLDER_NAME_UNIQUE_INDEX)
                || message.contains(FOLDER_LOCAL_NAME_UNIQUE_INDEX) =>
        {
            AppError::UserVisible {
                message: format!("Folder name \"{name}\" is already in use"),
            }
        }
        DomainError::Persistence(message)
            if message.contains(FOLDER_SORT_ORDER_UNIQUE_INDEX)
                || message.contains("folders.account_id, folders.sort_order") =>
        {
            AppError::UserVisible {
                message: "Folder order changed while creating the folder. Try again.".into(),
            }
        }
        _ => AppError::from(error),
    }
}

#[tauri::command]
pub fn create_folder(
    state: State<'_, AppState>,
    account_id: String,
    name: String,
) -> Result<FolderDto, AppError> {
    let db = lock_db(&state.db)?;
    create_folder_in_db(&db, account_id, name)
}

pub(crate) fn create_folder_in_db(
    db: &DbManager,
    account_id: String,
    name: String,
) -> Result<FolderDto, AppError> {
    use crate::domain::folder::Folder;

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

    let folder_repo = SqliteFolderRepository::new(&tx);
    let existing = folder_repo.find_by_account(&account_id)?;
    for (sort_order, folder) in existing.iter().enumerate() {
        let sort_order = i32::try_from(sort_order).map_err(|error| {
            DomainError::Persistence(format!("Folder sort order overflow: {error}"))
        })?;
        if folder.sort_order != sort_order {
            tx.execute(
                "UPDATE folders SET sort_order = ?1 WHERE id = ?2",
                params![sort_order, &folder.id.0],
            )
            .map_err(|error| DomainError::Persistence(error.to_string()))?;
        }
    }
    let name = validate_folder_name(
        &name,
        &existing
            .iter()
            .filter(|folder| folder.remote_id.is_none())
            .map(|folder| folder.name.clone())
            .collect::<Vec<_>>(),
    )?;
    let sort_order = i32::try_from(existing.len()).map_err(|error| {
        DomainError::Persistence(format!("Folder sort order overflow: {error}"))
    })?;

    // NOTE: Local-only folder; remote sync will be handled in a future iteration
    let folder = Folder {
        id: FolderId::new(),
        account_id,
        remote_id: None,
        name,
        sort_order,
    };
    folder_repo
        .save(&folder)
        .map_err(|error| classify_create_folder_persistence_error(error, &folder.name))?;
    tx.commit()
        .map_err(|error| DomainError::Persistence(error.to_string()))?;
    Ok(FolderDto::from(folder))
}
