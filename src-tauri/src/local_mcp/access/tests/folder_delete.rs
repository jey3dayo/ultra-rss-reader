use std::sync::atomic::{AtomicUsize, Ordering};

use crate::infra::provider::{
    greader::GReaderProvider,
    traits::{Credentials, FeedProvider},
};
use crate::local_mcp::write::DeleteFolder;
use crate::service::sync::freshrss::GReaderSession;

use super::*;

fn delete_op(folder_id: &str, change: Control) -> Operation {
    Operation::DeleteFolder(DeleteFolder {
        folder_id: folder_id.to_owned(),
        change,
    })
}

fn insert_folder(worker: &WorkerState, key: &str, name: &str) {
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

fn folder_id(worker: &WorkerState, client: Uuid, name: &str) -> String {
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
fn delete_folder_previews_subscription_count_and_refuses_folders_in_use() {
    let (_, local) = organization_worker("local", false);
    assert_eq!(
        local.dispatch(organization_request(
            "local",
            Uuid::new_v4(),
            delete_op(&"a".repeat(64), mcp_control(Uuid::new_v4(), None))
        )),
        Err(Failure::AccessDenied)
    );

    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_delete = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    insert_folder(&worker, "busy-key", "Busy");
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET folder_id='busy-key' WHERE id='a-1'", [])
        .unwrap();
    let client = Uuid::new_v4();
    let busy = folder_id(&worker, client, "Busy");
    let call = |operation| worker.dispatch(organization_request("a", client, operation));

    let preview = call(delete_op(&busy, mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["subscriptions_in_folder"], 1);
    assert_eq!(preview["deletable"], false);
    assert_eq!(preview["folders_to_delete"], 0);
    assert_eq!(
        call(delete_op(
            &busy,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(
        call(delete_op(
            &"c".repeat(64),
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(folder_id(&worker, client, "Busy"), busy);
}

#[test]
fn delete_folder_removes_empty_folder_replays_and_recovers_from_remote_failure() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let fail = Arc::new(AtomicUsize::new(1));
    let (observed, failing) = (calls.clone(), fail.clone());
    worker.remote_delete = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        if failing.swap(0, Ordering::Relaxed) == 1 {
            Err(Failure::Unavailable)
        } else {
            Ok(())
        }
    }));
    let notifications = Arc::new(AtomicUsize::new(0));
    let notified = notifications.clone();
    worker.on_folder_change = Arc::new(move |_| {
        notified.fetch_add(1, Ordering::Relaxed);
    });
    insert_folder(&worker, "empty-key", "Empty");
    insert_folder(&worker, "keep-key", "Keep");
    let client = Uuid::new_v4();
    let empty = folder_id(&worker, client, "Empty");
    let call = |operation| worker.dispatch(organization_request("a", client, operation));

    let preview = call(delete_op(&empty, mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["folder_name"], "Empty");
    assert_eq!(preview["subscriptions_in_folder"], 0);
    assert_eq!(preview["deletable"], true);
    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);

    assert_eq!(
        call(delete_op(&empty, mcp_control(apply_id, Some(token)))),
        Err(Failure::Unavailable)
    );
    assert_eq!(folder_id(&worker, client, "Empty"), empty);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    let applied = call(delete_op(&empty, mcp_control(apply_id, Some(token)))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["folders_deleted"], 1);
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    let names = call(Operation::ListFolders).unwrap()["folders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|folder| folder["name"].as_str().unwrap().to_owned())
        .collect::<Vec<_>>();
    assert_eq!(names, ["Keep"]);

    assert_eq!(
        call(delete_op(&empty, mcp_control(apply_id, Some(token)))),
        Ok(applied)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 2);
}

#[test]
fn delete_folder_apply_stops_when_a_subscription_was_filed_after_preview() {
    let (_, mut worker) = organization_worker("a", false);
    let calls = Arc::new(AtomicUsize::new(0));
    let observed = calls.clone();
    worker.remote_delete = Some(Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }));
    insert_folder(&worker, "late-key", "Late");
    let client = Uuid::new_v4();
    let late = folder_id(&worker, client, "Late");
    let preview = worker
        .dispatch(organization_request(
            "a",
            client,
            delete_op(&late, mcp_control(Uuid::new_v4(), None)),
        ))
        .unwrap();
    worker
        .db
        .lock()
        .unwrap()
        .writer()
        .execute("UPDATE feeds SET folder_id='late-key' WHERE id='a-2'", [])
        .unwrap();
    assert_eq!(
        worker.dispatch(organization_request(
            "a",
            client,
            delete_op(
                &late,
                mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
            )
        )),
        Err(Failure::PreviewChanged)
    );
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    assert_eq!(folder_id(&worker, client, "Late"), late);
}

fn folder_tags() -> Value {
    json!([{"id": "user/-/label/Old", "label": "Old", "type": "folder"}])
}

async fn plan_and_session(
    server: &mockito::ServerGuard,
) -> (folders::DeleteFolderPlan, GReaderSession) {
    let (_, worker) = organization_worker("a", false);
    insert_folder(&worker, "old-key", "Old");
    let id = folder_id(&worker, Uuid::new_v4(), "Old");
    let plan = {
        let guard = worker.db.lock().unwrap();
        folders::plan_delete(guard.reader(), "a", &id).unwrap()
    };
    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("fixture".into()),
            token: Some("fixture".into()),
        })
        .await
        .unwrap();
    (plan, GReaderSession::from_provider_for_tests(provider))
}

async fn mock_server(
    tags: Value,
    subscriptions: Option<Value>,
) -> (mockito::ServerGuard, Vec<mockito::Mock>) {
    let mut server = mockito::Server::new_async().await;
    let mut mocks = vec![
        server
            .mock("POST", "/api/greader.php/accounts/ClientLogin")
            .with_body("Auth=tok\n")
            .create_async()
            .await,
        server
            .mock("GET", "/api/greader.php/reader/api/0/tag/list")
            .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
            .with_body(json!({"tags": tags}).to_string())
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

fn subscription(category: Option<&str>) -> Value {
    let categories = category
        .map(|name| json!([{"id": format!("user/-/label/{name}"), "label": name}]))
        .unwrap_or_else(|| json!([]));
    json!({"id": "feed/7", "url": "https://example.test/feeds/a-1.xml", "title": "A1", "categories": categories})
}

async fn disable_tag(
    server: &mut mockito::ServerGuard,
    status: usize,
    body: &str,
    hits: usize,
) -> mockito::Mock {
    server
        .mock("POST", "/api/greader.php/reader/api/0/disable-tag")
        .match_header("Authorization", "GoogleLogin auth=tok")
        .match_body(mockito::Matcher::Exact("s=user%2F-%2Flabel%2FOld".into()))
        .with_status(status)
        .with_header("Content-Type", "text/plain")
        .with_body(body)
        .expect(hits)
        .create_async()
        .await
}

#[tokio::test]
async fn remote_delete_sends_disable_tag_only_for_an_empty_server_label() {
    let tags = folder_tags();
    let (mut server, _mocks) = mock_server(tags, Some(json!([subscription(None)]))).await;
    let post = disable_tag(&mut server, 200, "OK", 1).await;
    let (plan, session) = plan_and_session(&server).await;
    assert_eq!(folders::delete_with_session(&plan, session).await, Ok(()));
    post.assert_async().await;
}

#[tokio::test]
async fn remote_delete_refuses_when_the_server_still_files_a_subscription() {
    let tags = folder_tags();
    let (mut server, _mocks) = mock_server(tags, Some(json!([subscription(Some("Old"))]))).await;
    let post = disable_tag(&mut server, 200, "OK", 0).await;
    let (plan, session) = plan_and_session(&server).await;
    assert_eq!(
        folders::delete_with_session(&plan, session).await,
        Err(Failure::PreviewChanged)
    );
    post.assert_async().await;
}

#[tokio::test]
async fn remote_delete_skips_the_post_when_the_label_is_already_gone() {
    let (mut server, _mocks) = mock_server(json!([]), Some(json!([subscription(None)]))).await;
    let post = disable_tag(&mut server, 200, "OK", 0).await;
    let (plan, session) = plan_and_session(&server).await;
    assert_eq!(folders::delete_with_session(&plan, session).await, Ok(()));
    post.assert_async().await;
}

#[tokio::test]
async fn remote_delete_does_not_delete_on_unreadable_server_state_or_rejection() {
    let tags = folder_tags();
    let (mut server, _mocks) = mock_server(tags.clone(), None).await;
    let post = disable_tag(&mut server, 200, "OK", 0).await;
    let (plan, session) = plan_and_session(&server).await;
    assert_eq!(
        folders::delete_with_session(&plan, session).await,
        Err(Failure::Unavailable)
    );
    post.assert_async().await;

    for (status, body) in [(500, "error"), (200, "not ok")] {
        let (mut server, _mocks) =
            mock_server(tags.clone(), Some(json!([subscription(None)]))).await;
        let post = disable_tag(&mut server, status, body, 1).await;
        let (plan, session) = plan_and_session(&server).await;
        assert_eq!(
            folders::delete_with_session(&plan, session).await,
            Err(Failure::Unavailable)
        );
        post.assert_async().await;
    }
}

#[tokio::test]
async fn remote_delete_never_posts_for_article_labels_or_untyped_entries() {
    let cases = [
        json!([{"id": "user/-/label/Old", "label": "Old", "type": "tag"}]),
        json!([
            {"id": "user/-/label/Old", "label": "Old", "type": "folder"},
            {"id": "user/-/label/Old", "label": "Old", "type": "tag"}
        ]),
        json!([
            {"id": "user/-/label/Old", "label": "Old", "type": "folder"},
            {"id": "user/-/label/old", "label": "old", "type": "tag"}
        ]),
        json!([
            {"id": "user/-/label/Old", "label": "Old", "type": "folder"},
            {"id": "user/-/label/Òld", "label": "Òld", "type": "tag"}
        ]),
        json!([{"id": "user/-/label/Old", "label": "Old"}]),
    ];
    for tags in cases {
        let (mut server, _mocks) = mock_server(tags, Some(json!([subscription(None)]))).await;
        let post = disable_tag(&mut server, 200, "OK", 0).await;
        let (plan, session) = plan_and_session(&server).await;
        assert_eq!(
            folders::delete_with_session(&plan, session).await,
            Err(Failure::PreviewChanged)
        );
        post.assert_async().await;
    }
}
