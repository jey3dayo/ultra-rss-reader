use std::sync::atomic::{AtomicUsize, Ordering};

use crate::local_mcp::write::{Control, Create, Mode, MoveSubscriptionsToFolder};

use super::*;

#[test]
fn subscription_list_includes_folder_id_matching_listed_folders_across_grants() {
    let db = Arc::new(Mutex::new(manager()));
    {
        let guard = db.lock().unwrap();
        let conn = guard.writer();
        conn.execute(
            "INSERT INTO folders (id, account_id, name, remote_id, sort_order)
             VALUES ('must-read-key', 'a', 'Must Read', 'user/-/label/Must Read', 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE feeds SET folder_id='must-read-key' WHERE id='a-1'",
            [],
        )
        .unwrap();
    }

    let access = Access::default();
    let check_catalog = |listing: &Value, expected_folder_id: &str| {
        let text = listing.to_string();
        assert!(!text.contains("must-read-key"));
        assert!(!text.contains("user/-/label/"));
        let items = listing["subscriptions"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        let filed = items
            .iter()
            .find(|item| item["folder"] == "Must Read")
            .expect("filed subscription should report its folder name");
        let unfiled = items
            .iter()
            .find(|item| item["folder"].is_null())
            .expect("unfiled subscription should keep null folder");
        assert_eq!(filed["folder_id"], expected_folder_id);
        assert!(filed["label_ids"].is_array());
        assert_eq!(unfiled["folder_id"], Value::Null);
    };

    access.set_organization_grant(&db, "a", true).unwrap();
    let org_folder_id = {
        let guard = db.lock().unwrap();
        let conn = guard.reader();
        let (scope, _) = route_scope(conn, "a").unwrap();
        let folders = read(
            conn,
            &scope,
            organization_request("a", Uuid::new_v4(), Operation::ListFolders),
        )
        .unwrap();
        let folder_id = folders["folders"][0]["id"].as_str().unwrap().to_owned();
        let listing = read(conn, &scope, subscriptions(None, 50)).unwrap();
        check_catalog(&listing, &folder_id);
        folder_id
    };
    access.set_organization_grant(&db, "a", false).unwrap();

    {
        let guard = db.lock().unwrap();
        let conn = guard.writer();
        set_read_grant(conn, "a", true).unwrap();
        let (scope, _) = route_scope(conn, "a").unwrap();
        let listing = read(conn, &scope, subscriptions(None, 50)).unwrap();
        check_catalog(&listing, &org_folder_id);
        set_read_grant(conn, "a", false).unwrap();

        let inbox_scope = enable(conn, "a");
        let inbox_listing = read(conn, &inbox_scope, subscriptions(None, 50)).unwrap();
        check_catalog(&inbox_listing, &org_folder_id);
    }
}

#[test]
fn create_folder_requires_freshrss_preview_and_rejects_duplicate_names() {
    let (_, local_worker) = organization_worker("local", false);
    let client = Uuid::new_v4();
    let create_op = |name: &str, change: Control| {
        Operation::CreateFolder(Create {
            name: name.to_owned(),
            change,
        })
    };
    assert_eq!(
        local_worker.dispatch(organization_request(
            "local",
            client,
            create_op("LocalDenied", mcp_control(Uuid::new_v4(), None))
        )),
        Err(Failure::AccessDenied)
    );
    assert_eq!(
        write_worker().dispatch(organization_request(
            "a",
            client,
            create_op("InboxDenied", mcp_control(Uuid::new_v4(), None))
        )),
        Err(Failure::AccessDenied)
    );

    let (_, mut worker) = organization_worker("a", false);
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |account| {
        assert_eq!(account, "a");
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let call = |actor, operation| worker.dispatch(organization_request("a", actor, operation));

    assert_eq!(
        call(
            client,
            create_op(
                "Gadget",
                Control {
                    request_id: Uuid::new_v4(),
                    mode: Mode::Apply,
                    preview_id: None,
                }
            )
        ),
        Err(Failure::PreviewRequired)
    );

    let preview = call(
        client,
        create_op("  Gadget  ", mcp_control(Uuid::new_v4(), None)),
    )
    .unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["folder_name"], "Gadget");
    assert_eq!(preview["folders_to_create"], 1);
    let folder_id = preview["folder_id"].as_str().unwrap().to_owned();
    assert_eq!(
        call(client, Operation::ListFolders).unwrap()["folders"],
        json!([])
    );
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    let applied = call(
        client,
        create_op("Gadget", mcp_control(apply_id, Some(token))),
    )
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["folder_id"], folder_id);
    assert_eq!(applied["folder_name"], "Gadget");
    assert_eq!(applied["folders_created"], 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(client, Operation::ListFolders).unwrap()["folders"],
        json!([{"id": folder_id, "name": "Gadget"}])
    );

    let retry_client = Uuid::new_v4();
    assert_eq!(
        call(
            retry_client,
            create_op("Gadget", mcp_control(apply_id, Some(token)))
        ),
        Ok(applied)
    );
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(
            retry_client,
            create_op("Other", mcp_control(apply_id, Some(token)))
        ),
        Err(Failure::RequestIdConflict)
    );

    for duplicate in ["Gadget", "gadget", "  GADGET "] {
        assert_eq!(
            call(
                client,
                create_op(duplicate, mcp_control(Uuid::new_v4(), None))
            ),
            Err(Failure::InvalidInput)
        );
    }

    let raced_preview = call(
        client,
        create_op("Archive", mcp_control(Uuid::new_v4(), None)),
    )
    .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, remote_id, sort_order)
             VALUES ('raced-archive', 'a', 'archive', 'user/-/label/archive', 9)",
            [],
        )
        .unwrap();
    assert_eq!(
        call(
            client,
            create_op(
                "Archive",
                mcp_control(Uuid::new_v4(), Some(preview_token(&raced_preview)))
            )
        ),
        Err(Failure::PreviewChanged)
    );
}

#[test]
fn bulk_move_enforces_32_subscription_limit_and_previews_sources_and_destination() {
    let (_, mut worker) = organization_worker("local", false);
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    {
        let guard = worker.db.lock().unwrap();
        let conn = guard.writer();
        conn.execute_batch(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES
             ('src-key', 'local', 'Source', 0),
             ('dst-key', 'local', 'Target', 1);",
        )
        .unwrap();
        for index in 0..32 {
            let feed_key = format!("bulk-{index:02}");
            FeedFixture::new(&AccountId("local".into()), &feed_key).insert(conn);
            let initial_folder = if index == 0 { "dst-key" } else { "src-key" };
            conn.execute(
                "UPDATE feeds SET folder_id=?1 WHERE id=?2",
                params![initial_folder, feed_key],
            )
            .unwrap();
        }
    }

    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let folders = call(Operation::ListFolders).unwrap();
    let target_id = folders["folders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|folder| folder["name"] == "Target")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let all_ids = call(Operation::ListSubscriptions).unwrap()["subscriptions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|sub| sub["id"].as_str().unwrap().to_owned())
        .collect::<Vec<_>>();
    assert_eq!(all_ids.len(), 33);

    let bulk_op = |ids: Vec<String>, change: Control| {
        Operation::MoveSubscriptionsToFolder(MoveSubscriptionsToFolder {
            subscription_ids: ids,
            folder_id: target_id.clone(),
            change,
        })
    };

    assert_eq!(
        call(bulk_op(
            vec![all_ids[0].clone()],
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            }
        )),
        Err(Failure::PreviewRequired)
    );
    assert_eq!(
        call(bulk_op(Vec::new(), mcp_control(Uuid::new_v4(), None))),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(bulk_op(all_ids.clone(), mcp_control(Uuid::new_v4(), None))),
        Err(Failure::InvalidInput)
    );

    let selected = all_ids[..32].to_vec();
    let preview = call(bulk_op(selected.clone(), mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["destination_folder"]["id"], target_id);
    assert_eq!(preview["destination_folder"]["name"], "Target");
    let moves = preview["moves"].as_array().unwrap();
    assert_eq!(moves.len(), 32);
    let expected_to_move = moves
        .iter()
        .filter(|item| item["current_folder"]["id"] != target_id)
        .count();
    assert!(expected_to_move >= 31);
    assert_eq!(preview["subscriptions_to_move"], expected_to_move);
    assert!(moves
        .iter()
        .all(|item| item["destination_folder"]["name"] == "Target"));
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    let unchanged_targets: i64 = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row(
            "SELECT count(*) FROM feeds WHERE account_id='local' AND folder_id='dst-key'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(unchanged_targets, 1);

    let reversed = selected.iter().rev().cloned().collect::<Vec<_>>();
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    let applied = call(bulk_op(
        reversed.clone(),
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["subscriptions_moved"], expected_to_move);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(bulk_op(reversed, mcp_control(apply_id, Some(token)))),
        Ok(applied)
    );

    let after = call(Operation::ListSubscriptions).unwrap();
    for item in after["subscriptions"].as_array().unwrap() {
        let id = item["id"].as_str().unwrap();
        if selected.iter().any(|picked| picked == id) {
            assert_eq!(item["folder"], "Target");
            assert_eq!(item["folder_id"], target_id);
        }
    }
}
