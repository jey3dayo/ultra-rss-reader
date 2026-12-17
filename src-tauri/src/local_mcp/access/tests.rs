use serde_json::Value;

use super::*;
use crate::domain::types::AccountId;
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
use crate::infra::db::test_fixtures::{AccountFixture, FeedFixture};
use crate::local_mcp::protocol::Page;

fn manager() -> DbManager {
    let manager = DbManager::new_in_memory().unwrap();
    let conn = manager.writer();
    for account in ["a", "b", "local"] {
        AccountFixture::local(account).insert(conn);
    }
    conn.execute(
        "UPDATE accounts SET kind='FreshRss', server_url='https://example.test', username=id
         WHERE id IN ('a','b')",
        [],
    )
    .unwrap();
    FeedFixture::new(&AccountId("a".into()), "a-1")
        .remote_id("feed/7")
        .insert(conn);
    FeedFixture::new(&AccountId("a".into()), "a-2")
        .remote_id("feed/8")
        .insert(conn);
    FeedFixture::new(&AccountId("b".into()), "b-1")
        .remote_id("feed/7")
        .insert(conn);
    conn.execute(
        "UPDATE feeds SET title='Other account' WHERE account_id='b'",
        [],
    )
    .unwrap();
    let labels = SqliteFeedTagRepository::new(conn, "a").unwrap();
    labels.create("Comics").unwrap();
    labels
        .create("https:/\u{200B}/name:synthetic-secret@example.test/hidden")
        .unwrap();
    manager
}

fn enable(conn: &Connection, account: &str) -> Scope {
    let tx = conn.unchecked_transaction().unwrap();
    daily::join(&tx, account, "/mock").unwrap();
    let channel = daily::channel(&tx, account).unwrap().unwrap();
    inbox::configure(&tx, &channel, true).unwrap();
    tx.commit().unwrap();
    scope(conn, account).unwrap().0
}

fn subscriptions(after: Option<String>, limit: u16) -> Request {
    Request {
        operation: Operation::ListSubscriptions,
        page: Page {
            after,
            limit: Some(limit),
        },
        client_id: Uuid::new_v4(),
    }
}

#[test]
fn read_scope_is_off_by_default_and_invalidates_on_inbox_replacement() {
    let db = Mutex::new(manager());
    let access = Access::default();
    assert!(matches!(access.status(&db, "local"), Status::Blocked));
    assert!(matches!(access.status(&db, "a"), Status::Blocked));
    let grant = enable(db.lock().unwrap().writer(), "a");
    assert!(matches!(access.status(&db, "a"), Status::Disabled));
    assert!(matches!(access.status(&db, "b"), Status::Blocked));

    let guard = db.lock().unwrap();
    let conn = guard.writer();
    let channel = daily::channel(conn, "a").unwrap().unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, false).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1), None),
        Err(Failure::AccessDenied)
    );
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, true).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1), None),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn only_the_paired_reader_gets_bounded_metadata_without_urls_or_other_accounts() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    enable(conn, "b");
    conn.execute(
        "UPDATE feeds SET title='https://name:synthetic-secret@example.test/' WHERE id='a-1'",
        [],
    )
    .unwrap();

    let query = subscriptions(None, 1);
    assert_eq!(
        read(conn, &grant, query, Some(Uuid::new_v4())),
        Err(Failure::AccessDenied)
    );
    assert_eq!(
        read(conn, &grant, subscriptions(None, 51), None),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        read(
            conn,
            &grant,
            subscriptions(Some("other-account".into()), 1),
            None
        ),
        Err(Failure::InvalidInput)
    );

    let first = read(conn, &grant, subscriptions(None, 1), None).unwrap();
    let cursor = first["next_cursor"].as_str().unwrap().to_owned();
    let second = read(conn, &grant, subscriptions(Some(cursor.clone()), 1), None).unwrap();
    assert_eq!(first["subscriptions"][0]["id"], cursor);
    assert_ne!(
        first["subscriptions"][0]["id"],
        second["subscriptions"][0]["id"]
    );
    assert_eq!(second["next_cursor"], Value::Null);

    let labels = read(
        conn,
        &grant,
        Request {
            operation: Operation::ListLabels,
            page: Page::default(),
            client_id: Uuid::new_v4(),
        },
        None,
    )
    .unwrap();
    assert_eq!(labels["labels"].as_array().unwrap().len(), 2);
    assert!(labels.to_string().contains("Comics"));

    for response in [first, second, labels] {
        let text = response.to_string();
        for absent in [
            "http",
            "example.test",
            "synthetic-secret",
            "Other account",
            "receiver_id",
            "account_id",
            "feed/",
        ] {
            assert!(!text.contains(absent));
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn revocation_waits_until_the_reply_task_has_stopped() {
    let db = manager();
    let scope = enable(db.writer(), "a");
    let (started, running) = tokio::sync::oneshot::channel();
    let worker = tokio::spawn(async move {
        started.send(()).unwrap();
        std::future::pending::<()>().await;
    });
    running.await.unwrap();
    let abort_handle = worker.abort_handle();
    tokio::task::spawn_blocking(move || Session { scope, worker }.stop())
        .await
        .unwrap();
    assert!(abort_handle.is_finished());
}
