use serde_json::Value;
use uuid::Uuid;

use super::*;
use crate::domain::mute_keyword::MuteKeywordScope;
use crate::domain::types::{AccountId, FeedId};
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
use crate::infra::db::sqlite_mute_keyword::SqliteMuteKeywordRepository;
use crate::infra::db::test_fixtures::{AccountFixture, ArticleFixture, FeedFixture};
use crate::local_mcp::protocol::Page;
use crate::repository::mute_keyword::MuteKeywordRepository;

fn manager() -> DbManager {
    populated_manager(DbManager::new_in_memory().unwrap())
}

fn populated_manager(manager: DbManager) -> DbManager {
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

fn join_inbox(conn: &Connection, account: &str) {
    let tx = conn.unchecked_transaction().unwrap();
    daily::join(&tx, account, "/mock").unwrap();
    let channel = daily::channel(&tx, account).unwrap().unwrap();
    inbox::configure(&tx, &channel, true).unwrap();
    tx.commit().unwrap();
}

fn enable(conn: &Connection, account: &str) -> RouteScope {
    join_inbox(conn, account);
    route_scope(conn, account).unwrap().0
}

fn subscriptions(after: Option<String>, limit: u16) -> Request {
    Request {
        account: Some("a".to_string()),
        operation: Operation::ListSubscriptions,
        page: Page {
            after,
            limit: Some(limit),
        },
        subscription_filter: None,
        client_id: Uuid::new_v4(),
    }
}

#[test]
fn read_scope_is_off_by_default_and_invalidates_on_inbox_replacement() {
    let db = Mutex::new(manager());
    let access = Access::default();
    assert!(matches!(
        access.snapshot(&db, "local").unwrap().read,
        Status::Disabled
    ));
    assert!(matches!(
        access.snapshot(&db, "a").unwrap().read,
        Status::Disabled
    ));
    let grant = enable(db.lock().unwrap().writer(), "a");
    assert!(matches!(
        access.snapshot(&db, "a").unwrap().read,
        Status::Unavailable
    ));
    assert!(matches!(
        access.snapshot(&db, "b").unwrap().read,
        Status::Disabled
    ));

    let guard = db.lock().unwrap();
    let conn = guard.writer();
    let channel = daily::channel(conn, "a").unwrap().unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, false).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, true).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
}

#[tokio::test]
async fn standalone_grant_reads_local_account_without_inbox_and_never_authorizes_write() {
    let db = manager();
    let conn = db.writer();
    FeedFixture::new(&AccountId("local".into()), "local-feed").insert(conn);
    let repo = SqliteFeedTagRepository::new(conn, "local").unwrap();
    let label = repo.create("Local label").unwrap();
    conn.execute(
        "INSERT INTO feed_tag_links (account_id, feed_id, tag_id) VALUES ('local', 'local-feed', ?1)",
        [&label.id],
    ).unwrap();

    set_read_grant(conn, "local", true).unwrap();
    let (scope, _) = route_scope(conn, "local").unwrap();
    assert!(scope.inbox.is_none());
    let state = WorkerState {
        db: Arc::new(Mutex::new(db)),
        scope,
        writes: Arc::default(),
        replies_enabled: Arc::new(RwLock::new(true)),
        on_label_change: Arc::new(|_| {}),
        on_folder_change: Arc::new(|_| {}),
        on_unsubscribe_change: Arc::new(|_| {}),
        on_mute_keyword_change: Arc::new(|_| {}),
        syncing: Arc::default(),
        organization_writes: Arc::default(),
        remote_move: None,
        remote_delete: None,
        remote_rename: None,
        remote_subscription_rename: None,
        remote_unsubscribe: None,
        organization_gate: Arc::default(),
    };
    let server_key = Credential::new();
    let client_key = serde_json::from_value(serde_json::to_value(&server_key).unwrap()).unwrap();
    let endpoint = server_key.endpoint;
    let listener = Listener::bind(endpoint).unwrap();
    let (_routes, current) = watch::channel(BTreeMap::from([("local".to_string(), state.clone())]));
    let worker = tokio::spawn(serve(
        listener,
        server_key,
        current,
        Arc::new(Semaphore::new(1)),
    ));
    let call = |request| async {
        let mut stream = super::super::transport::connect(endpoint).await.unwrap();
        tokio::time::timeout(TIMEOUT, protocol::call(&mut stream, &client_key, request))
            .await
            .unwrap()
            .unwrap()
    };
    let local_request = |operation| Request {
        account: Some("local".into()),
        operation,
        page: Page::default(),
        subscription_filter: None,
        client_id: Uuid::new_v4(),
    };
    let subscriptions = call(local_request(Operation::ListSubscriptions))
        .await
        .unwrap();
    assert_eq!(subscriptions["subscriptions"].as_array().unwrap().len(), 1);
    assert_eq!(
        subscriptions["subscriptions"][0]["label_ids"],
        json!([label.id])
    );
    assert_ne!(subscriptions["subscriptions"][0]["id"], "local-feed");
    let labels = call(local_request(Operation::ListLabels)).await.unwrap();
    assert_eq!(
        labels["labels"],
        json!([{"id": label.id, "name": "Local label"}])
    );

    let create = create_label("Denied", Uuid::new_v4(), None, Uuid::new_v4());
    assert_eq!(
        call(local_request(create.operation)).await,
        Err(Failure::AccessDenied),
    );

    {
        let db = state.db.lock().unwrap();
        set_read_grant(db.writer(), "local", false).unwrap();
        set_read_grant(db.writer(), "local", true).unwrap();
    }
    assert_eq!(
        call(local_request(Operation::ListLabels)).await,
        Err(Failure::AccessDenied)
    );
    worker.abort();
}

#[test]
fn standalone_grant_survives_sync_change_and_is_revoked_by_account_identity_change() {
    let db = manager();
    let conn = db.writer();
    set_read_grant(conn, "a", true).unwrap();
    join_inbox(conn, "a");
    let (before, _) = route_scope(conn, "a").unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    daily::change_folder(&tx, "a", "/new-folder").unwrap();
    tx.commit().unwrap();

    let (after, _) = route_scope(conn, "a").unwrap();
    assert_eq!(before.standalone, after.standalone);
    assert!(after.inbox.is_none());
    assert!(read(conn, &after, subscriptions(None, 1)).is_ok());

    conn.execute("UPDATE accounts SET username='other' WHERE id='a'", [])
        .unwrap();
    conn.execute("UPDATE accounts SET username='a' WHERE id='a'", [])
        .unwrap();
    assert!(route_scope(conn, "a").unwrap().0.standalone.is_none());
    assert_eq!(
        read(conn, &after, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );

    set_read_grant(conn, "a", true).unwrap();
    conn.execute("DELETE FROM accounts WHERE id='a'", [])
        .unwrap();
    assert!(!eligible_scopes(conn).unwrap().contains_key("a"));
    assert_eq!(set_read_grant(conn, "a", true), Err(Failure::AccessDenied));
}

#[test]
fn a_failed_grant_lookup_returns_an_error() {
    let db = Mutex::new(manager());
    join_inbox(db.lock().unwrap().writer(), "a");
    db.lock()
        .unwrap()
        .writer()
        .execute("ALTER TABLE feed_tag_inbox RENAME TO unavailable_inbox", [])
        .unwrap();
    assert!(matches!(
        Access::default().snapshot(&db, "a"),
        Err(Failure::Unavailable)
    ));
}

#[test]
fn default_route_requires_one_enabled_intake_and_explicit_routes_never_fall_back() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    assert!(request_scope(conn, &grant, None).is_ok());
    enable(conn, "b");
    assert!(matches!(
        request_scope(conn, &grant, None),
        Err(Failure::AccessDenied)
    ));
    assert!(request_scope(conn, &grant, Some("a")).is_ok());
    assert!(matches!(
        request_scope(conn, &grant, Some("b")),
        Err(Failure::AccessDenied)
    ));
}

#[test]
fn authenticated_readers_get_bounded_metadata_without_urls_or_other_accounts() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    join_inbox(conn, "b");
    conn.execute(
        "UPDATE feeds SET title='https://name:synthetic-secret@example.test/' WHERE id='a-1'",
        [],
    )
    .unwrap();

    let query = subscriptions(None, 1);
    assert!(read(conn, &grant, query).is_ok());
    assert_eq!(
        read(conn, &grant, subscriptions(None, 51)),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        read(conn, &grant, subscriptions(Some("other-account".into()), 1)),
        Err(Failure::InvalidInput)
    );

    let first = read(conn, &grant, subscriptions(None, 1)).unwrap();
    let cursor = first["next_cursor"].as_str().unwrap().to_owned();
    let second = read(conn, &grant, subscriptions(Some(cursor.clone()), 1)).unwrap();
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
            account: Some("a".to_string()),
            operation: Operation::ListLabels,
            page: Page::default(),
            subscription_filter: None,
            client_id: Uuid::new_v4(),
        },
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

fn subscription_filter_fixture() -> (DbManager, RouteScope, String, String, String, String) {
    let db = manager();
    let conn = db.writer();
    FeedFixture::new(&AccountId("a".into()), "a-3")
        .remote_id("feed/9")
        .insert(conn);
    conn.execute_batch(
        "INSERT INTO folders (id, account_id, name, remote_id) VALUES
            ('folder-1', 'a', 'Folder One', 'remote-1'),
            ('folder-2', 'a', 'Folder Two', 'remote-2');
         UPDATE feeds SET folder_id='folder-1' WHERE id='a-1';
         UPDATE feeds SET folder_id='folder-2' WHERE id IN ('a-2', 'a-3');",
    )
    .unwrap();
    let labels = SqliteFeedTagRepository::new(conn, "a").unwrap();
    let label_one = labels.create("Filter One").unwrap().id;
    let label_two = labels.create("Filter Two").unwrap().id;
    conn.execute(
        "INSERT INTO feed_tag_links (account_id, feed_id, tag_id) VALUES
            ('a', 'a-1', ?1), ('a', 'a-2', ?1), ('a', 'a-2', ?2), ('a', 'a-3', ?2)",
        rusqlite::params![label_one, label_two],
    )
    .unwrap();
    let folders = folders::list(conn, "a").unwrap();
    let folder_one = folders
        .iter()
        .find(|folder| folder.name == "Folder One")
        .unwrap()
        .id
        .clone();
    let folder_two = folders
        .iter()
        .find(|folder| folder.name == "Folder Two")
        .unwrap()
        .id
        .clone();
    set_read_grant(conn, "a", true).unwrap();
    let (grant, _) = route_scope(conn, "a").unwrap();
    (db, grant, folder_one, folder_two, label_one, label_two)
}

fn filtered_request(
    after: Option<String>,
    limit: u16,
    folder_id: Option<String>,
    label_id: Option<String>,
) -> Request {
    let mut request = subscriptions(after, limit);
    request.subscription_filter = Some(crate::local_mcp::protocol::SubscriptionFilter {
        folder_id,
        label_id,
    });
    request
}

#[test]
fn subscription_filters_by_folder_label_and_both_with_and() {
    let (db, grant, folder_one, folder_two, label_one, label_two) = subscription_filter_fixture();
    let conn = db.writer();

    let by_folder = read(
        conn,
        &grant,
        filtered_request(None, 50, Some(folder_two.clone()), None),
    )
    .unwrap();
    assert_eq!(by_folder["subscriptions"].as_array().unwrap().len(), 2);
    assert!(by_folder["subscriptions"]
        .as_array()
        .unwrap()
        .iter()
        .all(|item| item["folder_id"] == folder_two));

    let by_label = read(
        conn,
        &grant,
        filtered_request(None, 50, None, Some(label_one.clone())),
    )
    .unwrap();
    assert_eq!(by_label["subscriptions"].as_array().unwrap().len(), 2);
    assert!(by_label["subscriptions"]
        .as_array()
        .unwrap()
        .iter()
        .all(|item| item["label_ids"]
            .as_array()
            .unwrap()
            .iter()
            .any(|id| *id == json!(label_one))));

    let both = read(
        conn,
        &grant,
        filtered_request(None, 50, Some(folder_two.clone()), Some(label_one.clone())),
    )
    .unwrap();
    assert_eq!(both["subscriptions"].as_array().unwrap().len(), 1);
    assert_eq!(both["subscriptions"][0]["folder_id"], folder_two);
    assert!(both["subscriptions"][0]["label_ids"]
        .as_array()
        .unwrap()
        .iter()
        .any(|id| *id == json!(label_one)));

    let unfiltered = read(conn, &grant, subscriptions(None, 50)).unwrap();
    assert_eq!(unfiltered["subscriptions"].as_array().unwrap().len(), 3);

    let empty_filter = read(conn, &grant, filtered_request(None, 50, None, None)).unwrap();
    assert_eq!(empty_filter["subscriptions"].as_array().unwrap().len(), 3);

    let unknown_folder = read(
        conn,
        &grant,
        filtered_request(None, 50, Some("unknown".into()), None),
    )
    .unwrap();
    assert_eq!(
        unknown_folder,
        json!({"subscriptions": [], "next_cursor": null})
    );
    let unknown_label = read(
        conn,
        &grant,
        filtered_request(None, 50, None, Some("unknown".into())),
    )
    .unwrap();
    assert_eq!(
        unknown_label,
        json!({"subscriptions": [], "next_cursor": null})
    );

    let text = format!("{by_folder}{by_label}{both}{unfiltered}{empty_filter}");
    for absent in ["http", "example.test", "synthetic-secret", "feed/"] {
        assert!(!text.contains(absent), "filtered response leaked {absent}");
    }
    let _ = (folder_one, label_two);
}

#[test]
fn subscription_filter_applies_before_pagination() {
    let (db, grant, _, folder_two, _, _) = subscription_filter_fixture();
    let conn = db.writer();

    let first = read(
        conn,
        &grant,
        filtered_request(None, 1, Some(folder_two.clone()), None),
    )
    .unwrap();
    assert_eq!(first["subscriptions"].as_array().unwrap().len(), 1);
    assert_eq!(first["subscriptions"][0]["folder_id"], folder_two);
    let cursor = first["next_cursor"].as_str().unwrap().to_owned();
    assert_eq!(cursor, first["subscriptions"][0]["id"]);

    let second = read(
        conn,
        &grant,
        filtered_request(Some(cursor), 1, Some(folder_two.clone()), None),
    )
    .unwrap();
    assert_eq!(second["subscriptions"].as_array().unwrap().len(), 1);
    assert_eq!(second["subscriptions"][0]["folder_id"], folder_two);
    assert_ne!(
        second["subscriptions"][0]["id"],
        first["subscriptions"][0]["id"]
    );
    assert_eq!(second["next_cursor"], Value::Null);
}

#[test]
fn list_subscriptions_reports_unread_count_per_subscription() {
    let db = manager();
    let grant = enable(db.writer(), "a");
    let conn = db.writer();
    ArticleFixture::new(&FeedId("a-1".into()), "u-1").insert(conn);
    ArticleFixture::new(&FeedId("a-1".into()), "u-2").insert(conn);
    ArticleFixture::new(&FeedId("a-1".into()), "r-1")
        .read()
        .insert(conn);
    ArticleFixture::new(&FeedId("a-2".into()), "u-3").insert(conn);
    ArticleFixture::new(&FeedId("b-1".into()), "u-4").insert(conn);

    let ids = inbox::local_subscription_ids(conn, "a").unwrap();
    let result = read(conn, &grant, subscriptions(None, 50)).unwrap();
    let items = result["subscriptions"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    let by_id: std::collections::HashMap<&str, &Value> = items
        .iter()
        .map(|item| (item["id"].as_str().unwrap(), item))
        .collect();
    assert_eq!(by_id[ids["a-1"].as_str()]["unread_count"], json!(2));
    assert_eq!(by_id[ids["a-2"].as_str()]["unread_count"], json!(1));
    assert!(
        ids.get("b-1").is_none(),
        "other account feed leaked into account a ids"
    );
    assert_eq!(
        items
            .iter()
            .filter(|item| item["unread_count"] == json!(2))
            .count(),
        1
    );
}

#[test]
fn list_subscriptions_unread_count_excludes_muted_articles() {
    let db = manager();
    let grant = enable(db.writer(), "a");
    let conn = db.writer();
    SqliteMuteKeywordRepository::new(conn)
        .create("giveaway", MuteKeywordScope::Title)
        .unwrap();
    ArticleFixture::new(&FeedId("a-1".into()), "muted-unread").insert(conn);
    conn.execute(
        "UPDATE articles SET title='Giveaway post' WHERE id='muted-unread'",
        [],
    )
    .unwrap();
    ArticleFixture::new(&FeedId("a-1".into()), "plain-unread").insert(conn);

    let ids = inbox::local_subscription_ids(conn, "a").unwrap();
    let result = read(conn, &grant, subscriptions(None, 50)).unwrap();
    let item = result["subscriptions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == json!(ids["a-1"]))
        .unwrap();
    assert_eq!(item["unread_count"], json!(1));
}

#[test]
fn list_subscriptions_reports_cli_feed_id_for_each_subscription() {
    let db = manager();
    let conn = db.writer();
    conn.execute("UPDATE feeds SET title='Feed a-1' WHERE id='a-1'", [])
        .unwrap();
    conn.execute("UPDATE feeds SET title='Feed a-2' WHERE id='a-2'", [])
        .unwrap();
    let grant = enable(conn, "a");
    let result = read(conn, &grant, subscriptions(None, 50)).unwrap();
    let items = result["subscriptions"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    let by_feed_id: std::collections::HashMap<&str, &Value> = items
        .iter()
        .map(|item| (item["feed_id"].as_str().unwrap(), item))
        .collect();
    assert_eq!(by_feed_id.len(), 2);
    assert_eq!(by_feed_id["a-1"]["name"], "Feed a-1");
    assert_eq!(by_feed_id["a-2"]["name"], "Feed a-2");
    let ids = by_feed_id
        .values()
        .map(|item| item["id"].as_str().unwrap())
        .collect::<std::collections::HashSet<_>>();
    assert_eq!(ids.len(), 2);
}

#[test]
fn subscription_filter_is_rejected_off_list_subscriptions_and_on_empty_ids() {
    let (db, grant, folder_two, _, _, _) = subscription_filter_fixture();
    let conn = db.writer();

    let labels = Request {
        account: Some("a".to_string()),
        operation: Operation::ListLabels,
        page: Page::default(),
        subscription_filter: Some(crate::local_mcp::protocol::SubscriptionFilter {
            folder_id: Some(folder_two),
            label_id: None,
        }),
        client_id: Uuid::new_v4(),
    };
    assert_eq!(read(conn, &grant, labels), Err(Failure::InvalidInput));
    let empty = Request {
        account: Some("a".to_string()),
        operation: Operation::ListSubscriptions,
        page: Page::default(),
        subscription_filter: Some(crate::local_mcp::protocol::SubscriptionFilter {
            folder_id: Some(String::new()),
            label_id: None,
        }),
        client_id: Uuid::new_v4(),
    };
    assert_eq!(read(conn, &grant, empty), Err(Failure::InvalidInput));
}

#[test]
fn starred_list_uses_read_grant_and_returns_bounded_article_metadata_with_cursor() {
    let db = manager();
    let conn = db.writer();
    let first = "1".repeat(64);
    let second = "2".repeat(64);
    let other_account = "3".repeat(64);
    ArticleFixture::new(&FeedId("a-1".into()), &first)
        .starred()
        .insert(conn);
    ArticleFixture::new(&FeedId("a-2".into()), &second)
        .read()
        .starred()
        .insert(conn);
    ArticleFixture::new(&FeedId("b-1".into()), &other_account)
        .starred()
        .insert(conn);
    ArticleFixture::new(&FeedId("a-1".into()), "4".repeat(64)).insert(conn);
    conn.execute("UPDATE feeds SET title='Starred Feed' WHERE id='a-1'", [])
        .unwrap();
    conn.execute(
        "UPDATE articles
         SET title='Starred first',
             content_raw='secret body',
             content_sanitized='<p>secret body</p>',
             content_text='secret body',
             summary='secret summary',
             url='https://article.example.test/secret',
             published_at='2024-01-02T03:04:05Z'
         WHERE id=?1",
        [&first],
    )
    .unwrap();
    conn.execute(
        "UPDATE articles SET title='Starred second' WHERE id=?1",
        [&second],
    )
    .unwrap();
    conn.execute(
        "UPDATE articles SET title='Other starred' WHERE id=?1",
        [&other_account],
    )
    .unwrap();
    set_read_grant(conn, "a", true).unwrap();
    let (grant, _) = route_scope(conn, "a").unwrap();
    let starred = |after: Option<String>, limit: u16| Request {
        account: Some("a".to_string()),
        operation: Operation::ListStarred,
        page: Page {
            after,
            limit: Some(limit),
        },
        subscription_filter: None,
        client_id: Uuid::new_v4(),
    };

    let first_page = read(conn, &grant, starred(None, 1)).unwrap();
    let cursor = first_page["next_cursor"].as_str().unwrap().to_owned();
    assert_eq!(cursor, first);
    assert_eq!(first_page["articles"].as_array().unwrap().len(), 1);
    let item = &first_page["articles"][0];
    assert_eq!(item["id"], first.as_str());
    assert_eq!(item["title"], "Starred first");
    assert_eq!(item["subscription"], "Starred Feed");
    assert_eq!(item["published_at"], "2024-01-02T03:04:05Z");
    assert_eq!(item["is_read"], false);
    assert_eq!(item.as_object().unwrap().len(), 5);

    let second_page = read(conn, &grant, starred(Some(cursor), 1)).unwrap();
    assert_eq!(second_page["next_cursor"], Value::Null);
    assert_eq!(second_page["articles"].as_array().unwrap().len(), 1);
    let item = &second_page["articles"][0];
    assert_eq!(item["id"], second.as_str());
    assert_eq!(item["title"], "Starred second");
    assert_eq!(item["subscription"], "Test Feed");
    assert_eq!(item["is_read"], true);

    let empty_page = read(conn, &grant, starred(Some(second), 1)).unwrap();
    assert_eq!(empty_page, json!({"articles": [], "next_cursor": null}));
    assert_eq!(
        read(conn, &grant, starred(Some("other-account".into()), 1)),
        Err(Failure::InvalidInput)
    );

    for response in [first_page, second_page, empty_page] {
        let text = response.to_string();
        for absent in [
            "http",
            "example.test",
            "secret",
            "Other starred",
            "Other account",
            "a-1",
            "feed/",
        ] {
            assert!(!text.contains(absent));
        }
    }
}

#[test]
fn starred_list_requires_device_read_grant_not_organization_or_agent_requests() {
    let db = manager();
    let conn = db.writer();
    ArticleFixture::new(&FeedId("a-1".into()), "5".repeat(64))
        .starred()
        .insert(conn);
    let request = Request {
        account: Some("a".to_string()),
        operation: Operation::ListStarred,
        page: Page::default(),
        subscription_filter: None,
        client_id: Uuid::new_v4(),
    };
    let agent_request = enable(conn, "a");
    assert_eq!(
        read(conn, &agent_request, request),
        Err(Failure::AccessDenied)
    );

    let (_, worker) = organization_worker("a", false);
    {
        let guard = worker.db.lock().unwrap();
        ArticleFixture::new(&FeedId("a-1".into()), "6".repeat(64))
            .starred()
            .insert(guard.writer());
    }
    assert_eq!(
        worker.dispatch(organization_request(
            "a",
            Uuid::new_v4(),
            Operation::ListStarred,
        )),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn starred_list_allows_read_grant_combined_with_other_grants() {
    let db = manager();
    let conn = db.writer();
    ArticleFixture::new(&FeedId("a-1".into()), "9".repeat(64))
        .starred()
        .insert(conn);
    let request = || Request {
        account: Some("a".to_string()),
        operation: Operation::ListStarred,
        page: Page::default(),
        subscription_filter: None,
        client_id: Uuid::new_v4(),
    };
    conn.execute(
        "INSERT INTO local_mcp_organization_grants (account_id, grant_id) VALUES ('a', 'grant')",
        [],
    )
    .unwrap();
    set_read_grant(conn, "a", true).unwrap();
    let (with_organization, _) = route_scope(conn, "a").unwrap();
    let page = read(conn, &with_organization, request()).unwrap();
    assert_eq!(page["articles"].as_array().unwrap().len(), 1);

    let with_inbox = enable(conn, "a");
    let page = read(conn, &with_inbox, request()).unwrap();
    assert_eq!(page["articles"].as_array().unwrap().len(), 1);
}

#[test]
fn starred_list_excludes_articles_matching_mute_keywords() {
    let db = manager();
    let conn = db.writer();
    let muted = "7".repeat(64);
    let kept = "8".repeat(64);
    ArticleFixture::new(&FeedId("a-1".into()), &muted)
        .starred()
        .insert(conn);
    ArticleFixture::new(&FeedId("a-1".into()), &kept)
        .starred()
        .insert(conn);
    conn.execute(
        "UPDATE articles SET title='Muted giveaway post' WHERE id=?1",
        [&muted],
    )
    .unwrap();
    conn.execute(
        "UPDATE articles SET title='Starred keeper' WHERE id=?1",
        [&kept],
    )
    .unwrap();
    SqliteMuteKeywordRepository::new(conn)
        .create("giveaway", MuteKeywordScope::Title)
        .unwrap();
    set_read_grant(conn, "a", true).unwrap();
    let (grant, _) = route_scope(conn, "a").unwrap();
    let page = read(
        conn,
        &grant,
        Request {
            account: Some("a".to_string()),
            operation: Operation::ListStarred,
            page: Page::default(),
            subscription_filter: None,
            client_id: Uuid::new_v4(),
        },
    )
    .unwrap();
    let articles = page["articles"].as_array().unwrap();
    assert_eq!(articles.len(), 1);
    assert_eq!(articles[0]["id"], kept.as_str());
    assert_eq!(page["next_cursor"], Value::Null);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn revocation_waits_until_the_reply_task_has_stopped() {
    let (started, running) = tokio::sync::oneshot::channel();
    let worker = tokio::spawn(async move {
        started.send(()).unwrap();
        std::future::pending::<()>().await;
    });
    running.await.unwrap();
    let abort_handle = worker.abort_handle();
    let runtime = Handle::current();
    std::thread::spawn(move || {
        Session {
            routes: watch::channel(BTreeMap::new()).0,
            worker,
            runtime,
        }
        .stop()
    })
    .join()
    .unwrap();
    assert!(abort_handle.is_finished());
}

#[tokio::test]
async fn unavailable_reader_is_not_replaced_until_its_blocking_query_exits() {
    let access = Access::default();
    let (started, running) = tokio::sync::oneshot::channel();
    let (end, wait) = std::sync::mpsc::channel();
    let mut slow = start_read(&access.readers, move || {
        started.send(()).unwrap();
        wait.recv().unwrap();
    })
    .unwrap();
    running.await.unwrap();
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(10), &mut slow)
            .await
            .is_err()
    );
    assert_eq!(
        start_read(&access.readers, || ()).err(),
        Some(Failure::Busy)
    );

    end.send(()).unwrap();
    slow.await.unwrap();
    assert_eq!(start_read(&access.readers, || 7).unwrap().await.unwrap(), 7);
}

#[tokio::test]
async fn a_second_client_authenticates_and_gets_busy_during_an_in_flight_request() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let state = write_worker();
    let db = state.db.clone();
    let server_key = Credential::new();
    let client_key: Credential =
        serde_json::from_value(serde_json::to_value(&server_key).unwrap()).unwrap();
    let endpoint = server_key.endpoint;
    let listener = Listener::bind(endpoint).unwrap();
    let (routes, current) = watch::channel(BTreeMap::from([("a".to_owned(), state)]));
    let permit = Arc::new(Semaphore::new(1));
    let session = Session {
        routes,
        worker: tokio::spawn(serve(listener, server_key, current, permit.clone())),
        runtime: Handle::current(),
    };
    let (release, held) = std::sync::mpsc::channel();
    let (holding, lock_held) = tokio::sync::oneshot::channel();
    let database_lock = tokio::task::spawn_blocking(move || {
        let _manager = db.lock().unwrap();
        holding.send(()).unwrap();
        let _ = held.recv();
    });
    lock_held.await.unwrap();

    let first_key: Credential =
        serde_json::from_value(serde_json::to_value(&client_key).unwrap()).unwrap();
    let first = tokio::spawn(async move {
        let mut connection = super::super::transport::connect(endpoint).await.unwrap();
        protocol::call(&mut connection, &first_key, subscriptions(None, 1)).await
    });
    tokio::time::timeout(Duration::from_secs(1), async {
        while permit.available_permits() != 0 {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("the first request must hold the operation permit");

    let second = tokio::time::timeout(Duration::from_secs(1), async {
        let mut connection = super::super::transport::connect(endpoint).await.unwrap();
        protocol::call(&mut connection, &client_key, subscriptions(None, 1)).await
    })
    .await;
    release.send(()).unwrap();
    database_lock.await.unwrap();
    assert_eq!(second.unwrap().unwrap(), Err(Failure::Busy));
    assert!(first.await.unwrap().unwrap().is_ok());

    let mut unfinished = super::super::transport::connect(endpoint).await.unwrap();
    unfinished
        .write_all(Uuid::new_v4().as_bytes())
        .await
        .unwrap();
    unfinished.read_exact(&mut [0; 48]).await.unwrap();
    tokio::task::spawn_blocking(move || session.stop())
        .await
        .unwrap();
    assert!(tokio::time::timeout(TIMEOUT, unfinished.read_u8())
        .await
        .unwrap()
        .is_err());
    drop(unfinished);
    super::super::tests::assert_listener_closed(&client_key).await;
}

#[test]
fn changed_account_identity_or_deletion_revokes_scope_but_display_name_does_not() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    conn.execute("UPDATE accounts SET name='Renamed' WHERE id='a'", [])
        .unwrap();
    assert!(read(conn, &grant, subscriptions(None, 1)).is_ok());
    conn.execute(
        "UPDATE accounts SET server_url='https://other.example.test' WHERE id='a'",
        [],
    )
    .unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
    conn.execute("DELETE FROM accounts WHERE id='a'", [])
        .unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn accept_retries_only_transient_errors_and_stops_after_five_backoffs() {
    assert_eq!(
        accept_retry_delay(ErrorKind::ConnectionAborted, 0),
        Some(Duration::from_millis(25))
    );
    assert_eq!(
        accept_retry_delay(ErrorKind::ConnectionAborted, 4),
        Some(Duration::from_millis(400))
    );
    assert_eq!(accept_retry_delay(ErrorKind::ConnectionAborted, 5), None);
    assert_eq!(accept_retry_delay(ErrorKind::InvalidInput, 0), None);
}

fn write_worker() -> WorkerState {
    let manager = manager();
    let scope = enable(manager.writer(), "a");
    WorkerState {
        db: Arc::new(Mutex::new(manager)),
        scope,
        writes: Arc::new(Mutex::new(Writes::default())),
        replies_enabled: Arc::new(RwLock::new(true)),
        on_label_change: Arc::new(|_| {}),
        on_folder_change: Arc::new(|_| {}),
        on_unsubscribe_change: Arc::new(|_| {}),
        on_mute_keyword_change: Arc::new(|_| {}),
        syncing: Arc::default(),
        organization_writes: Arc::default(),
        remote_move: None,
        remote_delete: None,
        remote_rename: None,
        remote_subscription_rename: None,
        remote_unsubscribe: None,
        organization_gate: Arc::default(),
    }
}

fn mcp_control(request_id: Uuid, preview_id: Option<Uuid>) -> crate::local_mcp::write::Control {
    use crate::local_mcp::write::{Control, Mode};

    Control {
        request_id,
        preview_id,
        mode: if preview_id.is_some() {
            Mode::Apply
        } else {
            Mode::Preview
        },
    }
}

fn preview_token(preview: &Value) -> Uuid {
    preview["preview_id"].as_str().unwrap().parse().unwrap()
}

fn create_label(
    name: &str,
    request_id: Uuid,
    preview_id: Option<Uuid>,
    client_id: Uuid,
) -> Request {
    use crate::local_mcp::write::Create;

    Request {
        account: Some("a".to_string()),
        operation: Operation::CreateLabel(Create {
            name: name.to_owned(),
            change: mcp_control(request_id, preview_id),
        }),
        page: Page::default(),
        subscription_filter: None,
        client_id,
    }
}

fn assign_label(
    label_id: &str,
    subscriptions: Vec<String>,
    request_id: Uuid,
    preview_id: Option<Uuid>,
    client_id: Uuid,
) -> Request {
    use crate::local_mcp::write::Assign;

    Request {
        account: Some("a".to_string()),
        operation: Operation::AddLabelAssignments(Assign {
            label_id: label_id.to_owned(),
            subscription_ids: subscriptions,
            change: mcp_control(request_id, preview_id),
        }),
        page: Page::default(),
        subscription_filter: None,
        client_id,
    }
}

#[test]
fn clients_can_write_independently_and_cannot_apply_another_clients_preview() {
    let client = Uuid::new_v4();
    let writer = write_worker();
    assert!(writer.dispatch(subscriptions(None, 1)).is_ok());
    let request_id = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("New", request_id, None, client))
        .expect("the paired client is eligible to preview a label");
    assert_eq!(preview["status"], "preview");
    let other = Uuid::new_v4();
    assert!(writer
        .dispatch(create_label("Different", request_id, None, other))
        .is_ok());
    assert_eq!(
        writer.dispatch(create_label(
            "New",
            Uuid::new_v4(),
            Some(preview_token(&preview)),
            other
        )),
        Err(Failure::PreviewRequired)
    );
    writer.writes.lock().unwrap().revoke();
    assert_eq!(
        writer.dispatch(create_label(
            "New",
            Uuid::new_v4(),
            Some(preview_token(&preview)),
            client
        )),
        Err(Failure::AccessDenied)
    );
    assert!(
        !SqliteFeedTagRepository::new(writer.db.lock().unwrap().reader(), "a")
            .unwrap()
            .list()
            .unwrap()
            .iter()
            .any(|label| label.name == "New")
    );
}

#[test]
fn toggling_standalone_read_preserves_the_existing_inbox_write_preview() {
    let original = write_worker();
    let client = Uuid::new_v4();
    let name = "Survives standalone toggle";
    let preview = original
        .dispatch(create_label(name, Uuid::new_v4(), None, client))
        .unwrap();
    let mut old_routes = BTreeMap::from([("a".into(), original.clone())]);

    for enabled in [true, false] {
        let scopes = {
            let db = original.db.lock().unwrap();
            set_read_grant(db.writer(), "a", enabled).unwrap();
            eligible_scopes(db.reader()).unwrap()
        };
        old_routes = refresh_routes(
            original.db.clone(),
            original.syncing.clone(),
            original.organization_gate.clone(),
            original.on_label_change.clone(),
            original.on_folder_change.clone(),
            original.on_unsubscribe_change.clone(),
            original.on_mute_keyword_change.clone(),
            scopes,
            old_routes,
        )
        .unwrap();
    }
    let current = old_routes.get("a").unwrap();
    let applied = current
        .dispatch(create_label(
            name,
            Uuid::new_v4(),
            Some(preview_token(&preview)),
            client,
        ))
        .unwrap();
    assert_eq!(applied["labels_created"], 1);
}

#[test]
fn fresh_rss_subscription_ids_survive_enabling_and_disabling_inbox() {
    let db = manager();
    let conn = db.writer();
    set_read_grant(conn, "a", true).unwrap();
    let list = || {
        let (scope, _) = route_scope(conn, "a").unwrap();
        let response = read(conn, &scope, subscriptions(None, 50)).unwrap();
        response["subscriptions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|subscription| subscription["id"].clone())
            .collect::<Vec<_>>()
    };
    let standalone_ids = list();
    assert_eq!(standalone_ids.len(), 2);
    join_inbox(conn, "a");
    assert_eq!(list(), standalone_ids);

    let channel = daily::channel(conn, "a").unwrap().unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, false).unwrap();
    tx.commit().unwrap();
    assert_eq!(list(), standalone_ids);
}

#[test]
fn creation_is_atomic_and_namespaced_and_replays_even_after_a_session_is_replaced() {
    let mut writer = write_worker();
    let client = Uuid::new_v4();
    let preview_id = Uuid::new_v4();
    let apply_id = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("New", preview_id, None, client))
        .expect("the plan should create a label");
    let proposed_id = preview["label_id"].as_str().unwrap().to_owned();
    let preview_id = preview_token(&preview);
    assert_eq!(preview["labels_to_create"], 1);
    {
        let db = writer.db.lock().unwrap();
        let conn = db.writer();
        let tx = conn.unchecked_transaction().unwrap();
        let scope = daily::channel(&tx, "a").unwrap().unwrap();
        let request = json!({
            "version": 1,
            "receiver_id": writer.scope.inbox.as_ref().unwrap().receiver,
            "request_id": apply_id,
            "mode": "preview",
            "tags": [{"id": Uuid::new_v4(), "name": "JSON preview"}],
            "assignments": [],
        });
        let recorded = inbox::process(
            &tx,
            &scope,
            &writer.scope.inbox.as_ref().unwrap().receiver,
            &apply_id.to_string(),
            request.to_string().as_bytes(),
        )
        .expect("a JSON UUID must not conflict with the MCP key")
        .unwrap();
        assert!(!recorded.changed);
        tx.commit().unwrap();

        let rows = SqliteFeedTagRepository::new(conn, "a")
            .unwrap()
            .list()
            .unwrap();
        assert!(!rows.iter().any(|tag| tag.id == proposed_id));
    }
    let result = writer
        .dispatch(create_label("New", apply_id, Some(preview_id), client))
        .expect("matching preview should apply");
    assert_eq!(result["label_id"], proposed_id);
    assert_eq!(result["labels_created"], 1);

    writer.writes = Arc::new(Mutex::new(Writes::default()));
    let new_client = Uuid::new_v4();
    assert_eq!(
        writer.dispatch(create_label("New", apply_id, Some(preview_id), new_client)),
        Ok(result)
    );
    assert_eq!(
        writer.dispatch(create_label(
            "Different",
            apply_id,
            Some(preview_id),
            new_client
        )),
        Err(Failure::RequestIdConflict)
    );
    let duplicate = writer
        .dispatch(create_label("new", Uuid::new_v4(), None, new_client))
        .expect("same name must be reported without creating another label");
    assert_eq!(duplicate["status"], "blocked");
    assert_eq!(duplicate["label_name_conflict"], true);
    {
        let db = writer.db.lock().unwrap();
        let labels = SqliteFeedTagRepository::new(db.reader(), "a")
            .unwrap()
            .list()
            .unwrap();
        assert_eq!(labels.iter().filter(|tag| tag.name == "New").count(), 1);
        let key = format!("mcp:{apply_id}");
        assert!(inbox::find_request(db.reader(), "a", &key)
            .unwrap()
            .is_some());
        assert!(inbox::find_request(db.reader(), "a", &apply_id.to_string())
            .unwrap()
            .is_some());
        let tx = db.writer().unchecked_transaction().unwrap();
        let channel = daily::channel(&tx, "a").unwrap().unwrap();
        inbox::configure(&tx, &channel, false).unwrap();
        tx.commit().unwrap();
        let retired = inbox::find_request(db.reader(), "a", &key)
            .unwrap()
            .unwrap();
        assert_eq!(retired.receiver, None);
        assert_eq!(retired.digest, None);
        assert_eq!(retired.receipt, None);
    }
    assert_eq!(
        writer.dispatch(create_label("New", apply_id, Some(preview_id), new_client)),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn assignment_preview_blocks_unknown_targets_and_is_rechecked_after_json_intake() {
    let writer = write_worker();
    let client = Uuid::new_v4();
    let listing = writer.dispatch(subscriptions(None, 50)).unwrap();
    let ids = listing["subscriptions"].as_array().unwrap();
    let subscription_id = ids[0]["id"].as_str().unwrap().to_owned();
    let second_id = ids[1]["id"].as_str().unwrap().to_owned();
    let proc = |operation| writer.dispatch(operation);
    let create_id = Uuid::new_v4();
    let proposed = proc(create_label("New", create_id, None, client)).unwrap();
    let label_id = proposed["label_id"].as_str().unwrap();
    proc(create_label(
        "New",
        Uuid::new_v4(),
        Some(preview_token(&proposed)),
        client,
    ))
    .unwrap();
    let unknown = "f".repeat(64);
    let blocked = proc(assign_label(
        label_id,
        vec![subscription_id.clone(), unknown.clone()],
        Uuid::new_v4(),
        None,
        client,
    ))
    .unwrap();
    assert_eq!(blocked["status"], "blocked");
    assert_eq!(blocked["unknown_subscription_ids"], json!([unknown]));

    let preview_id = Uuid::new_v4();
    let proposed_batch = proc(assign_label(
        label_id,
        vec![subscription_id.clone(), second_id.clone()],
        preview_id,
        None,
        client,
    ))
    .unwrap();
    assert_eq!(proposed_batch["assignments_to_add"], 2);
    let preview_id = preview_token(&proposed_batch);
    {
        let db = writer.db.lock().unwrap();
        let tx = db.writer().unchecked_transaction().unwrap();
        let channel = daily::channel(&tx, "a").unwrap().unwrap();
        let json_id = Uuid::new_v4();
        let request = json!({
            "version": 1,
            "receiver_id": writer.scope.inbox.as_ref().unwrap().receiver,
            "request_id": json_id,
            "mode": "apply",
            "tags": [],
            "assignments": [{"tag_id": label_id, "subscription_id": subscription_id}],
        });
        let result = inbox::process(
            &tx,
            &channel,
            &writer.scope.inbox.as_ref().unwrap().receiver,
            &json_id.to_string(),
            request.to_string().as_bytes(),
        )
        .unwrap()
        .unwrap();
        assert!(result.changed);
        tx.commit().unwrap();
    }
    assert_eq!(
        proc(assign_label(
            label_id,
            vec![subscription_id.clone(), second_id.clone()],
            Uuid::new_v4(),
            Some(preview_id),
            client
        )),
        Err(Failure::PreviewChanged)
    );
    let preview_id = Uuid::new_v4();
    let current = proc(assign_label(
        label_id,
        vec![subscription_id.clone(), second_id.clone()],
        preview_id,
        None,
        client,
    ))
    .unwrap();
    assert_eq!(current["assignments_to_add"], 1);
    let preview_id = preview_token(&current);
    let result = proc(assign_label(
        label_id,
        vec![second_id, subscription_id],
        Uuid::new_v4(),
        Some(preview_id),
        client,
    ))
    .unwrap();
    assert_eq!(result["assignments_added"], 1);
}

#[test]
fn changed_sync_folder_rejects_reads_and_apply_before_the_grant_is_revoked() {
    let writer = write_worker();
    let client = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("Wrong folder", Uuid::new_v4(), None, client))
        .unwrap();
    assert_eq!(preview["labels_to_create"], 1);
    {
        let db = writer.db.lock().unwrap();
        let tx = db.writer().unchecked_transaction().unwrap();
        daily::change_folder(&tx, "a", "/different-fixture-folder").unwrap();
        tx.commit().unwrap();
        let changed = daily::channel(db.reader(), "a").unwrap().unwrap();
        assert_eq!(changed.group, writer.scope.inbox.as_ref().unwrap().group);
        assert_ne!(
            changed.folder.as_deref(),
            Some(writer.scope.inbox.as_ref().unwrap().folder.as_str())
        );
        assert_eq!(inbox::receiver(db.reader(), "a").unwrap(), None);
    }
    let read = || {
        writer.dispatch(Request {
            client_id: client,
            ..subscriptions(None, 50)
        })
    };
    assert_eq!(read(), Err(Failure::AccessDenied));
    let request = Uuid::new_v4();
    assert_eq!(
        writer.dispatch(create_label(
            "Wrong folder",
            request,
            Some(preview_token(&preview)),
            client
        )),
        Err(Failure::AccessDenied)
    );
    assert_no_label_write(&writer, &preview, request, "Wrong folder");
    {
        let db = writer.db.lock().unwrap();
        let tx = db.writer().unchecked_transaction().unwrap();
        let channel = daily::channel(&tx, "a").unwrap().unwrap();
        inbox::configure(&tx, &channel, true).unwrap();
        tx.commit().unwrap();
        let replacement = inbox_scope(db.reader(), "a").unwrap().0;
        assert_ne!(
            replacement.receiver,
            writer.scope.inbox.as_ref().unwrap().receiver
        );
    }
    assert_eq!(read(), Err(Failure::AccessDenied));
}

#[test]
fn receipt_failure_rolls_back_the_mcp_mutation_and_sync_event() {
    let writer = write_worker();
    let client = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("Not saved", Uuid::new_v4(), None, client))
        .unwrap();
    {
        let db = writer.db.lock().unwrap();
        db.writer()
            .execute_batch(
                "CREATE TRIGGER reject_mcp_receipt BEFORE INSERT ON feed_tag_inbox_requests
             WHEN NEW.request_id LIKE 'mcp:%' BEGIN SELECT RAISE(ABORT,'fixture'); END;",
            )
            .unwrap();
    }
    let request = Uuid::new_v4();
    assert_eq!(
        writer.dispatch(create_label(
            "Not saved",
            request,
            Some(preview_token(&preview)),
            client
        )),
        Err(Failure::Unavailable)
    );
    assert_no_label_write(&writer, &preview, request, "Not saved");
}

fn assert_no_label_write(writer: &WorkerState, preview: &Value, request: Uuid, name: &str) {
    let db = writer.db.lock().unwrap();
    let labels = SqliteFeedTagRepository::new(db.reader(), "a")
        .unwrap()
        .list()
        .unwrap();
    assert!(!labels.iter().any(|tag| tag.name == name));
    assert!(
        inbox::find_request(db.reader(), "a", &format!("mcp:{request}"))
            .unwrap()
            .is_none()
    );
    let label_id = preview["label_id"].as_str().unwrap();
    let events: i64 = db
        .reader()
        .query_row(
            "SELECT count(*) FROM feed_tag_sync_events WHERE instr(payload, ?1)>0",
            [label_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(events, 0);
}

fn organization_worker(account: &str, inbox_enabled: bool) -> (Access, WorkerState) {
    let db = manager();
    let conn = db.writer();
    FeedFixture::new(&AccountId("local".into()), "local-feed").insert(conn);
    if inbox_enabled {
        join_inbox(conn, account);
    }
    let db = Arc::new(Mutex::new(db));
    let access = Access::default();
    access.set_organization_grant(&db, account, true).unwrap();
    let scopes = eligible_scopes(db.lock().unwrap().reader()).unwrap();
    let mut routes = refresh_routes(
        db,
        Arc::default(),
        access.organization_gate.clone(),
        Arc::new(|_| {}),
        Arc::new(|_| {}),
        Arc::new(|_| {}),
        Arc::new(|_| {}),
        scopes,
        BTreeMap::new(),
    )
    .unwrap();
    (access, routes.remove(account).unwrap())
}

fn organization_worker_with_read_grant(
    account: &str,
    inbox_enabled: bool,
) -> (Access, WorkerState) {
    let db = manager();
    let conn = db.writer();
    FeedFixture::new(&AccountId("local".into()), "local-feed").insert(conn);
    if inbox_enabled {
        join_inbox(conn, account);
    }
    let db = Arc::new(Mutex::new(db));
    let access = Access::default();
    access.set_read_grant(&db, account, true).unwrap();
    access.set_organization_grant(&db, account, true).unwrap();
    let scopes = eligible_scopes(db.lock().unwrap().reader()).unwrap();
    let mut routes = refresh_routes(
        db,
        Arc::default(),
        access.organization_gate.clone(),
        Arc::new(|_| {}),
        Arc::new(|_| {}),
        Arc::new(|_| {}),
        Arc::new(|_| {}),
        scopes,
        BTreeMap::new(),
    )
    .unwrap();
    (access, routes.remove(account).unwrap())
}

fn organization_request(account: &str, client_id: Uuid, operation: Operation) -> Request {
    Request {
        account: Some(account.to_owned()),
        operation,
        page: Page::default(),
        subscription_filter: None,
        client_id,
    }
}

#[test]
fn local_mcp_organization_creates_sets_removes_and_replays_without_inbox() {
    use crate::local_mcp::write::{Assign, SetLabels};

    let (access, worker) = organization_worker("local", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let listing = call(Operation::ListSubscriptions).unwrap();
    let subscription_id = listing["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let create = |change| {
        Operation::CreateLabel(crate::local_mcp::write::Create {
            name: "Organized".into(),
            change,
        })
    };
    let preview = call(create(mcp_control(Uuid::new_v4(), None))).unwrap();
    let create_result = call(create(mcp_control(
        Uuid::new_v4(),
        Some(preview_token(&preview)),
    )))
    .unwrap();
    let label_id = create_result["label_id"].as_str().unwrap().to_string();

    let set = |change| {
        Operation::SetSubscriptionLabels(SetLabels {
            subscription_id: subscription_id.clone(),
            label_ids: vec![label_id.clone()],
            change,
        })
    };
    let preview = call(set(mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["assignments_to_add"], 1);
    let request_id = Uuid::new_v4();
    let result = call(set(mcp_control(request_id, Some(preview_token(&preview))))).unwrap();
    assert_eq!(result["assignments_added"], 1);
    assert_eq!(
        call(set(mcp_control(request_id, Some(preview_token(&preview))))),
        Ok(result)
    );

    let remove = |change| {
        Operation::RemoveLabelAssignments(Assign {
            label_id: label_id.clone(),
            subscription_ids: vec![subscription_id.clone()],
            change,
        })
    };
    let preview = call(remove(mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["assignments_to_remove"], 1);
    let removed = call(remove(mcp_control(
        Uuid::new_v4(),
        Some(preview_token(&preview)),
    )))
    .unwrap();
    assert_eq!(removed["assignments_removed"], 1);
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"][0]["label_ids"],
        json!([])
    );
    assert_eq!(
        call(Operation::ListLabels).unwrap()["labels"][0]["id"],
        label_id
    );

    access
        .set_organization_grant(&worker.db, "local", false)
        .unwrap();
    assert_eq!(call(Operation::ListFolders), Err(Failure::AccessDenied));
    assert_eq!(
        call(create(mcp_control(Uuid::new_v4(), None))),
        Err(Failure::AccessDenied)
    );
    let db = worker.db.lock().unwrap();
    let receipts: i64 = db
        .reader()
        .query_row(
            "SELECT count(*) FROM local_mcp_organization_receipts",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(receipts, 0);
}

#[test]
fn fresh_rss_organization_denies_cross_account_and_requires_new_preview_after_assignment_changes() {
    use crate::local_mcp::write::SetLabels;

    let (_, worker) = organization_worker("a", true);
    let client = Uuid::new_v4();
    let listing = worker.dispatch(subscriptions(None, 50)).unwrap();
    let id = listing["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let (tag, feed) = {
        let db = worker.db.lock().unwrap();
        let tag = SqliteFeedTagRepository::new(db.reader(), "a")
            .unwrap()
            .list()
            .unwrap()[0]
            .id
            .clone();
        let feed = inbox::local_subscription_ids(db.reader(), "a")
            .unwrap()
            .into_iter()
            .find(|(_, opaque)| *opaque == id)
            .unwrap()
            .0;
        (tag, feed)
    };
    let set = |change| {
        Operation::SetSubscriptionLabels(SetLabels {
            subscription_id: id.clone(),
            label_ids: vec![tag.clone()],
            change,
        })
    };
    assert_eq!(
        worker.dispatch(organization_request(
            "b",
            client,
            set(mcp_control(Uuid::new_v4(), None))
        )),
        Err(Failure::AccessDenied)
    );
    let preview = worker
        .dispatch(organization_request(
            "a",
            client,
            set(mcp_control(Uuid::new_v4(), None)),
        ))
        .unwrap();
    {
        use crate::domain::feed_tag::FeedTagChange;
        let db = worker.db.lock().unwrap();
        SqliteFeedTagRepository::new(db.writer(), "a")
            .unwrap()
            .change_links(FeedTagChange::Add, std::slice::from_ref(&tag), &[feed])
            .unwrap();
    }
    assert_eq!(
        worker.dispatch(organization_request(
            "a",
            client,
            set(mcp_control(Uuid::new_v4(), Some(preview_token(&preview))))
        )),
        Err(Failure::PreviewChanged)
    );
}

#[test]
fn advisory_read_and_legacy_inbox_cannot_change_organization() {
    use crate::local_mcp::write::SetLabels;

    let worker = write_worker();
    let client = Uuid::new_v4();
    let listing = worker.dispatch(subscriptions(None, 50)).unwrap();
    let subscription_id = listing["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let operation = Operation::SetSubscriptionLabels(SetLabels {
        subscription_id,
        label_ids: vec![],
        change: mcp_control(Uuid::new_v4(), None),
    });
    assert_eq!(
        worker.dispatch(organization_request("a", client, operation)),
        Err(Failure::AccessDenied)
    );
    assert_eq!(
        worker.dispatch(organization_request("a", client, Operation::ListFolders)),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn local_organization_moves_only_after_folder_preview_and_reports_committed_change() {
    use crate::local_mcp::write::MoveToFolder;
    let (_, mut worker) = organization_worker("local", false);
    let changes = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let observations = changes.clone();
    worker.on_folder_change = Arc::new(move |account| {
        assert_eq!(account, "local");
        observations.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    });
    worker.db.lock().unwrap().writer().execute(
        "INSERT INTO folders (id, account_id, name) VALUES ('destination','local','Destination')", [],
    ).unwrap();
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("local", client, operation));
    let subscriptions = call(Operation::ListSubscriptions).unwrap();
    let folders = call(Operation::ListFolders).unwrap();
    let subscription_id = subscriptions["subscriptions"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let folder_id = folders["folders"][0]["id"].as_str().unwrap().to_owned();
    let action = |change| {
        Operation::MoveSubscriptionToFolder(MoveToFolder {
            subscription_id: subscription_id.clone(),
            folder_id: folder_id.clone(),
            change,
        })
    };
    let preview = call(action(mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["move"]["destination_folder"]["name"], "Destination");
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"][0]["folder"],
        Value::Null
    );
    let request = Uuid::new_v4();
    let move_result = call(action(mcp_control(request, Some(preview_token(&preview))))).unwrap();
    assert_eq!(move_result["subscriptions_moved"], 1);
    assert_eq!(
        call(action(mcp_control(request, Some(preview_token(&preview))))),
        Ok(move_result)
    );
    assert_eq!(
        call(Operation::ListSubscriptions).unwrap()["subscriptions"][0]["folder"],
        "Destination"
    );
    assert_eq!(changes.load(std::sync::atomic::Ordering::Relaxed), 1);
}

#[test]
fn an_existing_inbox_preview_still_applies_after_organization_is_enabled() {
    let old = write_worker();
    let client = Uuid::new_v4();
    let preview = old
        .dispatch(create_label(
            "Inbox still works",
            Uuid::new_v4(),
            None,
            client,
        ))
        .unwrap();
    let access = Access::default();
    access.set_organization_grant(&old.db, "a", true).unwrap();
    let scopes = eligible_scopes(old.db.lock().unwrap().reader()).unwrap();
    let mut routes = refresh_routes(
        old.db.clone(),
        old.syncing.clone(),
        access.organization_gate.clone(),
        old.on_label_change.clone(),
        old.on_folder_change.clone(),
        old.on_unsubscribe_change.clone(),
        old.on_mute_keyword_change.clone(),
        scopes,
        BTreeMap::from([("a".into(), old)]),
    )
    .unwrap();
    let result = routes
        .remove("a")
        .unwrap()
        .dispatch(create_label(
            "Inbox still works",
            Uuid::new_v4(),
            Some(preview_token(&preview)),
            client,
        ))
        .unwrap();
    assert_eq!(result["labels_created"], 1);
}

#[tokio::test]
async fn fresh_rss_dispatch_reconciles_pending_move_after_failed_response_without_resending() {
    check_pending_move_recovery(403).await;
}

#[tokio::test]
async fn fresh_rss_dispatch_recovers_accepted_edit_after_local_rollback_and_restart() {
    check_pending_move_recovery(200).await;
}

async fn check_pending_move_recovery(edit_status: usize) {
    use crate::infra::provider::{
        greader::GReaderProvider,
        traits::{Credentials, FeedProvider},
    };
    use crate::local_mcp::write::MoveToFolder;
    use crate::service::sync::freshrss::GReaderSession;
    use std::sync::atomic::{AtomicUsize, Ordering};

    let mut server = mockito::Server::new_async().await;
    let server_url = server.url();
    let auth = server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_body("Auth=tok\n")
        .expect(2)
        .create_async()
        .await;
    let authorized = "GoogleLogin auth=tok";
    let destination = "user/-/label/New";
    let folders_mock = server
        .mock("GET", "/api/greader.php/reader/api/0/tag/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
        .match_header("Authorization", authorized)
        .with_body(json!({"tags": [{"id": destination}]}).to_string())
        .expect(2)
        .create_async()
        .await;
    let provider_feed = |categories: Value| {
        json!({"subscriptions": [{
            "id": "feed/7", "url": "https://example.test/feeds/a-1.xml", "title": "Test Feed",
            "categories": categories
        }]})
        .to_string()
    };
    let source = server
        .mock("GET", "/api/greader.php/reader/api/0/subscription/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
        .match_header("Authorization", authorized)
        .with_body(provider_feed(json!([])))
        .expect(1)
        .create_async()
        .await;
    let edit = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_header("Authorization", authorized)
        .with_status(edit_status)
        .expect(1)
        .create_async()
        .await;

    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("organization.db");
    let db = Arc::new(Mutex::new(populated_manager(
        DbManager::new(&path).unwrap(),
    )));
    let notifications = Arc::new(AtomicUsize::new(0));
    {
        let guard = db.lock().unwrap();
        guard
            .writer()
            .execute(
                "UPDATE accounts SET server_url=?1 WHERE id='a'",
                [&server_url],
            )
            .unwrap();
        guard.writer().execute(
            "INSERT INTO folders (id, account_id, name, remote_id) VALUES ('new', 'a', 'New', ?1)",
            [destination],
        ).unwrap();
        if edit_status == 200 {
            guard.writer().execute_batch(
                "CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON local_mcp_organization_receipts
                 BEGIN SELECT RAISE(ABORT, 'simulated local receipt failure'); END;"
            ).unwrap();
        }
    }
    let access = Access::default();
    access.set_organization_grant(&db, "a", true).unwrap();
    let routes = || {
        let notifications = notifications.clone();
        let scopes = eligible_scopes(db.lock().unwrap().reader()).unwrap();
        refresh_routes(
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
    };
    let executor: TestRemoteMove = Arc::new(move |plan, pending, persist| {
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
                plan,
                pending,
                GReaderSession::from_provider_for_tests(provider),
            )
            .await
        })?;
        persist()?;
        runtime.block_on(action.send())
    });
    let mut state = routes().remove("a").unwrap();
    state.remote_move = Some(executor.clone());
    let ids = inbox::local_subscription_ids(db.lock().unwrap().reader(), "a").unwrap();
    let folder = state
        .dispatch(organization_request(
            "a",
            Uuid::new_v4(),
            Operation::ListFolders,
        ))
        .unwrap();
    let folder_id = folder["folders"][0]["id"].as_str().unwrap().to_owned();
    let actor = Uuid::new_v4();
    let preview = state
        .dispatch(organization_request(
            "a",
            actor,
            Operation::MoveSubscriptionToFolder(MoveToFolder {
                subscription_id: ids["a-1"].clone(),
                folder_id: folder_id.clone(),
                change: mcp_control(Uuid::new_v4(), None),
            }),
        ))
        .unwrap();
    let apply_id = Uuid::new_v4();
    let apply_request = |subscription_id: String, recipient| {
        organization_request(
            "a",
            recipient,
            Operation::MoveSubscriptionToFolder(MoveToFolder {
                subscription_id,
                folder_id: folder_id.clone(),
                change: mcp_control(apply_id, Some(preview_token(&preview))),
            }),
        )
    };
    let request = apply_request(ids["a-1"].clone(), actor);
    let failed = tokio::task::spawn_blocking(move || state.dispatch(request))
        .await
        .unwrap();
    assert_eq!(failed, Err(Failure::Unavailable));
    source.assert_async().await;
    edit.assert_async().await;
    {
        let db = db.lock().unwrap();
        let current: Option<String> = db
            .reader()
            .query_row("SELECT folder_id FROM feeds WHERE id='a-1'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(current, None);
        let pending: bool = db
            .reader()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM local_mcp_pending_folder_moves WHERE request_id=?1)",
                [apply_id.to_string()],
                |row| row.get(0),
            )
            .unwrap();
        assert!(pending);
    }

    assert_eq!(notifications.load(Ordering::Relaxed), 0);
    *db.lock().unwrap() = DbManager::new(&path)
        .expect("reopen the persisted database without the temporary failure trigger");
    let server_moved = server
        .mock("GET", "/api/greader.php/reader/api/0/subscription/list")
        .match_query(mockito::Matcher::UrlEncoded("output".into(), "json".into()))
        .match_header("Authorization", authorized)
        .with_body(provider_feed(json!([{"id": destination, "label": "New"}])))
        .expect(1)
        .create_async()
        .await;
    let mut restarted = routes().remove("a").unwrap();
    restarted.remote_move = Some(executor);
    assert_eq!(
        restarted.dispatch(apply_request(ids["a-2"].clone(), Uuid::new_v4())),
        Err(Failure::RequestIdConflict)
    );
    let request = apply_request(ids["a-1"].clone(), Uuid::new_v4());
    let committed = tokio::task::spawn_blocking(move || restarted.dispatch(request))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(committed["subscriptions_moved"], 1);
    let restarted = routes().remove("a").unwrap();
    assert_eq!(
        restarted.dispatch(apply_request(ids["a-1"].clone(), Uuid::new_v4())),
        Ok(committed)
    );
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    let cache: (String, i64) = db.lock().unwrap().reader().query_row(
        "SELECT folder_id, (SELECT count(*) FROM local_mcp_pending_folder_moves) FROM feeds WHERE id='a-1'",
        [], |row| Ok((row.get(0)?, row.get(1)?))
    ).unwrap();
    assert_eq!(cache, ("new".into(), 0));
    access.set_organization_grant(&db, "a", false).unwrap();
    assert_eq!(
        restarted.dispatch(apply_request(ids["a-1"].clone(), Uuid::new_v4())),
        Err(Failure::AccessDenied)
    );
    server_moved.assert_async().await;
    auth.assert_async().await;
    folders_mock.assert_async().await;
    edit.assert_async().await;
}

#[test]
fn an_organization_receipt_owns_its_id_even_when_an_inbox_preview_exists() {
    let old = write_worker();
    let client = Uuid::new_v4();
    let inbox_preview = old
        .dispatch(create_label("Inbox conflict", Uuid::new_v4(), None, client))
        .unwrap();
    let access = Access::default();
    access.set_organization_grant(&old.db, "a", true).unwrap();
    let scopes = eligible_scopes(old.db.lock().unwrap().reader()).unwrap();
    let new = refresh_routes(
        old.db.clone(),
        old.syncing.clone(),
        access.organization_gate.clone(),
        old.on_label_change.clone(),
        old.on_folder_change.clone(),
        old.on_unsubscribe_change.clone(),
        old.on_mute_keyword_change.clone(),
        scopes,
        BTreeMap::from([("a".into(), old)]),
    )
    .unwrap()
    .remove("a")
    .unwrap();
    let org_preview = new
        .dispatch(create_label(
            "Organization origin",
            Uuid::new_v4(),
            None,
            client,
        ))
        .unwrap();
    let request = Uuid::new_v4();
    let applied = new
        .dispatch(create_label(
            "Organization origin",
            request,
            Some(preview_token(&org_preview)),
            client,
        ))
        .unwrap();
    assert_eq!(
        new.dispatch(create_label(
            "Inbox conflict",
            request,
            Some(preview_token(&inbox_preview)),
            client
        )),
        Err(Failure::RequestIdConflict)
    );
    assert_eq!(
        new.dispatch(create_label(
            "Organization origin",
            request,
            Some(preview_token(&org_preview)),
            client
        )),
        Ok(applied)
    );
}

#[test]
fn replacing_more_than_32_existing_assignments_requests_a_smaller_change() {
    use crate::local_mcp::write::SetLabels;

    let (_, worker) = organization_worker("local", false);
    let subscription_id = {
        let db = worker.db.lock().unwrap();
        let conn = db.writer();
        for index in 0..33 {
            let id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO feed_tags (account_id, id, name) VALUES ('local', ?1, ?2)",
                params![id, format!("Tag {index}")],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO feed_tag_links (account_id, feed_id, tag_id) VALUES ('local', 'local-feed', ?1)",
                [id],
            ).unwrap();
        }
        inbox::local_subscription_ids(conn, "local")
            .unwrap()
            .remove("local-feed")
            .unwrap()
    };
    let client = Uuid::new_v4();
    let result = worker.dispatch(organization_request(
        "local",
        client,
        Operation::SetSubscriptionLabels(SetLabels {
            subscription_id,
            label_ids: Vec::new(),
            change: mcp_control(Uuid::new_v4(), None),
        }),
    ));
    assert_eq!(result, Err(Failure::TooManyAssignmentChanges));
    let count: i64 = worker
        .db
        .lock()
        .unwrap()
        .reader()
        .query_row(
            "SELECT count(*) FROM feed_tag_links WHERE account_id='local'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 33);
}

#[test]
fn app_only_exposes_preview_pairing_arguments_with_explicit_dev_credentials() {
    let directory = std::env::temp_dir().join("app-profile");
    assert!(Access::for_app_data(&directory, false)
        .client_args()
        .unwrap()
        .is_none());
    assert_eq!(
        Access::for_app_data(&directory, true)
            .client_args()
            .unwrap()
            .is_some(),
        cfg!(all(
            target_os = "macos",
            debug_assertions,
            not(feature = "local-mcp-direct")
        ))
    );
}

#[cfg(all(
    target_os = "macos",
    debug_assertions,
    not(feature = "local-mcp-direct")
))]
#[tokio::test]
async fn debug_profile_pairing_requires_a_grant_and_authenticates_the_standalone_client() {
    let profile = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let directory = profile.path().join("mcp-preview-pairing");
    let client_pairing = credential::Store::for_dev_companion(&directory).unwrap();
    let isolated_client =
        credential::Store::for_dev_companion(&other.path().join("mcp-preview-pairing")).unwrap();
    let access = Arc::new(Access::for_app_data(profile.path(), true));
    let db = Arc::new(Mutex::new(manager()));
    let refresh = || {
        let access = Arc::clone(&access);
        let db = Arc::clone(&db);
        tokio::task::spawn_blocking(move || {
            access.refresh(
                db,
                Arc::default(),
                Arc::new(|_| {}),
                Arc::new(|_| {}),
                Arc::new(|_| {}),
                Arc::new(|_| {}),
            )
        })
    };
    refresh().await.unwrap().unwrap();
    assert!(matches!(client_pairing.read(), Err(Failure::AppNotRunning)));

    access.set_read_grant(&db, "a", true).unwrap();
    refresh().await.unwrap().unwrap();
    assert!(matches!(
        isolated_client.read(),
        Err(Failure::AppNotRunning)
    ));
    let key = client_pairing.read().unwrap();
    let mut transport = super::super::transport::connect(key.endpoint)
        .await
        .unwrap();
    let catalog = protocol::call(&mut transport, &key, subscriptions(None, 50))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(catalog["subscriptions"].as_array().unwrap().len(), 2);

    access.set_read_grant(&db, "a", false).unwrap();
    refresh().await.unwrap().unwrap();
    assert!(matches!(client_pairing.read(), Err(Failure::AppNotRunning)));
    assert!(super::super::transport::connect(key.endpoint)
        .await
        .is_err());
}

mod folder_bulk_remote;
mod folder_delete;
mod folder_organization;
mod folder_rename;
mod folder_rename_remote;
mod label_delete;
mod label_rename;
mod mute_keyword;
mod subscription_rename;
mod subscription_rename_remote;
mod unsubscribe;
mod unsubscribe_recovery;
mod unsubscribe_remote;
