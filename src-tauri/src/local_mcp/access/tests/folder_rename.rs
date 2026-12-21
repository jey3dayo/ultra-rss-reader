use std::sync::atomic::{AtomicUsize, Ordering};

use crate::local_mcp::write::{Control, Mode, RenameFolder};

use super::*;

fn rename_op(folder_id: &str, name: &str, change: Control) -> Operation {
    Operation::RenameFolder(RenameFolder {
        folder_id: folder_id.to_owned(),
        name: name.to_owned(),
        change,
    })
}

pub(super) fn insert_folder(worker: &WorkerState, key: &str, name: &str) {
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, remote_id, sort_order)
             VALUES (?1, 'a', ?2, 'user/-/label/' || ?2, (SELECT COUNT(*) FROM folders))",
            params![key, name],
        )
        .unwrap();
}

pub(super) fn folder_id(worker: &WorkerState, client: Uuid, name: &str) -> String {
    worker
        .dispatch(organization_request("a", client, Operation::ListFolders))
        .unwrap()["folders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|folder| folder["name"] == name)
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[test]
fn rename_folder_previews_impact_and_refuses_local_accounts_collisions_and_invalid_names() {
    let (_, local) = organization_worker("local", false);
    assert_eq!(
        local.dispatch(organization_request(
            "local",
            Uuid::new_v4(),
            rename_op(&"a".repeat(64), "New", mcp_control(Uuid::new_v4(), None))
        )),
        Err(Failure::AccessDenied)
    );

    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_rename = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    insert_folder(&worker, "old-key", "Old");
    insert_folder(&worker, "other-key", "Other");
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET folder_id='old-key' WHERE id='a-1'", [])
        .unwrap();
    let client = Uuid::new_v4();
    let old = folder_id(&worker, client, "Old");
    let call = |operation| worker.dispatch(organization_request("a", client, operation));

    let preview = call(rename_op(
        &old,
        "  New  ",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["folder_id"], old);
    assert_eq!(preview["folder_name"], "Old");
    assert_eq!(preview["new_name"], "New");
    assert_eq!(preview["subscriptions_in_folder"], 1);
    assert_eq!(preview["folders_to_rename"], 1);
    let text = preview.to_string();
    assert!(!text.contains("user/-/label/"));
    assert!(!text.contains("example.test"));
    assert_eq!(folder_id(&worker, client, "Old"), old);
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    for collision in ["other", "Óther", "Comics", "cómics"] {
        assert_eq!(
            call(rename_op(
                &old,
                collision,
                mcp_control(Uuid::new_v4(), None)
            )),
            Err(Failure::InvalidInput),
            "collision {collision}"
        );
    }
    for invalid in [
        "",
        "   ",
        "Bad/Name",
        "https://name:fixture@example.test/",
        "ｈｔｔｐｓ：／／example.test",
        "hidden\u{200B} format",
        &"a".repeat(101),
    ] {
        assert_eq!(
            call(rename_op(&old, invalid, mcp_control(Uuid::new_v4(), None))),
            Err(Failure::InvalidInput),
            "invalid {invalid}"
        );
    }
    assert_eq!(
        call(rename_op(
            &"c".repeat(64),
            "New",
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(rename_op(
            &old,
            "New",
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            }
        )),
        Err(Failure::PreviewRequired)
    );

    let unchanged = call(rename_op(
        &old,
        "  Old  ",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(unchanged["status"], "preview");
    assert_eq!(unchanged["folder_name"], "Old");
    assert_eq!(unchanged["new_name"], "Old");
    assert_eq!(unchanged["folders_to_rename"], 0);
    let apply_id = Uuid::new_v4();
    let token = preview_token(&unchanged);
    let applied = call(rename_op(&old, "Old", mcp_control(apply_id, Some(token)))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["folder_name"], "Old");
    assert_eq!(applied["folders_renamed"], 0);
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    assert_eq!(folder_id(&worker, client, "Old"), old);
}

#[test]
fn rename_folder_applies_remote_and_updates_local_folder_and_subscriptions() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_rename = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    insert_folder(&worker, "old-key", "Old");
    insert_folder(&worker, "keep-key", "Keep");
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET folder_id='old-key' WHERE id='a-1'", [])
        .unwrap();
    let client = Uuid::new_v4();
    let old = folder_id(&worker, client, "Old");
    let call = |operation| worker.dispatch(organization_request("a", client, operation));

    let preview = call(rename_op(&old, "New", mcp_control(Uuid::new_v4(), None))).unwrap();
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    let applied = call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["folder_id"], old);
    assert_eq!(applied["folder_name"], "New");
    assert_eq!(applied["folders_renamed"], 1);
    assert_eq!(applied["subscriptions_kept"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    {
        let guard = worker.db.lock().unwrap();
        let (name, remote_id): (String, String) = guard
            .reader()
            .query_row(
                "SELECT name, remote_id FROM folders WHERE id='old-key'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(name, "New");
        assert_eq!(remote_id, "user/-/label/New");
        let feed_folder: String = guard
            .reader()
            .query_row("SELECT folder_id FROM feeds WHERE id='a-1'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(feed_folder, "old-key");
    }
    assert_eq!(folder_id(&worker, client, "New"), old);
    let subscriptions = call(Operation::ListSubscriptions).unwrap();
    let items = subscriptions["subscriptions"].as_array().unwrap();
    let filed = items
        .iter()
        .find(|item| item["folder"] == "New")
        .expect("renamed folder should be shown on its subscription");
    assert_eq!(filed["folder_id"], old);
    assert_eq!(
        items.iter().filter(|item| item["folder"] == "New").count(),
        1
    );
    assert!(items.iter().any(|item| item["folder"].is_null()));
    assert_eq!(
        call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))),
        Ok(applied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(rename_op(&old, "Other", mcp_control(apply_id, Some(token)))),
        Err(Failure::RequestIdConflict)
    );
}

#[test]
fn rename_folder_rejects_stale_previews_without_posting() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_rename = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    insert_folder(&worker, "old-key", "Old");
    let client = Uuid::new_v4();
    let old = folder_id(&worker, client, "Old");
    let call = |operation| worker.dispatch(organization_request("a", client, operation));

    let collision = call(rename_op(&old, "Fresh", mcp_control(Uuid::new_v4(), None))).unwrap();
    insert_folder(&worker, "fresh-key", "fresh");
    assert_eq!(
        call(rename_op(
            &old,
            "Fresh",
            mcp_control(Uuid::new_v4(), Some(preview_token(&collision)))
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);

    let membership = call(rename_op(
        &old,
        "Archive",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET folder_id='old-key' WHERE id='a-1'", [])
        .unwrap();
    assert_eq!(
        call(rename_op(
            &old,
            "Archive",
            mcp_control(Uuid::new_v4(), Some(preview_token(&membership)))
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(folder_id(&worker, client, "Old"), old);
}

#[test]
fn rename_folder_replays_and_recovers_from_remote_failure() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let fail = Arc::new(AtomicUsize::new(1));
    let (observed, failing) = (calls.clone(), fail.clone());
    worker.remote_rename = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        if failing.swap(0, Ordering::Relaxed) == 1 {
            Err(Failure::Unavailable)
        } else {
            Ok(())
        }
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    insert_folder(&worker, "old-key", "Old");
    let client = Uuid::new_v4();
    let old = folder_id(&worker, client, "Old");
    let call = |operation| worker.dispatch(organization_request("a", client, operation));

    let preview = call(rename_op(&old, "New", mcp_control(Uuid::new_v4(), None))).unwrap();
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    assert_eq!(
        call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))),
        Err(Failure::Unavailable)
    );
    assert_eq!(folder_id(&worker, client, "Old"), old);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    let applied = call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["folders_renamed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(folder_id(&worker, client, "New"), old);
    assert_eq!(
        call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))),
        Ok(applied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 2);
}

#[test]
fn rename_folder_recovers_the_same_apply_after_sync_replaced_the_folder() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_rename = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    insert_folder(&worker, "old-key", "Old");
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET folder_id='old-key' WHERE id='a-1'", [])
        .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute_batch(
            "CREATE TEMP TRIGGER fail_rename_receipt BEFORE INSERT ON local_mcp_organization_receipts
             BEGIN SELECT RAISE(ABORT, 'simulated local receipt failure'); END;",
        )
        .unwrap();
    let client = Uuid::new_v4();
    let old = folder_id(&worker, client, "Old");
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let preview = call(rename_op(&old, "New", mcp_control(Uuid::new_v4(), None))).unwrap();
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    assert_eq!(
        call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))),
        Err(Failure::Unavailable)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(folder_id(&worker, client, "Old"), old);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    {
        let guard = worker.db.lock().unwrap();
        guard
            .writer()
            .execute_batch("DROP TRIGGER fail_rename_receipt")
            .unwrap();
        guard
            .writer()
            .execute(
                "INSERT INTO folders (id, account_id, name, remote_id, sort_order)
                 VALUES ('new-key', 'a', 'New', 'user/-/label/New', (SELECT COUNT(*) FROM folders))",
                [],
            )
            .unwrap();
        guard
            .writer()
            .execute("UPDATE feeds SET folder_id='new-key' WHERE id='a-1'", [])
            .unwrap();
        guard
            .writer()
            .execute("DELETE FROM folders WHERE id='old-key'", [])
            .unwrap();
    }
    let applied = call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["folder_name"], "New");
    assert_eq!(applied["folders_renamed"], 0);
    assert_eq!(applied["subscriptions_kept"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(folder_id(&worker, client, "New"), applied["folder_id"]);
    assert_eq!(
        call(rename_op(&old, "New", mcp_control(apply_id, Some(token)))),
        Ok(applied)
    );
    let pending: bool = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM local_mcp_pending_folder_moves WHERE request_id=?1)",
            [apply_id.to_string()],
            |row| row.get(0),
        )
        .unwrap();
    assert!(!pending);
}
