use std::path::Path;

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::commands::dto::AppError;
use crate::commands::{lock_db, AppState};
use crate::domain::provider::ProviderKind;
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed_tag::daily;
use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
use crate::repository::account::AccountRepository;
use crate::repository::local_account_sync_settings::LocalAccountSyncSettingsRepository;

fn resolve_sync_folder_path(
    db: &DbManager,
    account_id: &AccountId,
) -> Result<Option<String>, AppError> {
    let account = SqliteAccountRepository::new(db.reader())
        .find_by_id(account_id)?
        .ok_or_else(|| AppError::UserVisible {
            message: "Account not found".to_string(),
        })?;
    let folder = match account.kind {
        ProviderKind::Local => SqliteLocalAccountSyncSettingsRepository::new(db.reader())
            .find_by_account_id(account_id)?
            .map(|settings| settings.sync_folder_path),
        ProviderKind::FreshRss => daily::saved_folder(db.reader(), &account_id.0)?,
        ProviderKind::Quarantined => None,
    };
    Ok(folder
        .map(|path| path.trim().to_string())
        .filter(|path| !path.is_empty()))
}

fn configured_folder_error() -> AppError {
    AppError::UserVisible {
        message: "Sync folder is not configured".to_string(),
    }
}

fn unavailable_folder_error() -> AppError {
    AppError::UserVisible {
        message: "Sync folder is unavailable".to_string(),
    }
}

fn open_folder_error() -> AppError {
    AppError::UserVisible {
        message: "Could not open the sync folder".to_string(),
    }
}

#[tauri::command]
pub fn open_sync_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<(), AppError> {
    let account_id = AccountId(account_id);
    let folder_path = {
        let db = lock_db(&state.db)?;
        resolve_sync_folder_path(&db, &account_id)?
    }
    .ok_or_else(configured_folder_error)?;
    if !Path::new(&folder_path).is_dir() {
        return Err(unavailable_folder_error());
    }
    app.opener()
        .open_path(folder_path, None::<String>)
        .map_err(|_| open_folder_error())
}

#[cfg(test)]
mod tests {
    use super::resolve_sync_folder_path;
    use crate::domain::local_account_sync::{LocalSyncAccountId, LocalSyncDeviceId};
    use crate::domain::types::AccountId;
    use crate::infra::db::connection::DbManager;
    use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
    use crate::infra::db::test_fixtures::AccountFixture;
    use crate::repository::local_account_sync_settings::{
        LocalAccountSyncSettings, LocalAccountSyncSettingsRepository,
    };

    #[test]
    fn resolves_the_saved_folder_for_each_account_kind() {
        let db = DbManager::new_in_memory().unwrap();
        AccountFixture::local("local").insert(db.writer());
        AccountFixture::local("local-empty").insert(db.writer());
        AccountFixture {
            id: AccountId("remote".to_string()),
            kind: "FreshRss",
            name: "Remote",
        }
        .insert(db.writer());
        AccountFixture {
            id: AccountId("remote-empty".to_string()),
            kind: "FreshRss",
            name: "Remote empty",
        }
        .insert(db.writer());

        SqliteLocalAccountSyncSettingsRepository::new(db.writer())
            .save(&LocalAccountSyncSettings {
                account_id: AccountId("local".to_string()),
                sync_folder_path: " /tmp/local-sync ".to_string(),
                sync_account_id: LocalSyncAccountId("sync-account".to_string()),
                device_id: LocalSyncDeviceId("device".to_string()),
                enabled: false,
                last_export_digest: None,
            })
            .unwrap();
        db.writer()
            .execute(
                "INSERT INTO feed_tag_sync (account_id, group_digest, device_id, folder, enabled)
                 VALUES ('remote', 'digest', 'device', ' /tmp/feed-sync ', 0)",
                [],
            )
            .unwrap();

        assert_eq!(
            resolve_sync_folder_path(&db, &AccountId("local".to_string())).unwrap(),
            Some("/tmp/local-sync".to_string())
        );
        assert_eq!(
            resolve_sync_folder_path(&db, &AccountId("remote".to_string())).unwrap(),
            Some("/tmp/feed-sync".to_string())
        );
        assert_eq!(
            resolve_sync_folder_path(&db, &AccountId("local-empty".to_string())).unwrap(),
            None
        );
        assert_eq!(
            resolve_sync_folder_path(&db, &AccountId("remote-empty".to_string())).unwrap(),
            None
        );
    }

    #[test]
    fn rejects_unknown_accounts() {
        let db = DbManager::new_in_memory().unwrap();
        let error = resolve_sync_folder_path(&db, &AccountId("missing".to_string())).unwrap_err();
        assert!(matches!(
            error,
            crate::commands::dto::AppError::UserVisible { ref message }
                if message == "Account not found"
        ));
    }
}
