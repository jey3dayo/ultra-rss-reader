use std::sync::atomic::{AtomicUsize, Ordering};

use crate::domain::types::FeedId;
use crate::infra::db::test_fixtures::{ArticleFixture, FeedFixture};
use crate::local_mcp::write::{Control, Mode, Unsubscribe};

use super::*;

fn unsubscribe_op(subscription_id: &str, change: Control) -> Operation {
    Operation::Unsubscribe(Unsubscribe {
        subscription_id: subscription_id.to_owned(),
        change,
    })
}

fn local_subscription_id(worker: &WorkerState, client: Uuid) -> String {
    worker
        .dispatch(organization_request(
            "local",
            client,
            Operation::ListSubscriptions,
        ))
        .unwrap()["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[test]
fn unsubscribe_requires_organization_access_previews_warning_and_deletes_only_target() {
    let (access, denied) = organization_worker("local", false);
    let denied_client = Uuid::new_v4();
    let denied_id = local_subscription_id(&denied, denied_client);
    access
        .set_organization_grant(&denied.db, "local", false)
        .unwrap();
    assert_eq!(
        denied.dispatch(organization_request(
            "local",
            denied_client,
            unsubscribe_op(&denied_id, mcp_control(Uuid::new_v4(), None))
        )),
        Err(Failure::AccessDenied)
    );

    let (_, mut worker) = organization_worker("local", false);
    {
        let db = worker.db.lock().unwrap();
        let conn = db.writer();
        conn.execute(
            "INSERT INTO folders (id, account_id, name, sort_order)
             VALUES ('reading', 'local', 'Reading', 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE feeds SET folder_id='reading', title='Local Feed' WHERE id='local-feed'",
            [],
        )
        .unwrap();
        let feed = FeedId("local-feed".into());
        ArticleFixture::new(&feed, "article-1").insert(conn);
        ArticleFixture::new(&feed, "article-2").read().insert(conn);
        ArticleFixture::new(&feed, "article-3")
            .read()
            .starred()
            .insert(conn);
    }
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_unsubscribe_change = Arc::new(move |account| {
        assert_eq!(account, "local");
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let subscription_id = local_subscription_id(&worker, client);
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    assert_eq!(
        call(unsubscribe_op(
            &"f".repeat(64),
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            }
        )),
        Err(Failure::PreviewRequired)
    );

    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["subscription_id"], subscription_id);
    assert_eq!(preview["subscription_name"], "Local Feed");
    assert_eq!(preview["folder"], "Reading");
    assert_eq!(preview["articles_to_delete"], 3);
    assert_eq!(preview["unread_articles_to_delete"], 1);
    assert_eq!(preview["starred_articles_to_delete"], 1);
    assert_eq!(
        preview["warnings"],
        json!(["starred_articles_will_be_deleted"])
    );
    assert_eq!(preview["subscriptions_to_unsubscribe"], 1);
    let text = preview.to_string();
    assert!(!text.contains("example.test"));
    assert!(!text.contains("local-feed"));
    assert!(!text.contains("reading"));
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    let applied = call(unsubscribe_op(
        &subscription_id,
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["subscription_id"], subscription_id);
    assert_eq!(applied["subscription_name"], "Local Feed");
    assert_eq!(applied["articles_deleted"], 3);
    assert_eq!(applied["subscriptions_unsubscribed"], 1);
    assert!(!applied.to_string().contains("example.test"));
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"],
        json!([])
    );
    {
        let db = worker.db.lock().unwrap();
        let conn = db.reader();
        let feeds: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM feeds WHERE account_id='local'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let articles: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM articles WHERE account_id='local'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!((feeds, articles), (0, 0));
    }

    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(apply_id, Some(token))
        )),
        Ok(applied)
    );
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(unsubscribe_op(
            &"f".repeat(64),
            mcp_control(apply_id, Some(token))
        )),
        Err(Failure::RequestIdConflict)
    );
}

#[test]
fn unsubscribe_preview_omits_warning_without_starred_articles_and_hides_url() {
    let (_, worker) = organization_worker("local", false);
    {
        let db = worker.db.lock().unwrap();
        FeedFixture::new(&AccountId("local".into()), "plain-feed").insert(db.writer());
        db.writer()
            .execute(
                "UPDATE feeds SET title='Quiet Feed' WHERE id='plain-feed'",
                [],
            )
            .unwrap();
    }
    let client = Uuid::new_v4();
    let listing = worker
        .dispatch(organization_request(
            "local",
            client,
            Operation::ListSubscriptions,
        ))
        .unwrap();
    let subscription_id = listing["subscriptions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|subscription| subscription["name"] == "Quiet Feed")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let preview = worker
        .dispatch(organization_request(
            "local",
            client,
            unsubscribe_op(&subscription_id, mcp_control(Uuid::new_v4(), None)),
        ))
        .unwrap();
    assert_eq!(preview["folder"], Value::Null);
    assert_eq!(preview["articles_to_delete"], 0);
    assert_eq!(preview["unread_articles_to_delete"], 0);
    assert_eq!(preview["starred_articles_to_delete"], 0);
    assert_eq!(preview["warnings"], json!([]));
    let text = preview.to_string();
    assert!(!text.contains("example.test"));
    assert!(!text.contains("plain-feed"));
}

#[test]
fn unsubscribe_rejects_stale_preview_when_articles_unread_or_stars_change() {
    let (_, mut worker) = organization_worker("local", false);
    {
        let db = worker.db.lock().unwrap();
        ArticleFixture::new(&FeedId("local-feed".into()), "article-1").insert(db.writer());
    }
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_unsubscribe_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let subscription_id = local_subscription_id(&worker, client);
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let preview = || {
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(Uuid::new_v4(), None),
        ))
        .unwrap()
    };
    let apply = |preview: &Value| {
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(Uuid::new_v4(), Some(preview_token(preview))),
        ))
    };

    let first = preview();
    {
        let db = worker.db.lock().unwrap();
        ArticleFixture::new(&FeedId("local-feed".into()), "article-2").insert(db.writer());
    }
    assert_eq!(apply(&first), Err(Failure::PreviewChanged));

    let second = preview();
    {
        let db = worker.db.lock().unwrap();
        db.writer()
            .execute("UPDATE articles SET is_starred=1 WHERE id='article-1'", [])
            .unwrap();
    }
    assert_eq!(apply(&second), Err(Failure::PreviewChanged));

    let third = preview();
    {
        let db = worker.db.lock().unwrap();
        db.writer()
            .execute("UPDATE articles SET is_read=1 WHERE id='article-1'", [])
            .unwrap();
    }
    assert_eq!(apply(&third), Err(Failure::PreviewChanged));
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    let feeds: i64 = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row(
            "SELECT COUNT(*) FROM feeds WHERE id='local-feed'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(feeds, 1);
}

#[test]
fn unsubscribe_rejects_apply_while_syncing() {
    let (_, worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed_calls = calls.clone();
    let mut worker = worker;
    worker.remote_unsubscribe = Some(Arc::new(move |_, _, persist| {
        persist()?;
        observed_calls.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed_notifications = notifications.clone();
    worker.on_unsubscribe_change = Arc::new(move |_| {
        observed_notifications.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = inbox::local_subscription_ids(worker.db.lock().unwrap().reader(), "a")
        .unwrap()["a-1"]
        .clone();
    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    worker.syncing.store(true, Ordering::SeqCst);

    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::Busy)
    );
    assert!(worker.syncing.load(Ordering::SeqCst));
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"]
            .as_array()
            .unwrap()
            .len(),
        2
    );

    worker.syncing.store(false, Ordering::SeqCst);
    let applied = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), Some(preview_token(&preview))),
    ))
    .unwrap();
    assert_eq!(applied["subscriptions_unsubscribed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
}
