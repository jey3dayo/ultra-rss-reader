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
        .get(&account.id, local_feed_scope_key(&feed))
        .unwrap()
        .unwrap();
    let final_state = sync_state_repo
        .get(
            &account.id,
            SyncStateScopeKey::local_feed(&feed.id, &format!("{}/feed.xml?b=2&a=1", server.url())),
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
async fn local_subscription_refreshes_legacy_validators_before_conditional_fetches() {
    let mut server = mockito::Server::new_async().await;
    let legacy_response = server
        .mock("GET", "/feed.xml")
        .match_header("if-none-match", LOCAL_ETAG_OLD)
        .match_header("if-modified-since", LOCAL_LAST_MODIFIED_OLD)
        .with_status(304)
        .expect(0)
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
        .expect("the first sync should fetch a body before trusting HTTP validators");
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
fn local_subscription_lookup_ignores_ambiguous_legacy_query_scopes() {
    let db = test_db();
    let (account, feed) =
        insert_local_account_and_feed(&db, "https://example.com/feed.xml?x=2&x=1");
    let db_guard = db.lock().unwrap();
    let sibling = test_local_feed(&account.id, "https://example.com/feed.xml?x=1&x=2");
    SqliteFeedRepository::new(db_guard.writer())
        .save(&sibling)
        .unwrap();
    let legacy_key = "local_feed:https://example.com/feed.xml?x=1&x=2";
    db_guard
        .writer()
        .execute(
            "INSERT INTO sync_state (account_id, scope_key, etag) VALUES (?1, ?2, ?3)",
            rusqlite::params![account.id.as_ref(), legacy_key, LOCAL_ETAG_OLD],
        )
        .unwrap();

    let states = SqliteSyncStateRepository::new(db_guard.reader());
    assert!(states.get_local_feed(&feed).unwrap().is_none());
    assert!(states.get_local_feed(&sibling).unwrap().is_none());
    assert!(states.get(&account.id, legacy_key).unwrap().is_some());
}

#[tokio::test]
async fn review_regression_resubscribing_to_edited_url_fetches_articles() {
    let mut server = mockito::Server::new_async().await;
    let original_path = "/feed.xml?a=1&b=2";
    let initial_response = server
        .mock("GET", original_path)
        .match_header("if-none-match", Matcher::Missing)
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_header("etag", LOCAL_ETAG_OLD)
        .with_body(LOCAL_RSS_INITIAL)
        .create_async()
        .await;

    let db = test_db();
    let original_url = format!("{}{original_path}", server.url());
    let (account, feed) = insert_local_account_and_feed(&db, &original_url);
    let provider = LocalProvider::new();
    sync_local_feed(&db, &provider, &account.id, &feed)
        .await
        .expect("initial sync should establish a validator");
    initial_response.assert_async().await;
    initial_response.remove_async().await;

    let stale_response = server
        .mock("GET", original_path)
        .match_header("if-none-match", LOCAL_ETAG_OLD)
        .with_status(304)
        .expect(0)
        .create_async()
        .await;
    let resubscribe_response = server
        .mock("GET", original_path)
        .match_header("if-none-match", Matcher::Missing)
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_body(LOCAL_RSS_INITIAL)
        .create_async()
        .await;
    let resubscribed = test_local_feed(&account.id, &original_url);
    {
        let db_guard = db.lock().unwrap();
        let feeds = SqliteFeedRepository::new(db_guard.writer());
        feeds
            .update_url(&feed.id, &format!("{}/feed.xml?b=2&a=1", server.url()))
            .unwrap();
        feeds.delete(&feed.id).unwrap();
        feeds.save(&resubscribed).unwrap();
    }

    sync_local_feed(&db, &provider, &account.id, &resubscribed)
        .await
        .expect("the new subscription should fetch the original URL");
    stale_response.assert_async().await;
    resubscribe_response.assert_async().await;

    let db_guard = db.lock().unwrap();
    let articles = SqliteArticleRepository::new(db_guard.reader())
        .find_by_feed(&resubscribed.id, &Pagination::default())
        .unwrap();
    assert_eq!(articles.len(), 1);
}

#[test]
fn review_regression_deleting_query_subscription_clears_rollback_validator() {
    let db = test_db();
    let (account, feed) =
        insert_local_account_and_feed(&db, "https://example.com/feed.xml?b=2&a=1");
    let db_guard = db.lock().unwrap();
    let legacy_key = "local_feed:https://example.com/feed.xml?a=1&b=2";
    db_guard
        .writer()
        .execute(
            "INSERT INTO sync_state (account_id, scope_key, etag) VALUES (?1, ?2, ?3)",
            rusqlite::params![account.id.as_ref(), legacy_key, LOCAL_ETAG_OLD],
        )
        .unwrap();

    SqliteFeedRepository::new(db_guard.writer())
        .delete(&feed.id)
        .expect("unsubscribe should clear the old version's validator for this URL");
    assert!(SqliteSyncStateRepository::new(db_guard.reader())
        .get(&account.id, legacy_key)
        .unwrap()
        .is_none());
}

#[tokio::test]
async fn review_regression_first_fetch_failure_preserves_legacy_health() {
    assert_failed_fetch_preserves_legacy_health("/feed.xml", "/feed.xml").await;
}

#[tokio::test]
async fn review_regression_first_query_fetch_failure_preserves_unique_legacy_health() {
    assert_failed_fetch_preserves_legacy_health("/feed.xml?b=2&a=1", "/feed.xml?a=1&b=2").await;
}

async fn assert_failed_fetch_preserves_legacy_health(requested_path: &str, legacy_path: &str) {
    let mut server = mockito::Server::new_async().await;
    let failure = server
        .mock("GET", requested_path)
        .match_header("if-none-match", Matcher::Missing)
        .match_header("if-modified-since", Matcher::Missing)
        .with_status(503)
        .create_async()
        .await;

    let db = test_db();
    let (account, feed) =
        insert_local_account_and_feed(&db, &format!("{}{requested_path}", server.url()));
    let legacy_key = format!("local_feed:{}{legacy_path}", server.url());
    let last_success = "2026-12-01T10:00:00+00:00";
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "INSERT INTO sync_state
             (account_id, scope_key, etag, last_modified, last_success_at, error_count)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![
                account.id.as_ref(),
                legacy_key,
                LOCAL_ETAG_OLD,
                LOCAL_LAST_MODIFIED_OLD,
                last_success,
                2,
            ],
        )
        .unwrap();

    sync_local_feed(&db, &LocalProvider::new(), &account.id, &feed)
        .await
        .expect_err("the unavailable feed should record a fetch failure");
    failure.assert_async().await;

    let db_guard = db.lock().unwrap();
    let state = SqliteSyncStateRepository::new(db_guard.reader())
        .get_local_feed(&feed)
        .unwrap()
        .expect("the failure should be persisted");
    assert_ne!(state.scope_key, legacy_key);
    assert_eq!(state.last_success_at.as_deref(), Some(last_success));
    assert_eq!(state.error_count, 3);
    assert_eq!(state.etag, None);
    assert_eq!(state.last_modified, None);

    let statuses = crate::service::sync::local_feed::load_local_feed_sync_statuses(
        db_guard.reader(),
        &account.id,
    )
    .unwrap();
    assert_eq!(statuses.len(), 1);
    assert_eq!(statuses[0].last_success_at.as_deref(), Some(last_success));
    assert_eq!(statuses[0].error_count, 3);
}

#[test]
fn local_subscription_lookup_requires_both_feed_id_and_stored_url() {
    let db = test_db();
    let (account, feed) = insert_local_account_and_feed(&db, "https://example.com/feed?a=1&b=2");
    let db_guard = db.lock().unwrap();
    db_guard
        .writer()
        .execute(
            "INSERT INTO sync_state (account_id, scope_key, etag) VALUES (?1, ?2, ?3)",
            rusqlite::params![
                account.id.as_ref(),
                local_feed_scope_key(&feed).as_string(),
                LOCAL_ETAG_OLD,
            ],
        )
        .unwrap();

    let states = SqliteSyncStateRepository::new(db_guard.reader());
    let same_url_new_subscription = test_local_feed(&account.id, &feed.url);
    assert!(states
        .get_local_feed(&same_url_new_subscription)
        .unwrap()
        .is_none());
    let mut edited_feed = feed.clone();
    edited_feed.url = "https://example.com/feed?b=2&a=1".into();
    assert!(states.get_local_feed(&edited_feed).unwrap().is_none());
    let state = states.get_local_feed(&feed).unwrap().unwrap();
    assert_eq!(state.etag.as_deref(), Some(LOCAL_ETAG_OLD));
}

#[test]
fn review_regression_deleting_redirect_source_invalidates_orphaned_legacy_validators() {
    let db = test_db();
    let (account, source) = insert_local_account_and_feed(&db, "https://example.com/source");
    let subscribed = test_local_feed(&account.id, "https://example.com/subscribed?b=2&a=1");
    let db_guard = db.lock().unwrap();
    let feeds = SqliteFeedRepository::new(db_guard.writer());
    feeds.save(&subscribed).unwrap();

    let orphaned_key = "local_feed:https://example.com/destination";
    let subscribed_key = "local_feed:https://example.com/subscribed?a=1&b=2";
    for key in [
        "local_feed:https://example.com/source",
        orphaned_key,
        subscribed_key,
    ] {
        db_guard
            .writer()
            .execute(
                "INSERT INTO sync_state (account_id, scope_key, etag, last_modified, last_success_at)
                 VALUES (?1, ?2, ?3, ?4, '2026-12-01T10:00:00+00:00')",
                rusqlite::params![account.id.as_ref(), key, LOCAL_ETAG_OLD, LOCAL_LAST_MODIFIED_OLD],
            )
            .unwrap();
    }

    feeds
        .delete(&source.id)
        .expect("unsubscribe should clear detached validators");

    let states = SqliteSyncStateRepository::new(db_guard.reader());
    let orphaned = states.get(&account.id, orphaned_key).unwrap().unwrap();
    assert_eq!(orphaned.etag, None);
    assert_eq!(orphaned.last_modified, None);
    assert_eq!(
        orphaned.last_success_at.as_deref(),
        Some("2026-12-01T10:00:00+00:00")
    );
    let subscribed = states.get(&account.id, subscribed_key).unwrap().unwrap();
    assert_eq!(subscribed.etag.as_deref(), Some(LOCAL_ETAG_OLD));
    assert_eq!(
        subscribed.last_modified.as_deref(),
        Some(LOCAL_LAST_MODIFIED_OLD)
    );
}

#[test]
fn review_regression_feed_changes_keep_shared_legacy_health_for_sibling() {
    for delete in [true, false] {
        let db = test_db();
        let (account, changed) =
            insert_local_account_and_feed(&db, "https://EXAMPLE.com:443/feed.xml?b=2&a=1#source");
        let sibling = test_local_feed(&account.id, "https://example.com/feed.xml?a=1&b=2");
        let db_guard = db.lock().unwrap();
        let feeds = SqliteFeedRepository::new(db_guard.writer());
        feeds.save(&sibling).unwrap();

        let legacy_key = "local_feed:https://example.com/feed.xml?a=1&b=2";
        let last_success = "2026-12-01T10:00:00+00:00";
        db_guard
            .writer()
            .execute(
                "INSERT INTO sync_state (account_id, scope_key, etag, last_success_at, error_count)
                 VALUES (?1, ?2, ?3, ?4, 2)",
                rusqlite::params![
                    account.id.as_ref(),
                    legacy_key,
                    LOCAL_ETAG_OLD,
                    last_success
                ],
            )
            .unwrap();

        if delete {
            feeds.delete(&changed.id).unwrap();
        } else {
            feeds
                .update_url(&changed.id, "https://example.com/other.xml")
                .unwrap();
        }

        let legacy = SqliteSyncStateRepository::new(db_guard.reader())
            .get(&account.id, legacy_key)
            .unwrap()
            .expect("the sibling's legacy row should survive deleting or editing the other feed");
        assert_eq!(legacy.last_success_at.as_deref(), Some(last_success));
        assert_eq!(legacy.error_count, 2);
    }
}
