use super::*;

#[tokio::test]
async fn local_subscriptions_with_reordered_queries_do_not_share_validators() {
    let mut server = mockito::Server::new_async().await;
    let first_response = server
        .mock("GET", "/feed.xml?x=1&x=2")
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_header("etag", LOCAL_ETAG_NEW)
        .with_header("last-modified", LOCAL_LAST_MODIFIED_NEW)
        .with_body(LOCAL_RSS_INITIAL)
        .create_async()
        .await;
    let second_response = server
        .mock("GET", "/feed.xml?x=2&x=1")
        .match_header("if-none-match", Matcher::Missing)
        .match_header("if-modified-since", Matcher::Missing)
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_body(LOCAL_RSS_INITIAL)
        .create_async()
        .await;

    let db = test_db();
    let (account, first_feed) =
        insert_local_account_and_feed(&db, &format!("{}/feed.xml?x=1&x=2", server.url()));
    let second_feed = test_local_feed(&account.id, &format!("{}/feed.xml?x=2&x=1", server.url()));
    SqliteFeedRepository::new(db.lock().unwrap().writer())
        .save(&second_feed)
        .unwrap();

    let provider = LocalProvider::new();
    sync_local_feed(&db, &provider, &account.id, &first_feed)
        .await
        .expect("the first subscription should save its HTTP validators");
    first_response.assert_async().await;

    let result = sync_local_feed(&db, &provider, &account.id, &second_feed).await;
    second_response.assert_async().await;
    result
        .expect("the second subscription should fetch without the first subscription's validators");
}

#[tokio::test]
async fn sync_local_feed_saves_validators_only_for_the_requested_subscription() {
    let mut server = mockito::Server::new_async().await;
    let requested_feed_url = format!("{}/old-feed.xml?z=last&a=first", server.url());
    let redirect = server
        .mock("GET", "/old-feed.xml")
        .match_query(mockito::Matcher::AllOf(vec![
            mockito::Matcher::UrlEncoded("z".into(), "last".into()),
            mockito::Matcher::UrlEncoded("a".into(), "first".into()),
        ]))
        .with_status(308)
        .with_header("location", "/feed.xml?b=2&a=1")
        .create_async()
        .await;
    let final_feed = server
        .mock("GET", "/feed.xml")
        .match_query(mockito::Matcher::AllOf(vec![
            mockito::Matcher::UrlEncoded("b".into(), "2".into()),
            mockito::Matcher::UrlEncoded("a".into(), "1".into()),
        ]))
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_header("etag", LOCAL_ETAG_NEW)
        .with_header("last-modified", LOCAL_LAST_MODIFIED_NEW)
        .with_body(LOCAL_RSS_INITIAL)
        .create_async()
        .await;

    let db = test_db();
    let (account, feed) = insert_local_account_and_feed(&db, &requested_feed_url);
    let provider = LocalProvider::new();

    sync_local_feed(&db, &provider, &account.id, &feed)
        .await
        .unwrap();

    redirect.assert_async().await;
    final_feed.assert_async().await;

    let db_guard = db.lock().unwrap();
    let feed_repo = SqliteFeedRepository::new(db_guard.reader());
    let sync_state_repo = SqliteSyncStateRepository::new(db_guard.reader());
    let saved_feed = feed_repo.find_by_id(&feed.id).unwrap().unwrap();
    let requested_state = sync_state_repo
        .get(&account.id, local_feed_scope_key(&requested_feed_url))
        .unwrap()
        .unwrap();
    let final_state = sync_state_repo
        .get(
            &account.id,
            local_feed_scope_key(&format!("{}/feed.xml?b=2&a=1", server.url())),
        )
        .unwrap();

    assert_eq!(requested_state.etag.as_deref(), Some(LOCAL_ETAG_NEW));
    assert!(final_state.is_none());
    assert_eq!(
        requested_state.last_modified.as_deref(),
        Some(LOCAL_LAST_MODIFIED_NEW)
    );
    assert_eq!(saved_feed.url, requested_feed_url);
}

#[tokio::test]
async fn local_subscription_reuses_legacy_validators_and_fetches_body_after_legacy_304() {
    let mut server = mockito::Server::new_async().await;
    let legacy_response = server
        .mock("GET", "/feed.xml")
        .match_header("if-none-match", LOCAL_ETAG_OLD)
        .match_header("if-modified-since", LOCAL_LAST_MODIFIED_OLD)
        .with_status(304)
        .create_async()
        .await;
    let full_response = server
        .mock("GET", "/feed.xml")
        .match_header("if-none-match", Matcher::Missing)
        .match_header("if-modified-since", Matcher::Missing)
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_header("etag", LOCAL_ETAG_NEW)
        .with_header("last-modified", LOCAL_LAST_MODIFIED_NEW)
        .with_body(LOCAL_RSS_INITIAL)
        .create_async()
        .await;
    let current_response = server
        .mock("GET", "/feed.xml")
        .match_header("if-none-match", LOCAL_ETAG_NEW)
        .match_header("if-modified-since", LOCAL_LAST_MODIFIED_NEW)
        .with_status(304)
        .create_async()
        .await;

    let db = test_db();
    let (account, feed) = insert_local_account_and_feed(&db, &format!("{}/feed.xml", server.url()));
    let legacy_key = format!("local_feed:{}", feed.url);
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "INSERT INTO sync_state (account_id, scope_key, etag, last_modified)
             VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![
                account.id.as_ref(),
                legacy_key,
                LOCAL_ETAG_OLD,
                LOCAL_LAST_MODIFIED_OLD,
            ],
        )
        .unwrap();

    let provider = LocalProvider::new();
    sync_local_feed(&db, &provider, &account.id, &feed)
        .await
        .expect("the first sync should fetch a body after a legacy 304");
    sync_local_feed(&db, &provider, &account.id, &feed)
        .await
        .expect("the second sync should use validators from the first sync");

    legacy_response.assert_async().await;
    full_response.assert_async().await;
    current_response.assert_async().await;

    let db_guard = db.lock().unwrap();
    let legacy = SqliteSyncStateRepository::new(db_guard.reader())
        .get(&account.id, legacy_key)
        .unwrap()
        .unwrap();
    assert_eq!(legacy.etag.as_deref(), Some(LOCAL_ETAG_OLD));
    let articles = SqliteArticleRepository::new(db_guard.reader())
        .find_by_feed(&feed.id, &Pagination::default())
        .unwrap();
    assert_eq!(articles.len(), 1);
    assert_eq!(articles[0].title, "Local Article");
}

#[test]
fn local_subscription_lookup_ignores_legacy_query_scopes() {
    let db = test_db();
    let (account, feed) =
        insert_local_account_and_feed(&db, "https://example.com/feed.xml?x=2&x=1");
    let db_guard = db.lock().unwrap();
    let legacy_key = "local_feed:https://example.com/feed.xml?x=1&x=2";
    db_guard
        .writer()
        .execute(
            "INSERT INTO sync_state (account_id, scope_key, etag) VALUES (?1, ?2, ?3)",
            rusqlite::params![account.id.as_ref(), legacy_key, LOCAL_ETAG_OLD],
        )
        .unwrap();

    let states = SqliteSyncStateRepository::new(db_guard.reader());
    assert!(states
        .get_local_feed(&account.id, &feed.url)
        .unwrap()
        .is_none());
    assert!(states.get(&account.id, legacy_key).unwrap().is_some());
}
