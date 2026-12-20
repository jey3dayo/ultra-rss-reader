use super::*;

#[test]
fn empty_mcp_created_folder_survives_missing_folder_cleanup() {
    let db = test_db();
    let (account, _feed) = insert_account_and_feed(&db, "https://rss.example.com");
    let created = Folder {
        id: FolderId::new(),
        account_id: account.id.clone(),
        remote_id: Some("user/-/label/Created".to_string()),
        name: "Created".to_string(),
        sort_order: 0,
    };
    let stale = Folder {
        id: FolderId::new(),
        account_id: account.id.clone(),
        remote_id: Some("user/-/label/Stale".to_string()),
        name: "Stale".to_string(),
        sort_order: 1,
    };
    {
        let db_guard = db.lock().unwrap();
        let folder_repo = SqliteFolderRepository::new(db_guard.writer());
        folder_repo.save(&created).unwrap();
        folder_repo.save(&stale).unwrap();
        db_guard
            .writer()
            .execute(
                "INSERT INTO local_mcp_organization_grants (account_id, grant_id) VALUES (?1, 'grant')",
                [account.id.as_ref()],
            )
            .unwrap();
        db_guard
            .writer()
            .execute(
                "INSERT INTO local_mcp_organization_receipts (grant_id, request_id, request_digest, result)
                 VALUES ('grant', 'request', 'digest', json_object('folders_created', 1, 'folder_key', ?1))",
                [created.id.as_ref()],
            )
            .unwrap();
    }

    let deleted_count = delete_missing_greader_folders(&db, &account, &HashSet::new()).unwrap();

    assert_eq!(deleted_count, 1);
    let db_guard = db.lock().unwrap();
    let folder_repo = SqliteFolderRepository::new(db_guard.reader());
    assert!(folder_repo
        .find_by_remote_id(&account.id, "user/-/label/Created")
        .unwrap()
        .is_some());
    assert!(folder_repo
        .find_by_remote_id(&account.id, "user/-/label/Stale")
        .unwrap()
        .is_none());
}
