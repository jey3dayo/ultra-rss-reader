use crate::domain::article::Article;
use crate::domain::types::{ArticleId, FeedId};
use crate::infra::db::sqlite_article::SqliteArticleRepository;
use crate::infra::db::sqlite_preference::SqlitePreferenceRepository;
use crate::local_mcp::write::{CreateMuteKeyword, DeleteMuteKeyword, MuteScope, UpdateMuteKeyword};
use crate::repository::article::ArticleMutationRepository;
use crate::repository::preference::PreferenceRepository;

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
        subscription_filter: None,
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

fn seed_mute_keyword(
    call: &impl Fn(Operation) -> Result<Value, Failure>,
    keyword: &str,
    scope: MuteScope,
) -> String {
    let create = |change| {
        Operation::CreateMuteKeyword(CreateMuteKeyword {
            keyword: keyword.to_owned(),
            scope,
            change,
        })
    };
    let preview = call(create(mcp_control(Uuid::new_v4(), None))).unwrap();
    let applied = call(create(mcp_control(
        Uuid::new_v4(),
        Some(preview_token(&preview)),
    )))
    .unwrap();
    applied["mute_keyword_id"].as_str().unwrap().to_owned()
}

#[test]
fn mute_keyword_update_previews_applies_replays_and_lists() {
    let (_, worker) = organization_worker_with_read_grant("local", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let first = seed_mute_keyword(&call, "giveaway", MuteScope::Title);
    seed_mute_keyword(&call, "giveaway", MuteScope::Body);
    let update = |id: &str, scope, change| {
        Operation::UpdateMuteKeyword(UpdateMuteKeyword {
            mute_keyword_id: id.to_owned(),
            scope,
            change,
        })
    };

    assert_eq!(
        call(update(
            &first,
            MuteScope::Body,
            mcp_control(Uuid::new_v4(), None),
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(update(
            &Uuid::new_v4().to_string(),
            MuteScope::Body,
            mcp_control(Uuid::new_v4(), None),
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(update(
            &first,
            MuteScope::TitleAndBody,
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            },
        )),
        Err(Failure::PreviewRequired)
    );
    let preview = call(update(
        &first,
        MuteScope::TitleAndBody,
        mcp_control(Uuid::new_v4(), None),
    ))
    .unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["mute_keyword_id"], first);
    assert_eq!(preview["keyword"], "giveaway");
    assert_eq!(preview["previous_scope"], "title");
    assert_eq!(preview["scope"], "title_and_body");
    assert_eq!(preview["mute_keywords_to_update"], 1);

    let apply_id = Uuid::new_v4();
    let applied = call(update(
        &first,
        MuteScope::TitleAndBody,
        mcp_control(apply_id, Some(preview_token(&preview))),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["mute_keyword_id"], first);
    assert_eq!(applied["scope"], "title_and_body");
    assert_eq!(applied["mute_keywords_updated"], 1);

    assert_eq!(
        call(update(
            &first,
            MuteScope::TitleAndBody,
            mcp_control(apply_id, Some(preview_token(&preview))),
        )),
        Ok(applied)
    );

    let listed = call(Operation::ListMuteKeywords).unwrap();
    let items = listed["mute_keywords"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    let updated = items.iter().find(|item| item["id"] == first).unwrap();
    assert_eq!(updated["scope"], "title_and_body");
}

#[test]
fn mute_keyword_delete_previews_applies_replays_and_lists() {
    let (_, worker) = organization_worker_with_read_grant("local", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let id = seed_mute_keyword(&call, "giveaway", MuteScope::Title);
    let delete = |id: &str, change| {
        Operation::DeleteMuteKeyword(DeleteMuteKeyword {
            mute_keyword_id: id.to_owned(),
            change,
        })
    };

    assert_eq!(
        call(delete(
            &id,
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            },
        )),
        Err(Failure::PreviewRequired)
    );
    assert_eq!(
        call(delete(
            &Uuid::new_v4().to_string(),
            mcp_control(Uuid::new_v4(), None),
        )),
        Err(Failure::InvalidInput)
    );
    let preview = call(delete(&id, mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["mute_keyword_id"], id);
    assert_eq!(preview["keyword"], "giveaway");
    assert_eq!(preview["scope"], "title");
    assert_eq!(preview["mute_keywords_to_delete"], 1);

    let apply_id = Uuid::new_v4();
    let applied = call(delete(
        &id,
        mcp_control(apply_id, Some(preview_token(&preview))),
    ))
    .unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["mute_keyword_id"], id);
    assert_eq!(applied["mute_keywords_deleted"], 1);

    assert_eq!(
        call(delete(
            &id,
            mcp_control(apply_id, Some(preview_token(&preview))),
        )),
        Ok(applied)
    );

    let listed = call(Operation::ListMuteKeywords).unwrap();
    assert_eq!(listed["mute_keywords"].as_array().unwrap().len(), 0);
}

#[test]
fn mute_keyword_update_and_delete_require_organization_access() {
    let worker = write_worker();
    let client = Uuid::new_v4();
    assert_eq!(
        worker.dispatch(organization_request(
            "a",
            client,
            Operation::UpdateMuteKeyword(UpdateMuteKeyword {
                mute_keyword_id: Uuid::new_v4().to_string(),
                scope: MuteScope::Body,
                change: mcp_control(Uuid::new_v4(), None),
            }),
        )),
        Err(Failure::AccessDenied)
    );
    assert_eq!(
        worker.dispatch(organization_request(
            "a",
            client,
            Operation::DeleteMuteKeyword(DeleteMuteKeyword {
                mute_keyword_id: Uuid::new_v4().to_string(),
                change: mcp_control(Uuid::new_v4(), None),
            }),
        )),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn mute_keyword_update_and_delete_notify_only_on_successful_apply() {
    let (_, mut worker) = organization_worker("local", false);
    let notified: Arc<Mutex<Vec<String>>> = Arc::default();
    let recorded = notified.clone();
    worker.on_mute_keyword_change = Arc::new(move |account| {
        recorded.lock().unwrap().push(account.to_owned());
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let id = seed_mute_keyword(&call, "giveaway", MuteScope::Title);
    assert_eq!(notified.lock().unwrap().as_slice(), ["local"]);
    notified.lock().unwrap().clear();

    let update = |scope, change| {
        Operation::UpdateMuteKeyword(UpdateMuteKeyword {
            mute_keyword_id: id.clone(),
            scope,
            change,
        })
    };
    let preview = call(update(MuteScope::Body, mcp_control(Uuid::new_v4(), None))).unwrap();
    assert!(notified.lock().unwrap().is_empty());
    let apply_id = Uuid::new_v4();
    call(update(
        MuteScope::Body,
        mcp_control(apply_id, Some(preview_token(&preview))),
    ))
    .unwrap();
    assert_eq!(notified.lock().unwrap().as_slice(), ["local"]);
    notified.lock().unwrap().clear();

    let delete = |change| {
        Operation::DeleteMuteKeyword(DeleteMuteKeyword {
            mute_keyword_id: id.clone(),
            change,
        })
    };
    let preview = call(delete(mcp_control(Uuid::new_v4(), None))).unwrap();
    assert!(notified.lock().unwrap().is_empty());
    call(delete(mcp_control(
        Uuid::new_v4(),
        Some(preview_token(&preview)),
    )))
    .unwrap();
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
        subscription_filter: None,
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

fn insert_unread_article(conn: &Connection, feed_id: &str, title: &str) -> String {
    let article = Article {
        id: ArticleId(Uuid::new_v4().to_string()),
        feed_id: FeedId(feed_id.to_owned()),
        remote_id: None,
        title: title.to_owned(),
        content_raw: "raw".to_owned(),
        content_sanitized: "sanitized".to_owned(),
        sanitizer_version: 1,
        summary: None,
        url: None,
        author: None,
        published_at: chrono::Utc::now(),
        thumbnail: None,
        is_read: false,
        is_starred: false,
        fetched_at: chrono::Utc::now(),
    };
    SqliteArticleRepository::new(conn)
        .upsert(std::slice::from_ref(&article))
        .unwrap();
    article.id.0
}

fn article_is_read(conn: &Connection, article_id: &str) -> bool {
    conn.query_row(
        "SELECT is_read FROM articles WHERE id = ?1",
        params![article_id],
        |row| row.get(0),
    )
    .unwrap()
}

#[test]
fn mute_keyword_update_honors_mute_auto_mark_read_for_newly_matching_articles() {
    let (_, worker) = organization_worker_with_read_grant("local", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let id = seed_mute_keyword(&call, "giveaway", MuteScope::Body);

    let update = |scope, change| {
        Operation::UpdateMuteKeyword(UpdateMuteKeyword {
            mute_keyword_id: id.clone(),
            scope,
            change,
        })
    };
    let apply_update = |scope| {
        let preview = call(update(scope, mcp_control(Uuid::new_v4(), None))).unwrap();
        call(update(
            scope,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview))),
        ))
        .unwrap()
    };

    let first_article = {
        let guard = worker.db.lock().unwrap();
        let article_id =
            insert_unread_article(guard.writer(), "local-feed", "Giveaway announcement");
        SqlitePreferenceRepository::new(guard.writer())
            .set("selected_account_id", "local")
            .unwrap();
        SqlitePreferenceRepository::new(guard.writer())
            .set("mute_auto_mark_read", "true")
            .unwrap();
        article_id
    };

    let applied = apply_update(MuteScope::Title);
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["scope"], "title");
    assert!(article_is_read(
        worker.db.lock().unwrap().reader(),
        &first_article
    ));

    let second_article = {
        let guard = worker.db.lock().unwrap();
        let article_id = insert_unread_article(guard.writer(), "local-feed", "Giveaway again");
        SqlitePreferenceRepository::new(guard.writer())
            .set("mute_auto_mark_read", "false")
            .unwrap();
        article_id
    };

    let applied = apply_update(MuteScope::TitleAndBody);
    assert_eq!(applied["status"], "applied_to_this_device");
    assert!(!article_is_read(
        worker.db.lock().unwrap().reader(),
        &second_article
    ));
}

#[test]
fn mute_keyword_update_marks_only_the_authorized_account_and_skips_unchanged_scope() {
    let (_, worker) = organization_worker_with_read_grant("local", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let id = seed_mute_keyword(&call, "giveaway", MuteScope::Body);

    let update = |scope, change| {
        Operation::UpdateMuteKeyword(UpdateMuteKeyword {
            mute_keyword_id: id.clone(),
            scope,
            change,
        })
    };
    let apply_update = |scope| {
        let preview = call(update(scope, mcp_control(Uuid::new_v4(), None))).unwrap();
        call(update(
            scope,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview))),
        ))
        .unwrap()
    };

    let (authorized_article, selected_article) = {
        let guard = worker.db.lock().unwrap();
        let authorized =
            insert_unread_article(guard.writer(), "local-feed", "Giveaway announcement");
        let selected = insert_unread_article(guard.writer(), "a-1", "Giveaway announcement");
        SqlitePreferenceRepository::new(guard.writer())
            .set("selected_account_id", "a")
            .unwrap();
        SqlitePreferenceRepository::new(guard.writer())
            .set("mute_auto_mark_read", "true")
            .unwrap();
        (authorized, selected)
    };

    let applied = apply_update(MuteScope::Title);
    assert_eq!(applied["status"], "applied_to_this_device");
    assert!(article_is_read(
        worker.db.lock().unwrap().reader(),
        &authorized_article
    ));
    assert!(!article_is_read(
        worker.db.lock().unwrap().reader(),
        &selected_article
    ));

    let noop_article = {
        let guard = worker.db.lock().unwrap();
        insert_unread_article(guard.writer(), "local-feed", "Giveaway again")
    };
    let applied = apply_update(MuteScope::Title);
    assert_eq!(applied["status"], "applied_to_this_device");
    assert!(!article_is_read(
        worker.db.lock().unwrap().reader(),
        &noop_article
    ));
}
