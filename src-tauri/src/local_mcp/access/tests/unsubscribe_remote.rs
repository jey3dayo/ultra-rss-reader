use std::sync::atomic::{AtomicUsize, Ordering};

use crate::domain::types::FeedId;
use crate::infra::db::test_fixtures::ArticleFixture;
use crate::infra::provider::{
    greader::GReaderProvider,
    traits::{Credentials, FeedProvider},
};
use crate::local_mcp::unsubscribe;
use crate::local_mcp::write::{Control, Unsubscribe};
use crate::service::sync::freshrss::GReaderSession;

use super::super::unsubscribe::run_remote_action;
use super::*;

const TARGET_URL: &str = "https://example.test/feeds/a-1.xml";

fn unsubscribe_op(subscription_id: &str, change: Control) -> Operation {
    Operation::Unsubscribe(Unsubscribe {
        subscription_id: subscription_id.to_owned(),
        change,
    })
}

fn fresh_rss_subscription_id(worker: &WorkerState) -> String {
    inbox::local_subscription_ids(worker.db.lock().unwrap().reader(), "a").unwrap()["a-1"].clone()
}

fn plan() -> unsubscribe::UnsubscribePlan {
    let (_, worker) = organization_worker("a", false);
    let subscription_id = fresh_rss_subscription_id(&worker);
    let guard = worker.db.lock().unwrap();
    unsubscribe::plan(guard.reader(), "a", &subscription_id).unwrap()
}

async fn session(server: &mockito::ServerGuard) -> GReaderSession {
    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("fixture".into()),
            token: Some("fixture".into()),
        })
        .await
        .unwrap();
    GReaderSession::from_provider_for_tests(provider)
}

#[test]
fn unsubscribe_rechecks_grant_before_remote_send() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    let db = worker.db.clone();
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        db.lock()
            .unwrap()
            .writer()
            .execute(
                "DELETE FROM local_mcp_organization_grants WHERE account_id='a'",
                [],
            )
            .unwrap();
        run_remote_action(preview_matches, true, persist)?;
        sent.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = fresh_rss_subscription_id(&worker);
    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();

    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::AccessDenied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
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
fn unsubscribe_rechecks_current_counts_before_remote_send() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    let db = worker.db.clone();
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        ArticleFixture::new(&FeedId("a-1".into()), "late-article")
            .insert(db.lock().unwrap().writer());
        run_remote_action(preview_matches, true, persist)?;
        sent.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let subscription_id = fresh_rss_subscription_id(&worker);
    let preview = call(unsubscribe_op(
        &subscription_id,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["articles_to_delete"], 0);

    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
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
fn unsubscribe_remote_failure_keeps_local_and_recovery_notifies() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let fail = Arc::new(AtomicUsize::new(1));
    let (observed, failing) = (calls.clone(), fail.clone());
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        run_remote_action(preview_matches, true, persist)?;
        observed.fetch_add(1, Ordering::Relaxed);
        if failing.swap(0, Ordering::Relaxed) == 1 {
            Err(Failure::Unavailable)
        } else {
            Ok(())
        }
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
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);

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

    let applied = call(unsubscribe_op(
        &subscription_id,
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
    assert_eq!(applied["subscriptions_unsubscribed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(apply_id, Some(token))
        )),
        Ok(applied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
}

#[test]
fn unsubscribe_local_commit_failure_after_remote_success_recovers_with_notification() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    worker.remote_unsubscribe = Some(Arc::new(move |_, preview_matches, persist| {
        run_remote_action(preview_matches, true, persist)?;
        sent.fetch_add(1, Ordering::Relaxed);
        Ok(())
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
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute_batch(
            "CREATE TEMP TRIGGER fail_unsubscribe_receipt BEFORE INSERT ON local_mcp_organization_receipts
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
        .execute_batch("DROP TRIGGER fail_unsubscribe_receipt")
        .unwrap();
    let applied = call(unsubscribe_op(
        &subscription_id,
        mcp_control(apply_id, Some(token)),
    ))
    .unwrap();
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
    assert_eq!(
        call(unsubscribe_op(
            &subscription_id,
            mcp_control(apply_id, Some(token))
        )),
        Ok(applied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
}

fn subscription(id: &str, url: &str) -> Value {
    json!({"id": id, "url": url, "title": "A1", "categories": []})
}

async fn mock_server(subscriptions: Option<Value>) -> (mockito::ServerGuard, Vec<mockito::Mock>) {
    let mut server = mockito::Server::new_async().await;
    let mut mocks = vec![
        server
            .mock("POST", "/api/greader.php/accounts/ClientLogin")
            .with_body("Auth=tok\n")
            .create_async()
            .await,
    ];
    let list = server
        .mock("GET", "/api/greader.php/reader/api/0/subscription/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()));
    mocks.push(match subscriptions {
        Some(body) => {
            list.with_body(json!({"subscriptions": body}).to_string())
                .create_async()
                .await
        }
        None => list.with_status(500).create_async().await,
    });
    (server, mocks)
}

async fn edit(server: &mut mockito::ServerGuard, status: usize, hits: usize) -> mockito::Mock {
    server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_header("Authorization", "GoogleLogin auth=tok")
        .match_body("ac=unsubscribe&s=feed%2F7")
        .with_status(status)
        .with_header("Content-Type", "text/plain")
        .with_body("OK")
        .expect(hits)
        .create_async()
        .await
}

#[tokio::test]
async fn remote_unsubscribe_sends_the_freshrss_unsubscribe_request_and_skips_when_absent() {
    let (mut server, _mocks) = mock_server(Some(json!([subscription("feed/7", TARGET_URL)]))).await;
    let post = edit(&mut server, 200, 1).await;
    let reader = session(&server).await;
    assert_eq!(
        unsubscribe::unsubscribe_with_session(&plan(), reader).await,
        Ok(())
    );
    post.assert_async().await;

    let (mut server, _mocks) = mock_server(Some(json!([]))).await;
    let post = edit(&mut server, 200, 0).await;
    let reader = session(&server).await;
    assert_eq!(
        unsubscribe::unsubscribe_with_session(&plan(), reader).await,
        Ok(())
    );
    post.assert_async().await;
}

#[tokio::test]
async fn remote_unsubscribe_refuses_changed_server_state_unreadable_state_or_rejection() {
    let (mut server, _mocks) = mock_server(Some(json!([subscription(
        "feed/7",
        "https://changed.test/feed.xml"
    )])))
    .await;
    let post = edit(&mut server, 200, 0).await;
    let reader = session(&server).await;
    assert_eq!(
        unsubscribe::unsubscribe_with_session(&plan(), reader).await,
        Err(Failure::PreviewChanged)
    );
    post.assert_async().await;

    let (mut server, _mocks) = mock_server(None).await;
    let post = edit(&mut server, 200, 0).await;
    let reader = session(&server).await;
    assert_eq!(
        unsubscribe::unsubscribe_with_session(&plan(), reader).await,
        Err(Failure::Unavailable)
    );
    post.assert_async().await;

    let (mut server, _mocks) = mock_server(Some(json!([subscription("feed/7", TARGET_URL)]))).await;
    let post = edit(&mut server, 500, 1).await;
    let reader = session(&server).await;
    assert_eq!(
        unsubscribe::unsubscribe_with_session(&plan(), reader).await,
        Err(Failure::Unavailable)
    );
    post.assert_async().await;
}
