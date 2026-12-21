use rusqlite::{params, Connection, OptionalExtension};

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::local_account_sync::{LocalSyncAccountId, LocalSyncDeviceId};
use crate::domain::types::AccountId;
use crate::repository::local_account_sync_settings::{
    LocalAccountSyncSettings, LocalAccountSyncSettingsRepository,
};

pub struct SqliteLocalAccountSyncSettingsRepository<'a> {
    conn: &'a Connection,
}

impl<'a> SqliteLocalAccountSyncSettingsRepository<'a> {
    pub fn new(conn: &'a Connection) -> Self {
        Self { conn }
    }

    pub fn invalidate_export_snapshot(
        &self,
        account_id: &AccountId,
        settings: &LocalAccountSyncSettings,
    ) -> DomainResult<()> {
        self.conn.execute(
            "UPDATE local_account_sync_settings SET last_export_snapshot = NULL
             WHERE account_id = ?1 AND sync_folder_path = ?2
               AND sync_account_id = ?3 AND device_id = ?4",
            params![
                account_id.0,
                settings.sync_folder_path,
                settings.sync_account_id.0,
                settings.device_id.0,
            ],
        )?;
        Ok(())
    }
}

fn validate_settings(settings: &LocalAccountSyncSettings) -> DomainResult<()> {
    if settings.account_id.0.trim().is_empty() {
        return Err(DomainError::Validation(
            "Local sync account settings require an account ID".to_string(),
        ));
    }
    if settings.sync_folder_path.trim().is_empty() {
        return Err(DomainError::Validation(
            "Local sync folder path cannot be empty".to_string(),
        ));
    }
    if settings.sync_account_id.0.trim().is_empty() {
        return Err(DomainError::Validation(
            "Local sync account ID cannot be empty".to_string(),
        ));
    }
    if settings.device_id.0.trim().is_empty() {
        return Err(DomainError::Validation(
            "Local sync device ID cannot be empty".to_string(),
        ));
    }
    Ok(())
}

fn row_to_settings(row: &rusqlite::Row) -> rusqlite::Result<LocalAccountSyncSettings> {
    Ok(LocalAccountSyncSettings {
        account_id: AccountId(row.get(0)?),
        sync_folder_path: row.get(1)?,
        sync_account_id: LocalSyncAccountId(row.get(2)?),
        device_id: LocalSyncDeviceId(row.get(3)?),
        enabled: row.get(4)?,
        last_export_digest: row.get(5)?,
    })
}

impl LocalAccountSyncSettingsRepository for SqliteLocalAccountSyncSettingsRepository<'_> {
    fn find_by_account_id(
        &self,
        account_id: &AccountId,
    ) -> DomainResult<Option<LocalAccountSyncSettings>> {
        Ok(self
            .conn
            .query_row(
                "SELECT account_id, sync_folder_path, sync_account_id, device_id, enabled,
                        last_export_digest
                 FROM local_account_sync_settings
                 WHERE account_id = ?1",
                params![account_id.0],
                row_to_settings,
            )
            .optional()?)
    }

    fn save(&self, settings: &LocalAccountSyncSettings) -> DomainResult<()> {
        validate_settings(settings)?;
        self.conn.execute(
            "INSERT INTO local_account_sync_settings (
                account_id,
                sync_folder_path,
                sync_account_id,
                device_id,
                enabled,
                last_export_digest,
                updated_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, CURRENT_TIMESTAMP)
             ON CONFLICT(account_id) DO UPDATE SET
                sync_folder_path = excluded.sync_folder_path,
                sync_account_id = excluded.sync_account_id,
                device_id = excluded.device_id,
                enabled = excluded.enabled,
                last_export_digest = excluded.last_export_digest,
                last_export_snapshot = CASE
                    WHEN sync_folder_path = excluded.sync_folder_path
                     AND sync_account_id = excluded.sync_account_id
                     AND device_id = excluded.device_id
                     AND last_export_digest IS excluded.last_export_digest
                    THEN last_export_snapshot
                END,
                last_sync_at = CASE
                    WHEN sync_folder_path = excluded.sync_folder_path
                    THEN last_sync_at
                    ELSE NULL
                END,
                updated_at = excluded.updated_at",
            params![
                settings.account_id.0,
                settings.sync_folder_path.trim(),
                settings.sync_account_id.0.trim(),
                settings.device_id.0.trim(),
                settings.enabled,
                settings.last_export_digest,
            ],
        )?;
        Ok(())
    }

    fn load_export_snapshot(
        &self,
        account_id: &AccountId,
        settings: &LocalAccountSyncSettings,
    ) -> DomainResult<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT last_export_snapshot FROM local_account_sync_settings
                 WHERE account_id = ?1 AND sync_folder_path = ?2
                   AND sync_account_id = ?3 AND device_id = ?4",
                params![
                    account_id.0,
                    settings.sync_folder_path,
                    settings.sync_account_id.0,
                    settings.device_id.0,
                ],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()?
            .flatten())
    }

    fn save_export_snapshot(
        &self,
        account_id: &AccountId,
        settings: &LocalAccountSyncSettings,
        digest: &str,
        snapshot: &str,
    ) -> DomainResult<()> {
        let rows_affected = self.conn.execute(
            "UPDATE local_account_sync_settings
             SET last_export_digest = ?1, last_export_snapshot = ?2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE account_id = ?3 AND sync_folder_path = ?4
               AND sync_account_id = ?5 AND device_id = ?6",
            params![
                digest,
                snapshot,
                account_id.0,
                settings.sync_folder_path,
                settings.sync_account_id.0,
                settings.device_id.0,
            ],
        )?;
        if rows_affected == 0 {
            return Err(DomainError::Validation(format!(
                "Local account sync settings not found for this export destination: {}",
                account_id.as_ref()
            )));
        }
        Ok(())
    }

    fn load_last_sync_at(&self, account_id: &AccountId) -> DomainResult<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT last_sync_at FROM local_account_sync_settings WHERE account_id = ?1",
                params![account_id.0],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()?
            .flatten())
    }

    fn mark_synced(&self, account_id: &AccountId) -> DomainResult<()> {
        self.conn.execute(
            "UPDATE local_account_sync_settings
             SET last_sync_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE account_id = ?1",
            params![account_id.0],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::local_account_sync::{LocalSyncAccountId, LocalSyncDeviceId};
    use crate::domain::types::AccountId;
    use crate::infra::db::connection::DbManager;
    use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
    use crate::repository::local_account_sync_settings::{
        LocalAccountSyncSettings, LocalAccountSyncSettingsRepository,
    };

    #[test]
    fn saves_and_reads_local_account_sync_settings_by_account() {
        let db = DbManager::new_in_memory().unwrap();
        let repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());
        let account_id = AccountId("account-1".to_string());
        db.writer()
            .execute(
                "INSERT INTO accounts (
                    id,
                    kind,
                    name,
                    sync_interval_secs,
                    sync_on_startup,
                    sync_on_wake,
                    keep_read_items_days
                 )
                 VALUES (?1, 'Local', 'Local', 3600, 0, 0, 30)",
                [&account_id.0],
            )
            .unwrap();
        let settings = LocalAccountSyncSettings {
            account_id: account_id.clone(),
            sync_folder_path: "/Users/example/Sync/UltraRSSReader/local-accounts/account-1"
                .to_string(),
            sync_account_id: LocalSyncAccountId("sync-account-1".to_string()),
            device_id: LocalSyncDeviceId("device-1".to_string()),
            enabled: true,
            last_export_digest: None,
        };

        repo.save(&settings).unwrap();

        assert_eq!(
            repo.find_by_account_id(&account_id).unwrap(),
            Some(settings)
        );
    }

    #[test]
    fn marks_and_reads_last_sync_time() {
        let db = DbManager::new_in_memory().unwrap();
        let repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());
        let account_id = AccountId("account-1".to_string());
        db.writer()
            .execute(
                "INSERT INTO accounts (
                    id,
                    kind,
                    name,
                    sync_interval_secs,
                    sync_on_startup,
                    sync_on_wake,
                    keep_read_items_days
                 )
                 VALUES (?1, 'Local', 'Local', 3600, 0, 0, 30)",
                [&account_id.0],
            )
            .unwrap();
        let settings = LocalAccountSyncSettings {
            account_id: account_id.clone(),
            sync_folder_path: "/Users/example/Sync/UltraRSSReader/local-accounts/account-1"
                .to_string(),
            sync_account_id: LocalSyncAccountId("sync-account-1".to_string()),
            device_id: LocalSyncDeviceId("device-1".to_string()),
            enabled: true,
            last_export_digest: None,
        };
        repo.save(&settings).unwrap();
        assert_eq!(repo.load_last_sync_at(&account_id).unwrap(), None);

        repo.mark_synced(&account_id).unwrap();

        let last_sync_at = repo.load_last_sync_at(&account_id).unwrap();
        assert!(last_sync_at.is_some());
        assert!(chrono::DateTime::parse_from_rfc3339(last_sync_at.as_deref().unwrap()).is_ok());

        let same_folder = LocalAccountSyncSettings {
            enabled: false,
            ..settings.clone()
        };
        repo.save(&same_folder).unwrap();
        assert!(repo.load_last_sync_at(&account_id).unwrap().is_some());

        let changed_folder = LocalAccountSyncSettings {
            sync_folder_path: "/Users/example/Sync/UltraRSSReader/other".to_string(),
            ..settings
        };
        repo.save(&changed_folder).unwrap();
        assert_eq!(repo.load_last_sync_at(&account_id).unwrap(), None);
    }

    #[test]
    fn saves_export_snapshot_and_clears_it_when_identity_changes() {
        let db = DbManager::new_in_memory().unwrap();
        let repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());
        let account_id = AccountId("account-1".to_string());
        db.writer()
            .execute(
                "INSERT INTO accounts (
                    id,
                    kind,
                    name,
                    sync_interval_secs,
                    sync_on_startup,
                    sync_on_wake,
                    keep_read_items_days
                 )
                 VALUES (?1, 'Local', 'Local', 3600, 0, 0, 30)",
                [&account_id.0],
            )
            .unwrap();
        let settings = LocalAccountSyncSettings {
            account_id: account_id.clone(),
            sync_folder_path: "/Users/example/Sync/UltraRSSReader/local-accounts/account-1"
                .to_string(),
            sync_account_id: LocalSyncAccountId("sync-account-1".to_string()),
            device_id: LocalSyncDeviceId("device-1".to_string()),
            enabled: true,
            last_export_digest: None,
        };
        repo.save(&settings).unwrap();

        let loaded = repo
            .find_by_account_id(&account_id)
            .unwrap()
            .expect("settings should exist after save");
        assert_eq!(loaded.last_export_digest, None);

        repo.save_export_snapshot(&account_id, &settings, "digest-value", "snapshot")
            .unwrap();

        let reloaded = repo
            .find_by_account_id(&account_id)
            .unwrap()
            .expect("settings should exist after digest update");
        assert_eq!(reloaded.last_export_digest.as_deref(), Some("digest-value"));
        repo.save(&reloaded).unwrap();
        assert_eq!(
            repo.load_export_snapshot(&account_id, &reloaded)
                .unwrap()
                .as_deref(),
            Some("snapshot"),
        );

        let changed_device = LocalAccountSyncSettings {
            device_id: LocalSyncDeviceId("new-device".to_string()),
            ..reloaded.clone()
        };
        assert_eq!(
            repo.load_export_snapshot(&account_id, &changed_device)
                .unwrap(),
            None
        );
        repo.save(&changed_device).unwrap();
        repo.save(&reloaded).unwrap();
        assert_eq!(
            repo.load_export_snapshot(&account_id, &reloaded).unwrap(),
            None
        );
    }

    #[test]
    fn save_export_snapshot_returns_error_for_missing_settings_row() {
        let db = DbManager::new_in_memory().unwrap();
        let repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());
        let account_id = AccountId("missing-account".to_string());
        let settings = LocalAccountSyncSettings {
            account_id: account_id.clone(),
            sync_folder_path: "/sync".to_string(),
            sync_account_id: LocalSyncAccountId("sync-account-1".to_string()),
            device_id: LocalSyncDeviceId("device-1".to_string()),
            enabled: true,
            last_export_digest: None,
        };

        let error = repo
            .save_export_snapshot(&account_id, &settings, "digest-value", "snapshot")
            .unwrap_err();
        assert!(
            error.to_string().contains("not found"),
            "missing settings row should surface a not-found validation error: {error}"
        );
    }
}
