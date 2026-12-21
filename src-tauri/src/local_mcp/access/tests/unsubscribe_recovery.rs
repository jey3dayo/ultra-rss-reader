use std::sync::atomic::{AtomicUsize, Ordering};

use crate::domain::types::FeedId;
use crate::infra::db::test_fixtures::ArticleFixture;
use crate::local_mcp::write::Unsubscribe;

use super::super::unsubscribe::run_remote_action;
use super::*;

fn unsubscribe_op(subscription_id: &str, change: Control) -> Operation {
    Operation::Unsubscribe(Unsubscribe {
        subscription_id: subscription_id.to_owned(),
        change,
    })
}

fn fresh_rss_subscription_id(worker: &WorkerState) -> String {
    inbox::local_subscription_ids(worker.db.lock().unwrap().reader(), "a").unwrap()["a-1"].clone()
}

#[test]
fn unsubscribe_completes_local_delete_when_counts_change_after_remote_success() {
    let (_, mut worker) = organization_worker("a", false);
    {
        let db = worker.db.lock().unwrap();
        ArticleFixture::new(&FeedId("a-1".into()), "article-1").insert(db.writer());
    }
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    let db = worker.db.clone();
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        run_remote_action(preview_matches, true, persist)?;
        db.lock()
            .unwrap()
            .writer()
            .execute(
                "UPDATE articles SET is_starred=1, is_read=1 WHERE id='article-1'",
                [],
            )
            .unwrap();
        sent.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_unsubscribe_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = fresh_rss_subscription_id(&worker);
    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["articles_to_delete"], 1);
    assert_eq!(preview["starred_articles_to_delete"], 0);

    let applied = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), Some(preview_token(&preview))),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["articles_deleted"], 1);
    assert_eq!(applied["subscriptions_unsubscribed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let feeds: i64 = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT COUNT(*) FROM feeds WHERE id='a-1'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(feeds, 0);
}

#[test]
fn unsubscribe_retry_deletes_local_when_server_is_absent_and_state_changed() {
    let (_, mut worker) = organization_worker("a", false);
    {
        let db = worker.db.lock().unwrap();
        ArticleFixture::new(&FeedId("a-1".into()), "article-1").insert(db.writer());
    }
    let calls = Arc::new(AtomicUsize::new(0));
    let attempts = calls.clone();
    let db = worker.db.clone();
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        if attempts.fetch_add(1, Ordering::Relaxed) == 0 {
            run_remote_action(preview_matches, true, persist)?;
            db.lock()
                .unwrap()
                .writer()
                .execute("UPDATE articles SET is_starred=1 WHERE id='article-1'", [])
                .unwrap();
            Ok(())
        } else {
            run_remote_action(preview_matches, false, persist)
        }
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_unsubscribe_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = fresh_rss_subscription_id(&worker);
    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute_batch(
            "CREATE TEMP TRIGGER fail_unsubscribe_retry_receipt BEFORE INSERT ON local_mcp_organization_receipts
             BEGIN SELECT RAISE(ABORT, 'simulated local receipt failure'); END;",
        )
        .unwrap();

    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(apply_id, Some(token))
        )),
        Err(Failure::Unavailable)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"]
            .as_array()
            .unwrap()
            .len(),
        2
    );

    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute_batch("DROP TRIGGER fail_unsubscribe_retry_receipt")
        .unwrap();
    let applied = call(unsubscribe_op(
        &subscription_id,
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["articles_deleted"], 1);
    assert_eq!(applied["subscriptions_unsubscribed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn unsubscribe_rejects_changed_feed_identity_during_recovery() {
    let (_, mut worker) = organization_worker("a", false);
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET remote_id=NULL WHERE id='a-1'", [])
        .unwrap();
    let calls = Arc::new(AtomicUsize::new(0));
    let observed_calls = calls.clone();
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        observed_calls.fetch_add(1, Ordering::Relaxed);
        run_remote_action(preview_matches, false, persist)
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed_notifications = notifications.clone();
    worker.on_unsubscribe_change = Arc::new(move |_| {
        observed_notifications.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = fresh_rss_subscription_id(&worker);
    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute(
            "UPDATE feeds SET url='https://example.test/feeds/changed.xml' WHERE id='a-1'",
            [],
        )
        .unwrap();

    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    let feeds: i64 = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT COUNT(*) FROM feeds WHERE id='a-1'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(feeds, 1);
}

#[test]
fn unsubscribe_rejects_changed_preview_before_send_while_server_has_subscription() {
    let (_, mut worker) = organization_worker("a", false);
    {
        let db = worker.db.lock().unwrap();
        ArticleFixture::new(&FeedId("a-1".into()), "article-1").insert(db.writer());
    }
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        run_remote_action(preview_matches, true, persist)?;
        sent.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_unsubscribe_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = fresh_rss_subscription_id(&worker);
    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE articles SET is_starred=1 WHERE id='article-1'", [])
        .unwrap();

    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    let feeds: i64 = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT COUNT(*) FROM feeds WHERE id='a-1'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(feeds, 1);
}
