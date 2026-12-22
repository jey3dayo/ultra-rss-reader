use std::sync::atomic::{AtomicUsize, Ordering};

use crate::infra::provider::{
    greader::GReaderProvider,
    traits::{Credentials, FeedProvider},
};
use crate::local_mcp::write::{Create, MoveSubscriptionsToFolder};
use crate::service::sync::freshrss::GReaderSession;

use super::*;

#[tokio::test]
async fn freshrss_bulk_move_into_created_folder_blocks_partial_bad_targets_and_recovers_partial_post_failure(
) {
    let mut server = mockito::Server::new_async().await;
    let server_url = server.url();
    let authorized = "GoogleLogin auth=tok";

    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("bulk_organization.db");
    let db = Arc::new(Mutex::new(populated_manager(
        DbManager::new(&path).unwrap(),
    )));
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "UPDATE accounts SET server_url=?1 WHERE id='a'",
            [&server_url],
        )
        .unwrap();

    let notifications = Arc::new(AtomicUsize::new(0));
    let access = Access::default();
    access.set_organization_grant(&db, "a", true).unwrap();
    let executor: TestRemoteMove = Arc::new({
        let server_url = server_url.clone();
        move |plans, pending, persist| {
            let runtime = Handle::current();
            let action = runtime.block_on(async {
                let mut provider = GReaderProvider::for_freshrss(&server_url);
                provider
                    .authenticate(&Credentials {
                        password: Some("fixture".into()),
                        token: Some("fixture".into()),
                    })
                    .await
                    .expect("mock FreshRSS authentication");
                folders::prepare_with_session(
                    plans,
                    pending,
                    GReaderSession::from_provider_for_tests(provider),
                )
                .await
            })?;
            persist()?;
            runtime.block_on(action.send())
        }
    });
    let build_state = || {
        let notifications = notifications.clone();
        let scopes = eligible_scopes(db.lock().unwrap().reader()).unwrap();
        let mut state = refresh_routes(
            db.clone(),
            Arc::default(),
            access.organization_gate.clone(),
            Arc::new(|_| {}),
            Arc::new(move |account| {
                assert_eq!(account, "a");
                notifications.fetch_add(1, Ordering::Relaxed);
            }),
            Arc::new(|_| {}),
            Arc::new(|_| {}),
            scopes,
            BTreeMap::new(),
        )
        .unwrap()
        .remove("a")
        .unwrap();
        state.remote_move = Some(executor.clone());
        state
    };

    let state = build_state();
    let actor = Uuid::new_v4();
    let create_preview = state
        .dispatch(organization_request(
            "a",
            actor,
            Operation::CreateFolder(Create {
                name: "Gadget".into(),
                change: mcp_control(Uuid::new_v4(), None),
            }),
        ))
        .unwrap();
    let created = state
        .dispatch(organization_request(
            "a",
            actor,
            Operation::CreateFolder(Create {
                name: "Gadget".into(),
                change: mcp_control(Uuid::new_v4(), Some(preview_token(&create_preview))),
            }),
        ))
        .unwrap();
    let gadget_id = created["folder_id"].as_str().unwrap().to_owned();
    assert_eq!(notifications.load(Ordering::Relaxed), 1);

    let ids = inbox::local_subscription_ids(db.lock().unwrap().reader(), "a").unwrap();
    let sub_1 = ids["a-1"].clone();
    let sub_2 = ids["a-2"].clone();

    assert_eq!(
        state.dispatch(organization_request(
            "a",
            actor,
            Operation::MoveSubscriptionsToFolder(MoveSubscriptionsToFolder {
                subscription_ids: vec![sub_1.clone(), "f".repeat(64)],
                folder_id: gadget_id.clone(),
                change: mcp_control(Uuid::new_v4(), None),
            }),
        )),
        Err(Failure::InvalidInput)
    );

    let target_ids = vec![sub_1.clone(), sub_2.clone()];
    let move_preview = state
        .dispatch(organization_request(
            "a",
            actor,
            Operation::MoveSubscriptionsToFolder(MoveSubscriptionsToFolder {
                subscription_ids: target_ids.clone(),
                folder_id: gadget_id.clone(),
                change: mcp_control(Uuid::new_v4(), None),
            }),
        ))
        .unwrap();
    assert_eq!(move_preview["subscriptions_to_move"], 2);
    assert_eq!(move_preview["destination_folder"]["name"], "Gadget");

    let apply_id = Uuid::new_v4();
    let token = preview_token(&move_preview);
    let apply_req = |recipient| {
        organization_request(
            "a",
            recipient,
            Operation::MoveSubscriptionsToFolder(MoveSubscriptionsToFolder {
                subscription_ids: target_ids.clone(),
                folder_id: gadget_id.clone(),
                change: mcp_control(apply_id, Some(token)),
            }),
        )
    };

    let (first_feed_remote, second_feed_remote) = if sub_1 < sub_2 {
        ("feed%2F7", "feed%2F8")
    } else {
        ("feed%2F8", "feed%2F7")
    };
    let first_feed_plain = first_feed_remote.replace("%2F", "/");

    let auth_first = server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_body("Auth=tok\n")
        .expect(1)
        .create_async()
        .await;
    let empty_remote_folders = server
        .mock("GET", "/api/greader.php/reader/api/0/tag/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
        .match_header("Authorization", authorized)
        .with_body(json!({"tags": []}).to_string())
        .expect(1)
        .create_async()
        .await;
    let initial_subs = server
        .mock("GET", "/api/greader.php/reader/api/0/subscription/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
        .match_header("Authorization", authorized)
        .with_body(
            json!({"subscriptions": [
                {"id": "feed/7", "url": "https://example.test/feeds/a-1.xml", "title": "A1", "categories": []},
                {"id": "feed/8", "url": "https://example.test/feeds/a-2.xml", "title": "A2", "categories": []}
            ]})
            .to_string(),
        )
        .expect(1)
        .create_async()
        .await;
    let edit_first_ok = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_header("Authorization", authorized)
        .match_body(mockito::Matcher::Regex(format!(
            "(^|&)s={first_feed_remote}(&|$)"
        )))
        .with_status(200)
        .with_body("OK")
        .expect(1)
        .create_async()
        .await;
    let edit_second_fail = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_header("Authorization", authorized)
        .match_body(mockito::Matcher::Regex(format!(
            "(^|&)s={second_feed_remote}(&|$)"
        )))
        .with_status(500)
        .expect(1)
        .create_async()
        .await;

    let first_attempt = {
        let req = apply_req(actor);
        let worker = state.clone();
        tokio::task::spawn_blocking(move || worker.dispatch(req))
            .await
            .unwrap()
    };
    assert_eq!(first_attempt, Err(Failure::Unavailable));
    auth_first.assert_async().await;
    empty_remote_folders.assert_async().await;
    initial_subs.assert_async().await;
    edit_first_ok.assert_async().await;
    edit_second_fail.assert_async().await;

    {
        let guard = db.lock().unwrap();
        let moved_locally: i64 = guard
            .reader()
            .query_row(
                "SELECT count(*) FROM feeds WHERE account_id='a' AND folder_id IS NOT NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let pending_rows: i64 = guard
            .reader()
            .query_row(
                "SELECT count(*) FROM local_mcp_pending_folder_moves WHERE request_id=?1",
                [apply_id.to_string()],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(moved_locally, 0);
        assert_eq!(pending_rows, 1);
    }
    assert_eq!(notifications.load(Ordering::Relaxed), 1);

    server.reset();
    let auth_retry = server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_body("Auth=tok\n")
        .expect(1)
        .create_async()
        .await;
    let created_remote_folder = server
        .mock("GET", "/api/greader.php/reader/api/0/tag/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
        .match_header("Authorization", authorized)
        .with_body(json!({"tags": [{"id": "user/-/label/Gadget"}]}).to_string())
        .expect(1)
        .create_async()
        .await;
    let cat_for = |remote_id: &str| {
        if remote_id == first_feed_plain {
            json!([{"id": "user/-/label/Gadget", "label": "Gadget"}])
        } else {
            json!([])
        }
    };
    let partial_subs = server
        .mock("GET", "/api/greader.php/reader/api/0/subscription/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
        .match_header("Authorization", authorized)
        .with_body(
            json!({"subscriptions": [
                {"id": "feed/7", "url": "https://example.test/feeds/a-1.xml", "title": "A1", "categories": cat_for("feed/7")},
                {"id": "feed/8", "url": "https://example.test/feeds/a-2.xml", "title": "A2", "categories": cat_for("feed/8")}
            ]})
            .to_string(),
        )
        .expect(1)
        .create_async()
        .await;
    let no_repost_first = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_body(mockito::Matcher::Regex(format!(
            "(^|&)s={first_feed_remote}(&|$)"
        )))
        .expect(0)
        .create_async()
        .await;
    let retry_second_ok = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_header("Authorization", authorized)
        .match_body(mockito::Matcher::AllOf(vec![
            mockito::Matcher::Regex(format!("(^|&)s={second_feed_remote}(&|$)")),
            mockito::Matcher::Regex("(^|&)a=user%2F-%2Flabel%2FGadget(&|$)".into()),
        ]))
        .with_status(200)
        .with_body("OK")
        .expect(1)
        .create_async()
        .await;

    let restarted = build_state();
    let recovered = {
        let req = apply_req(Uuid::new_v4());
        let worker = restarted.clone();
        tokio::task::spawn_blocking(move || worker.dispatch(req))
            .await
            .unwrap()
            .unwrap()
    };
    assert_eq!(recovered["status"], "applied_to_this_device");
    assert_eq!(recovered["subscriptions_moved"], 2);
    auth_retry.assert_async().await;
    created_remote_folder.assert_async().await;
    partial_subs.assert_async().await;
    no_repost_first.assert_async().await;
    retry_second_ok.assert_async().await;
    assert_eq!(notifications.load(Ordering::Relaxed), 2);

    assert_eq!(restarted.dispatch(apply_req(Uuid::new_v4())), Ok(recovered));
    let listed = restarted.dispatch(subscriptions(None, 50)).unwrap();
    for item in listed["subscriptions"].as_array().unwrap() {
        assert_eq!(item["folder"], "Gadget");
        assert_eq!(item["folder_id"], gadget_id);
    }
}
