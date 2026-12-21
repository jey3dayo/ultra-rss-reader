use std::sync::atomic::{AtomicUsize, Ordering};

use crate::infra::provider::{
    greader::GReaderProvider,
    traits::{Credentials, FeedProvider},
};
use crate::local_mcp::subscription_rename;
use crate::local_mcp::write::{Control, RenameSubscription};
use crate::service::sync::freshrss::GReaderSession;

use super::*;

fn rename_op(subscription_id: &str, name: &str, change: Control) -> Operation {
    Operation::RenameSubscription(RenameSubscription {
        subscription_id: subscription_id.to_owned(),
        name: name.to_owned(),
        change,
    })
}

fn plan() -> subscription_rename::RenamePlan {
    let (_, worker) = organization_worker("a", false);
    let subscription_id = inbox::local_subscription_ids(worker.db.lock().unwrap().reader(), "a")
        .unwrap()["a-1"]
        .clone();
    let guard = worker.db.lock().unwrap();
    let plan = subscription_rename::plan(guard.reader(), "a", &subscription_id, "Renamed").unwrap();
    plan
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
fn rename_subscription_rechecks_current_title_before_remote_send() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    let db = worker.db.clone();
    worker.remote_subscription_rename = Some(Arc::new(move |_, persist| {
        db.lock()
            .unwrap()
            .writer()
            .execute("UPDATE feeds SET title='Concurrent' WHERE id='a-1'", [])
            .unwrap();
        persist()?;
        sent.fetch_add(1, Ordering::Relaxed);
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

    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    let title: String = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT title FROM feeds WHERE id='a-1'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(title, "Concurrent");
}

#[test]
fn rename_subscription_rechecks_grant_before_remote_send() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    let db = worker.db.clone();
    worker.remote_subscription_rename = Some(Arc::new(move |_, persist| {
        db.lock()
            .unwrap()
            .writer()
            .execute(
                "DELETE FROM local_mcp_organization_grants WHERE account_id='a'",
                [],
            )
            .unwrap();
        persist()?;
        sent.fetch_add(1, Ordering::Relaxed);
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

    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::AccessDenied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
}

#[test]
fn rename_subscription_rejects_apply_while_syncing() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let sent = calls.clone();
    worker.remote_subscription_rename = Some(Arc::new(move |_, persist| {
        persist()?;
        sent.fetch_add(1, Ordering::Relaxed);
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
    worker.syncing.store(true, Ordering::SeqCst);

    assert_eq!(
        call(rename_op(
            &subscription_id,
            "Renamed",
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::Busy)
    );
    assert!(worker.syncing.load(Ordering::SeqCst));
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    let title: String = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT title FROM feeds WHERE id='a-1'", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(title, "Test Feed");

    worker.syncing.store(false, Ordering::SeqCst);
    let applied = call(rename_op(
        &subscription_id,
        "Renamed",
        mcp_control(Uuid::new_v4(), Some(preview_token(&preview))),
    ))
    .unwrap();
    assert_eq!(applied["subscriptions_renamed"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 1);
}

#[tokio::test]
async fn remote_rename_sends_the_freshrss_subscription_edit_request() {
    let mut server = mockito::Server::new_async().await;
    let _auth = server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    let edit = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_header("Authorization", "GoogleLogin auth=tok")
        .match_body(mockito::Matcher::AllOf(vec![
            mockito::Matcher::Regex("(^|&)ac=edit(&|$)".to_string()),
            mockito::Matcher::Regex("(^|&)s=feed%2F7(&|$)".to_string()),
            mockito::Matcher::Regex("(^|&)t=Renamed(&|$)".to_string()),
        ]))
        .with_status(200)
        .create_async()
        .await;
    let session = session(&server).await;

    assert_eq!(
        subscription_rename::rename_with_session(&plan(), session).await,
        Ok(())
    );
    edit.assert_async().await;
}

#[tokio::test]
async fn remote_rename_maps_freshrss_rejection_to_unavailable() {
    let mut server = mockito::Server::new_async().await;
    let _auth = server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    let edit = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .with_status(500)
        .expect(1)
        .create_async()
        .await;
    let session = session(&server).await;

    assert_eq!(
        subscription_rename::rename_with_session(&plan(), session).await,
        Err(Failure::Unavailable)
    );
    edit.assert_async().await;
}
