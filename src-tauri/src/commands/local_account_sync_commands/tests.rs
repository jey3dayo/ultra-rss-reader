use chrono::{DateTime, Utc};

use crate::commands::dto::AppError;
use crate::commands::local_account_sync_commands::{
    ensure_local_account, local_sync_status_fields, merge_local_account_sync_settings_update,
    prepare_local_account_sync_settings_update, settings_to_dto,
};
use crate::domain::account::{Account, ConnectionVerificationStatus};
use crate::domain::local_account_sync::{
    LocalAccountSyncOperation, LocalSyncAccountId, LocalSyncAction, LocalSyncDeviceId,
    LocalSyncEntityKey, LocalSyncOperationId,
};
use crate::domain::provider::ProviderKind;
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
use crate::infra::local_account_sync_files::{
    load_local_sync_operation_dir, write_local_sync_operation_file,
};
use crate::repository::local_account_sync_settings::{
    LocalAccountSyncSettings, LocalAccountSyncSettingsRepository,
};
use crate::service::local_account_sync::{
    export_local_account_sync_folder_if_changed, import_local_account_sync_folder,
};

fn account(kind: ProviderKind) -> Account {
    Account {
        id: AccountId("account-1".to_string()),
        kind,
        name: "Account".to_string(),
        server_url: None,
        username: None,
        sync_interval_secs: 3600,
        sync_on_startup: false,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    }
}

#[test]
fn local_account_sync_commands_only_accept_local_accounts() {
    ensure_local_account(&account(ProviderKind::Local)).unwrap();

    let error = ensure_local_account(&account(ProviderKind::FreshRss))
        .expect_err("FreshRSS should not use local sync folder commands");

    assert!(matches!(
        error,
        AppError::UserVisible { ref message }
            if message == "Local account sync folders are only available for Local accounts"
    ));
}

fn seeded_settings(sync_folder_path: &str, account_id: &AccountId) -> LocalAccountSyncSettings {
    LocalAccountSyncSettings {
        account_id: account_id.clone(),
        sync_folder_path: sync_folder_path.to_string(),
        sync_account_id: LocalSyncAccountId("sync-account-a".to_string()),
        device_id: LocalSyncDeviceId("device-a".to_string()),
        enabled: true,
        last_export_digest: None,
    }
}

fn folder_operation(
    sync_account_id: &str,
    operation_id: &str,
    folder_name: &str,
) -> LocalAccountSyncOperation {
    LocalAccountSyncOperation {
        sync_account_id: LocalSyncAccountId(sync_account_id.to_string()),
        device_id: LocalSyncDeviceId("device-a".to_string()),
        operation_id: LocalSyncOperationId(operation_id.to_string()),
        occurred_at: DateTime::<Utc>::from_timestamp(1, 0).expect("test timestamp should be valid"),
        entity_key: LocalSyncEntityKey::Folder {
            normalized_name: folder_name.to_string(),
        },
        action: LocalSyncAction::UpsertFolder {
            display_name: folder_name.to_string(),
            sort_order: 1,
        },
    }
}

#[test]
fn new_settings_adopt_single_sync_account_id_and_import_existing_operations() {
    let db = DbManager::new_in_memory().unwrap();
    let account_id = AccountId("account-1".to_string());
    db.writer()
        .execute(
            "INSERT INTO accounts (id, kind, name) VALUES (?1, 'Local', 'Local')",
            [&account_id.0],
        )
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let operation = folder_operation("existing-sync-account", "existing-folder", "Existing");
    write_local_sync_operation_file(dir.path(), &operation, 1).unwrap();

    let settings = prepare_local_account_sync_settings_update(
        account_id.clone(),
        dir.path().to_string_lossy().to_string(),
        true,
        None,
    )
    .unwrap();

    assert_eq!(settings.sync_account_id, operation.sync_account_id);
    let report =
        import_local_account_sync_folder(&db, &account_id, &settings.sync_account_id, dir.path())
            .unwrap();
    assert_eq!(report.loaded_operations, 1);
    assert_eq!(report.foreign_operations_skipped, 0);
    assert_eq!(report.applied_operations, 1);

    assert_eq!(
        db.reader()
            .query_row(
                "SELECT COUNT(*) FROM folders WHERE account_id = ?1 AND name = ?2",
                [account_id.0.as_str(), "Existing"],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
        1
    );
}

#[test]
fn new_settings_keep_generated_id_for_multiple_sync_accounts() {
    let db = DbManager::new_in_memory().unwrap();
    let account_id = AccountId("account-1".to_string());
    db.writer()
        .execute(
            "INSERT INTO accounts (id, kind, name) VALUES (?1, 'Local', 'Local')",
            [&account_id.0],
        )
        .unwrap();
    let dir = tempfile::tempdir().unwrap();
    write_local_sync_operation_file(
        dir.path(),
        &folder_operation("sync-account-a", "folder-a", "Folder A"),
        1,
    )
    .unwrap();
    write_local_sync_operation_file(
        dir.path(),
        &folder_operation("sync-account-b", "folder-b", "Folder B"),
        2,
    )
    .unwrap();

    let settings = prepare_local_account_sync_settings_update(
        account_id.clone(),
        dir.path().to_string_lossy().to_string(),
        true,
        None,
    )
    .unwrap();

    assert_ne!(settings.sync_account_id.0, "sync-account-a");
    assert_ne!(settings.sync_account_id.0, "sync-account-b");
    let report =
        import_local_account_sync_folder(&db, &account_id, &settings.sync_account_id, dir.path())
            .unwrap();
    assert_eq!(report.loaded_operations, 2);
    assert_eq!(report.foreign_operations_skipped, 2);
    assert_eq!(report.applied_operations, 0);
    assert_eq!(
        db.reader()
            .query_row(
                "SELECT COUNT(*) FROM folders WHERE account_id = ?1",
                [account_id.0.as_str()],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
        0
    );
}

#[test]
fn resaving_existing_settings_keeps_sync_account_id_without_adoption() {
    let account_id = AccountId("account-1".to_string());
    let existing = seeded_settings("/sync/folder", &account_id);
    let dir = tempfile::tempdir().unwrap();
    write_local_sync_operation_file(
        dir.path(),
        &folder_operation("different-sync-account", "folder", "Folder"),
        1,
    )
    .unwrap();

    let updated = prepare_local_account_sync_settings_update(
        account_id,
        dir.path().to_string_lossy().to_string(),
        true,
        Some(&existing),
    )
    .unwrap();

    assert_eq!(updated.sync_account_id, existing.sync_account_id);
    assert_eq!(updated.device_id, existing.device_id);
}

#[test]
fn merge_settings_update_keeps_digest_when_folder_path_is_unchanged() {
    let account_id = AccountId("account-1".to_string());
    let existing = LocalAccountSyncSettings {
        last_export_digest: Some("digest-a".to_string()),
        ..seeded_settings("/sync/folder-a", &account_id)
    };

    let updated = merge_local_account_sync_settings_update(
        account_id,
        "/sync/folder-a".to_string(),
        true,
        Some(&existing),
    );

    assert_eq!(updated.last_export_digest, Some("digest-a".to_string()));
}

#[test]
fn merge_settings_update_clears_digest_when_folder_path_changes() {
    let account_id = AccountId("account-1".to_string());
    let existing = LocalAccountSyncSettings {
        last_export_digest: Some("digest-a".to_string()),
        ..seeded_settings("/sync/folder-a", &account_id)
    };

    let updated = merge_local_account_sync_settings_update(
        account_id,
        "/sync/folder-b".to_string(),
        true,
        Some(&existing),
    );

    assert_eq!(updated.last_export_digest, None);
    assert_eq!(updated.sync_account_id, existing.sync_account_id);
    assert_eq!(updated.device_id, existing.device_id);
}

#[test]
fn status_fields_fall_back_to_unknown_when_outbox_count_fails() {
    let db = DbManager::new_in_memory().unwrap();
    let account_id = AccountId("account-1".to_string());
    db.writer()
        .execute(
            "INSERT INTO accounts (id, kind, name) VALUES (?1, 'Local', 'Local')",
            [&account_id.0],
        )
        .unwrap();
    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());
    let settings = seeded_settings("/tmp/sync", &account_id);
    settings_repo.save(&settings).unwrap();
    settings_repo.mark_synced(&account_id).unwrap();
    db.writer().execute_batch("DROP TABLE folders;").unwrap();

    let (last_sync_at, outbox_count) =
        local_sync_status_fields(&db, &settings_repo, &account_id, &settings);

    assert!(last_sync_at.is_some());
    assert_eq!(outbox_count, None);
    let dto = settings_to_dto(settings, last_sync_at, outbox_count);
    assert_eq!(dto.outbox_count, None);
}

/// Reproduces the final-review finding: pointing an account at a new
/// sync folder must not leave the stale digest in place, or
/// `export_local_account_sync_folder_if_changed` would keep returning
/// `Ok(None)` and the new folder would stay empty.
#[test]
fn folder_path_change_clears_digest_so_new_folder_gets_exported() {
    let db = DbManager::new_in_memory().unwrap();
    let account_id = AccountId("account-1".to_string());
    db.writer()
        .execute(
            "INSERT INTO accounts (id, kind, name) VALUES (?1, 'Local', 'Local')",
            [&account_id.0],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order)
             VALUES ('folder-1', ?1, 'Tech', 1)",
            [&account_id.0],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO feeds (id, account_id, folder_id, title, url, site_url, reader_mode, web_preview_mode)
             VALUES ('feed-1', ?1, 'folder-1', 'Feed', 'https://example.com/feed.xml', 'https://example.com', 'inherit', 'inherit')",
            [&account_id.0],
        )
        .unwrap();

    let dir_a = tempfile::tempdir().unwrap();
    let dir_b = tempfile::tempdir().unwrap();
    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());

    let settings_a = seeded_settings(&dir_a.path().to_string_lossy(), &account_id);
    settings_repo.save(&settings_a).unwrap();

    export_local_account_sync_folder_if_changed(&db, &account_id, &settings_a)
        .unwrap()
        .expect("first export should write files because there is no prior digest");
    let after_first_export = settings_repo
        .find_by_account_id(&account_id)
        .unwrap()
        .expect("settings should exist after first export");
    assert!(after_first_export.last_export_digest.is_some());

    // Mirrors what `set_local_account_sync_settings` does when the caller
    // points the account at a new folder.
    let settings_b = merge_local_account_sync_settings_update(
        account_id.clone(),
        dir_b.path().to_string_lossy().to_string(),
        true,
        Some(&after_first_export),
    );
    assert_eq!(settings_b.last_export_digest, None);
    settings_repo.save(&settings_b).unwrap();

    let after_folder_change = settings_repo
        .find_by_account_id(&account_id)
        .unwrap()
        .expect("settings should exist after folder change");
    assert_eq!(after_folder_change.last_export_digest, None);

    let report =
        export_local_account_sync_folder_if_changed(&db, &account_id, &after_folder_change)
            .unwrap()
            .expect("folder change should trigger an export into the new folder");
    assert_eq!(report.operations_written, 2);

    let load_report = load_local_sync_operation_dir(dir_b.path()).unwrap();
    assert!(
        !load_report.operations.is_empty(),
        "new sync folder should receive the exported operation files"
    );
}
