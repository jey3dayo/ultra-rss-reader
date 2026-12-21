use crate::infra::provider::{
    greader::GReaderProvider,
    traits::{Credentials, FeedProvider},
};
use crate::service::sync::freshrss::GReaderSession;

use super::folder_rename::{folder_id, insert_folder};
use super::*;

fn folder_tags() -> Value {
    json!([{"id": "user/-/label/Old", "label": "Old", "type": "folder"}])
}

async fn plan_and_session(
    server: &mockito::ServerGuard,
) -> (folders::RenameFolderPlan, GReaderSession) {
    let (_, worker) = organization_worker("a", false);
    insert_folder(&worker, "old-key", "Old");
    let id = folder_id(&worker, Uuid::new_v4(), "Old");
    let plan = {
        let guard = worker.db.lock().unwrap();
        folders::plan_rename(guard.reader(), "a", &id, "New").unwrap()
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

async fn rename_tag(
    server: &mut mockito::ServerGuard,
    status: usize,
    body: &str,
    hits: usize,
) -> mockito::Mock {
    server
        .mock("POST", "/api/greader.php/reader/api/0/rename-tag")
        .match_header("Authorization", "GoogleLogin auth=tok")
        .match_body(mockito::Matcher::Exact(
            "s=user%2F-%2Flabel%2FOld&dest=user%2F-%2Flabel%2FNew".into(),
        ))
        .with_status(status)
        .with_header("Content-Type", "text/plain")
        .with_body(body)
        .expect(hits)
        .create_async()
        .await
}

#[tokio::test]
async fn remote_rename_sends_rename_tag_for_a_single_folder() {
    let (mut server, _mocks) =
        mock_server(folder_tags(), Some(json!([subscription(Some("Old"))]))).await;
    let post = rename_tag(&mut server, 200, "OK", 1).await;
    let (plan, session) = plan_and_session(&server).await;
    assert_eq!(folders::rename_with_session(&plan, session).await, Ok(()));
    post.assert_async().await;
}

#[tokio::test]
async fn remote_rename_skips_the_post_when_the_server_already_uses_the_new_name() {
    let tags = json!([{"id": "user/-/label/New", "label": "New", "type": "folder"}]);
    let (mut server, _mocks) = mock_server(tags, Some(json!([subscription(Some("New"))]))).await;
    let post = rename_tag(&mut server, 200, "OK", 0).await;
    let (plan, session) = plan_and_session(&server).await;
    assert_eq!(folders::rename_with_session(&plan, session).await, Ok(()));
    post.assert_async().await;

    let tags = json!([{"id": "user/-/label/old", "label": "old", "type": "folder"}]);
    let (mut server, _mocks) = mock_server(tags, Some(json!([subscription(Some("old"))]))).await;
    let post = rename_tag(&mut server, 200, "OK", 0).await;
    let (_, worker) = organization_worker("a", false);
    insert_folder(&worker, "old-key", "Old");
    let id = folder_id(&worker, Uuid::new_v4(), "Old");
    let plan = {
        let guard = worker.db.lock().unwrap();
        folders::plan_rename(guard.reader(), "a", &id, "old").unwrap()
    };
    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("fixture".into()),
            token: Some("fixture".into()),
        })
        .await
        .unwrap();
    let session = GReaderSession::from_provider_for_tests(provider);
    assert_eq!(folders::rename_with_session(&plan, session).await, Ok(()));
    post.assert_async().await;
}

#[tokio::test]
async fn remote_rename_never_posts_for_article_labels_name_mismatch_or_ambiguity() {
    let cases = [
        json!([{"id": "user/-/label/Old", "label": "Old", "type": "tag"}]),
        json!([
            {"id": "user/-/label/Old", "label": "Old", "type": "folder"},
            {"id": "user/-/label/Old", "label": "Old", "type": "tag"}
        ]),
        json!([
            {"id": "user/-/label/Old", "label": "Old", "type": "folder"},
            {"id": "user/-/label/New", "label": "New", "type": "tag"}
        ]),
        json!([
            {"id": "user/-/label/Old", "label": "Old", "type": "folder"},
            {"id": "user/-/label/New", "label": "New", "type": "folder"}
        ]),
        json!([
            {"id": "user/-/label/Old", "label": "Old", "type": "folder"},
            {"id": "user/-/label/Nèw", "label": "Nèw", "type": "tag"}
        ]),
        json!([{"id": "user/-/label/Old", "label": "Old"}]),
        json!([{"id": "user/-/label/Old", "label": "Renamed", "type": "folder"}]),
        json!([]),
        json!([{"id": "user/-/label/New", "label": "New", "type": "tag"}]),
    ];
    for tags in cases {
        let (mut server, _mocks) = mock_server(tags, Some(json!([subscription(None)]))).await;
        let post = rename_tag(&mut server, 200, "OK", 0).await;
        let (plan, session) = plan_and_session(&server).await;
        assert_eq!(
            folders::rename_with_session(&plan, session).await,
            Err(Failure::PreviewChanged)
        );
        post.assert_async().await;
    }
}

#[tokio::test]
async fn remote_rename_does_not_post_on_unreadable_server_state_or_rejection() {
    let tags = folder_tags();
    let (mut server, _mocks) = mock_server(tags.clone(), None).await;
    let post = rename_tag(&mut server, 200, "OK", 0).await;
    let (plan, session) = plan_and_session(&server).await;
    assert_eq!(
        folders::rename_with_session(&plan, session).await,
        Err(Failure::Unavailable)
    );
    post.assert_async().await;

    for (status, body) in [(500, "error"), (200, "not ok")] {
        let (mut server, _mocks) =
            mock_server(tags.clone(), Some(json!([subscription(None)]))).await;
        let post = rename_tag(&mut server, status, body, 1).await;
        let (plan, session) = plan_and_session(&server).await;
        assert_eq!(
            folders::rename_with_session(&plan, session).await,
            Err(Failure::Unavailable)
        );
        post.assert_async().await;
    }
}
