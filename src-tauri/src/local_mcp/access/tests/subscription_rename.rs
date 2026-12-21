use std::sync::atomic::{AtomicUsize, Ordering};

use crate::local_mcp::write::{Control, Mode, RenameSubscription};

use super::*;

fn rename_op(subscription_id: &str, name: &str, change: Control) -> Operation {
    Operation::RenameSubscription(RenameSubscription {
        subscription_id: subscription_id.to_owned(),
        name: name.to_owned(),
        change,
    })
}

#[test]
fn rename_subscription_requires_organization_access() {
    let (access, worker) = organization_worker("local", false);
    let client = Uuid::new_v4();
    let subscription_id = worker
        .dispatch(organization_request(
            "local",
            client,
            Operation::ListSubscriptions,
        ))
        .unwrap()["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    access
        .set_organization_grant(&worker.db, "local", false)
        .unwrap();

    assert_eq!(
        worker.dispatch(organization_request(
            "local",
            client,
            rename_op(
                &subscription_id,
                "Renamed",
                mcp_control(Uuid::new_v4(), None)
            )
        )),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn rename_subscription_rejects_invalid_names_and_unknown_ids() {
    let (_, worker) = organization_worker("local", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let subscription_id = call(Operation::ListSubscriptions).unwrap()["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();

    for invalid in [
        "",
        "   ",
        "Bad\u{0007}Name",
        "hidden\u{200B} format",
        "https://name:fixture@example.test/",
        &"a".repeat(51),
    ] {
        assert_eq!(
            call(rename_op(
                &subscription_id,
                invalid,
                mcp_control(Uuid::new_v4(), None)
            )),
            Err(Failure::InvalidInput),
            "invalid {invalid}"
        );
    }
    assert_eq!(
        call(rename_op(
            &"f".repeat(64),
            "Renamed",
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(rename_op(
            "not-a-digest",
            "Renamed",
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            }
        )),
        Err(Failure::PreviewRequired)
    );
}

#[test]
fn rename_subscription_applies_local_account_without_remote_calls() {
    let (_, mut worker) = organization_worker("local", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_subscription_rename = Some(Arc::new(move |_, _| {
        observed.fetch_add(1, Ordering::Relaxed);
        Err(Failure::Unavailable)
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let subscription_id = call(Operation::ListSubscriptions).unwrap()["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();

    let preview = call(rename_op(
        &subscription_id,
        "  Renamed Feed  ",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["subscription_id"], subscription_id);
    assert_eq!(preview["subscription_name"], "Test Feed");
    assert_eq!(preview["new_name"], "Renamed Feed");
    assert_eq!(preview["subscriptions_to_rename"], 1);
    assert!(!preview.to_string().contains("example.test"));
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"][0]["name"],
        "Test Feed"
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    let unchanged = call(rename_op(
        &subscription_id,
        "  Test Feed  ",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(unchanged["subscriptions_to_rename"], 0);
    let noop = call(rename_op(
        &subscription_id,
        "Test Feed",
        mcp_control(Uuid::new_v4(), Some(preview_token(&unchanged))),
    ))
    .unwrap();
    assert_eq!(noop["status"], "applied_to_this_device");
    assert_eq!(noop["subscriptions_renamed"], 0);
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    let applied = call(rename_op(
        &subscription_id,
        "Renamed Feed",
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["subscription_id"], subscription_id);
    assert_eq!(applied["subscription_name"], "Renamed Feed");
    assert_eq!(applied["subscriptions_renamed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"][0]["name"],
        "Renamed Feed"
    );
    {
        let guard = worker.db.lock().unwrap();
        let title: String = guard
            .reader()
            .query_row("SELECT title FROM feeds WHERE id='local-feed'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(title, "Renamed Feed");
    }
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed Feed",
            mcp_control(apply_id, Some(token))
        )),
        Ok(applied)
    );
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Other",
            mcp_control(apply_id, Some(token))
        )),
        Err(Failure::RequestIdConflict)
    );
}

#[test]
fn rename_subscription_remote_failure_keeps_local_name_and_leaves_no_pending() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let fail = Arc::new(AtomicUsize::new(1));
    let (observed, failing) = (calls.clone(), fail.clone());
    worker.remote_subscription_rename = Some(Arc::new(move |rename, persist| {
        assert_eq!(rename.new_name(), "Renamed");
        persist()?;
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
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = inbox::local_subscription_ids(worker.db.lock().unwrap().reader(), "a")
        .unwrap()["a-1"]
        .clone();

    let preview = call(rename_op(
        &subscription_id,
        "Renamed",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["subscription_id"], subscription_id);
    assert_eq!(preview["subscription_name"], "Test Feed");
    assert_eq!(preview["new_name"], "Renamed");
    assert_eq!(preview["subscriptions_to_rename"], 1);

    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(apply_id, Some(token))
        )),
        Err(Failure::Unavailable)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    {
        let guard = worker.db.lock().unwrap();
        let title: String = guard
            .reader()
            .query_row("SELECT title FROM feeds WHERE id='a-1'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(title, "Test Feed");
        let receipt: bool = guard
            .reader()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM local_mcp_organization_receipts WHERE request_id=?1)",
                [apply_id.to_string()],
                |row| row.get(0),
            )
            .unwrap();
        assert!(!receipt);
        let pending: i64 = guard
            .reader()
            .query_row(
                "SELECT count(*) FROM local_mcp_pending_folder_moves",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(pending, 0);
    }

    let applied = call(rename_op(
        &subscription_id,
        "Renamed",
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["subscription_id"], subscription_id);
    assert_eq!(applied["subscription_name"], "Renamed");
    assert_eq!(applied["subscriptions_renamed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    let title: String = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT title FROM feeds WHERE id='a-1'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(title, "Renamed");
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(apply_id, Some(token))
        )),
        Ok(applied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Other",
            mcp_control(apply_id, Some(token))
        )),
        Err(Failure::RequestIdConflict)
    );
}

#[test]
fn rename_subscription_recovers_same_apply_after_service_updated_local_title() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    let db = worker.db.clone();
    worker.remote_subscription_rename = Some(Arc::new(move |rename, persist| {
        persist()?;
        observed.fetch_add(1, Ordering::Relaxed);
        db.lock()
            .unwrap()
            .writer()
            .execute(
                "UPDATE feeds SET title=?1 WHERE id='a-1'",
                [rename.new_name()],
            )
            .unwrap();
        Ok(())
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = inbox::local_subscription_ids(worker.db.lock().unwrap().reader(), "a")
        .unwrap()["a-1"]
        .clone();
    let preview = call(rename_op(
        &subscription_id,
        "Renamed",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute_batch(
            "CREATE TEMP TRIGGER fail_subscription_rename_receipt BEFORE INSERT ON local_mcp_organization_receipts
             BEGIN SELECT RAISE(ABORT, 'simulated local receipt failure'); END;",
        )
        .unwrap();
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(apply_id, Some(token))
        )),
        Err(Failure::Unavailable)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    let title: String = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT title FROM feeds WHERE id='a-1'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(title, "Renamed");

    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute_batch("DROP TRIGGER fail_subscription_rename_receipt")
        .unwrap();
    let applied = call(rename_op(
        &subscription_id,
        "Renamed",
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["subscription_id"], subscription_id);
    assert_eq!(applied["subscription_name"], "Renamed");
    assert_eq!(applied["subscriptions_renamed"], 0);
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(apply_id, Some(token))
        )),
        Ok(applied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
}

#[test]
fn rename_subscription_rejects_stale_preview_without_remote_call() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_subscription_rename = Some(Arc::new(move |_, persist| {
        persist()?;
        observed.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = inbox::local_subscription_ids(worker.db.lock().unwrap().reader(), "a")
        .unwrap()["a-1"]
        .clone();
    let preview = call(rename_op(
        &subscription_id,
        "Renamed",
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET title='Elsewhere' WHERE id='a-1'", [])
        .unwrap();

    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
}
