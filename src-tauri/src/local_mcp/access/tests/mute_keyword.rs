use crate::local_mcp::write::{CreateMuteKeyword, MuteScope};

use super::*;

#[test]
fn mute_keyword_create_previews_applies_replays_and_lists() {
    let (_, worker) = organization_worker_with_read_grant("local", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let create = |keyword: &str, scope, change| {
        Operation::CreateMuteKeyword(CreateMuteKeyword {
            keyword: keyword.to_owned(),
            scope,
            change,
        })
    };

    assert_eq!(
        call(create(
            "giveaway",
            MuteScope::Title,
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            },
        )),
        Err(Failure::PreviewRequired)
    );
    let preview = call(create(
        "giveaway",
        MuteScope::Title,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["keyword"], "giveaway");
    assert_eq!(preview["scope"], "title");
    assert_eq!(preview["mute_keywords_to_create"], 1);

    let apply_id = Uuid::new_v4();
    let applied = call(create(
        "giveaway",
        MuteScope::Title,
        mcp_control(apply_id, Some(preview_token(&preview))),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["keyword"], "giveaway");
    assert_eq!(applied["scope"], "title");
    assert_eq!(applied["mute_keywords_created"], 1);
    assert!(applied["mute_keyword_id"].is_string());

    assert_eq!(
        call(create(
            "giveaway",
            MuteScope::Title,
            mcp_control(apply_id, Some(preview_token(&preview))),
        )),
        Ok(applied)
    );

    assert_eq!(
        call(create(
            "GIVEAWAY",
            MuteScope::Title,
            mcp_control(Uuid::new_v4(), None),
        )),
        Err(Failure::InvalidInput)
    );
    let other_scope = call(create(
        "giveaway",
        MuteScope::Body,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(other_scope["scope"], "body");

    let listed = call(Operation::ListMuteKeywords).unwrap();
    let items = listed["mute_keywords"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["keyword"], "giveaway");
    assert_eq!(items[0]["scope"], "title");
    assert_eq!(listed["next_cursor"], Value::Null);
}

#[test]
fn mute_keyword_create_requires_organization_access() {
    let worker = write_worker();
    let client = Uuid::new_v4();
    assert_eq!(
        worker.dispatch(organization_request(
            "a",
            client,
            Operation::CreateMuteKeyword(CreateMuteKeyword {
                keyword: "giveaway".to_owned(),
                scope: MuteScope::Title,
                change: mcp_control(Uuid::new_v4(), None),
            }),
        )),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn mute_keyword_list_requires_local_read_grant_without_inbox_route() {
    let db = manager();
    let conn = db.writer();
    SqliteMuteKeywordRepository::new(conn)
        .create("giveaway", MuteKeywordScope::Title)
        .unwrap();
    join_inbox(conn, "a");
    let (grant, _) = route_scope(conn, "a").unwrap();
    assert!(grant.standalone.is_none());
    assert!(grant.inbox.is_some());
    let request = Request {
        account: Some("a".to_string()),
        operation: Operation::ListMuteKeywords,
        page: Page::default(),
        client_id: Uuid::new_v4(),
    };
    assert_eq!(read(conn, &grant, request), Err(Failure::AccessDenied));
}

#[test]
fn mute_keyword_create_notifies_only_on_successful_apply() {
    let (_, mut worker) = organization_worker("local", false);
    let notified: Arc<Mutex<Vec<String>>> = Arc::default();
    let recorded = notified.clone();
    worker.on_mute_keyword_change = Arc::new(move |account| {
        recorded.lock().unwrap().push(account.to_owned());
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let create = |change| {
        Operation::CreateMuteKeyword(CreateMuteKeyword {
            keyword: "giveaway".to_owned(),
            scope: MuteScope::Title,
            change,
        })
    };

    let preview = call(create(mcp_control(Uuid::new_v4(), None))).unwrap();
    assert!(notified.lock().unwrap().is_empty());

    let apply_id = Uuid::new_v4();
    let applied = call(create(mcp_control(apply_id, Some(preview_token(&preview))))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(notified.lock().unwrap().as_slice(), ["local"]);

    assert_eq!(
        call(create(mcp_control(apply_id, Some(preview_token(&preview))))),
        Ok(applied)
    );
    assert_eq!(notified.lock().unwrap().as_slice(), ["local"]);
}

#[test]
fn mute_keyword_list_uses_read_grant_and_uuid_cursor() {
    let db = manager();
    let conn = db.writer();
    let first = SqliteMuteKeywordRepository::new(conn)
        .create("giveaway", MuteKeywordScope::Title)
        .unwrap();
    let second = SqliteMuteKeywordRepository::new(conn)
        .create("spoiler", MuteKeywordScope::TitleAndBody)
        .unwrap();
    set_read_grant(conn, "a", true).unwrap();
    let (grant, _) = route_scope(conn, "a").unwrap();
    let request = |after: Option<String>, limit: u16| Request {
        account: Some("a".to_string()),
        operation: Operation::ListMuteKeywords,
        page: Page {
            after,
            limit: Some(limit),
        },
        client_id: Uuid::new_v4(),
    };

    let first_page = read(conn, &grant, request(None, 1)).unwrap();
    assert_eq!(first_page["mute_keywords"].as_array().unwrap().len(), 1);
    let cursor = first_page["next_cursor"].as_str().unwrap().to_owned();
    assert!(cursor == first.id || cursor == second.id);
    let second_page = read(conn, &grant, request(Some(cursor), 1)).unwrap();
    assert_eq!(second_page["mute_keywords"].as_array().unwrap().len(), 1);
    assert_eq!(second_page["next_cursor"], Value::Null);

    assert_eq!(
        read(conn, &grant, request(Some("not-a-uuid".into()), 1)),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        read(conn, &grant, request(None, 51)),
        Err(Failure::InvalidInput)
    );
}
