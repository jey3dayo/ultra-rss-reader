use super::*;

#[tokio::test]
async fn reconcile_greader_unread_counts_batch_recalculates_multiple_feeds_in_one_call() {
    let db = test_db();
    let account = test_account();
    let feed_a = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let feed_b = test_feed(&account.id, "feed/b", "https://example.com/b.rss");

    {
        let db_guard = db.lock().unwrap();
        let account_repo = SqliteAccountRepository::new(db_guard.writer());
        let feed_repo = SqliteFeedRepository::new(db_guard.writer());
        let article_repo = SqliteArticleRepository::new(db_guard.writer());
        account_repo.save(&account).unwrap();
        feed_repo.save(&feed_a).unwrap();
        feed_repo.save(&feed_b).unwrap();
        // Two unread articles per feed, while feeds.unread_count stays at the
        // stale default (0) until recalculation runs.
        article_repo
            .upsert(&[
                test_article(&feed_a.id, "a1", false),
                test_article(&feed_a.id, "a2", false),
                test_article(&feed_b.id, "b1", false),
                test_article(&feed_b.id, "b2", false),
            ])
            .unwrap();
        let state_repo = SqliteSyncStateRepository::new(db_guard.writer());
        for feed in [&feed_a, &feed_b] {
            state_repo
                .save(&SyncState {
                    account_id: account.id.clone(),
                    scope_key: SyncStateScopeKey::greader_unread_drift(
                        feed.remote_id.as_deref().unwrap(),
                    )
                    .as_string(),
                    timestamp_usec: None,
                    continuation: None,
                    etag: None,
                    last_modified: None,
                    last_success_at: Some(Utc::now().to_rfc3339()),
                    last_error: None,
                    error_count: 0,
                    next_retry_at: None,
                })
                .unwrap();
        }
    }

    // Server counts match the (stale) local column value of 0, so no per-feed
    // reconciliation network call is triggered; only the final batch
    // recalculate should run and correct the stored unread_count.
    let server_unread_counts =
        HashMap::from([("feed/a".to_string(), 0), ("feed/b".to_string(), 0)]);
    let provider = GReaderProvider::for_freshrss("http://localhost");

    let backfilled = reconcile_greader_unread_counts(
        &db,
        &provider,
        &account,
        &[feed_a.clone(), feed_b.clone()],
        &server_unread_counts,
        &[],
    )
    .await
    .unwrap();

    assert_eq!(backfilled, 0);

    let db_guard = db.lock().unwrap();
    let feed_repo = SqliteFeedRepository::new(db_guard.reader());
    assert_eq!(
        feed_repo
            .find_by_id(&feed_a.id)
            .unwrap()
            .unwrap()
            .unread_count,
        2,
        "feed A unread_count should be recalculated from its actual unread articles"
    );
    assert_eq!(
        feed_repo
            .find_by_id(&feed_b.id)
            .unwrap()
            .unwrap()
            .unread_count,
        2,
        "feed B unread_count should be recalculated from its actual unread articles"
    );
}

#[tokio::test]
async fn reconcile_greader_unread_counts_recalculates_earlier_feeds_when_a_later_feed_fails() {
    let db = test_db();
    let account = test_account();
    let feed_a = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let feed_b = test_feed(&account.id, "feed/b", "https://example.com/b.rss");

    {
        let db_guard = db.lock().unwrap();
        let account_repo = SqliteAccountRepository::new(db_guard.writer());
        let feed_repo = SqliteFeedRepository::new(db_guard.writer());
        account_repo.save(&account).unwrap();
        feed_repo.save(&feed_a).unwrap();
        feed_repo.save(&feed_b).unwrap();
    }

    let mut server = mockito::Server::new_async().await;
    server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_status(200)
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    // feed/a's stream-contents endpoint is mocked and succeeds, reporting two
    // unread entries for feed A.
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::Any)
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(r#"{"items": [{"id": "feed-a-entry-1"}, {"id": "feed-a-entry-2"}]}"#)
        .create_async()
        .await;
    // feed/b's stream-contents endpoint is intentionally left unmocked, so the
    // request fails (mockito returns 501 for unmatched routes).

    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("password".to_string()),
            token: Some("user".to_string()),
        })
        .await
        .unwrap();

    // Both feeds start at the stale local unread_count of 0 (from feed_repo.save
    // above) and disagree with the server counts below, so both are queued for
    // per-feed reconciliation; feed_b's reconciliation will fail.
    let server_unread_counts =
        HashMap::from([("feed/a".to_string(), 2), ("feed/b".to_string(), 2)]);

    let result = reconcile_greader_unread_counts(
        &db,
        &provider,
        &account,
        &[feed_a.clone(), feed_b.clone()],
        &server_unread_counts,
        &[],
    )
    .await;

    assert!(
        result.is_err(),
        "reconciliation should surface feed_b's failure to the caller"
    );

    let db_guard = db.lock().unwrap();
    let feed_repo = SqliteFeedRepository::new(db_guard.reader());
    assert_eq!(
        feed_repo
            .find_by_id(&feed_a.id)
            .unwrap()
            .unwrap()
            .unread_count,
        2,
        "feed A should still be recalculated from its actual unread articles \
         even though feed B's reconciliation failed afterward"
    );
}

#[tokio::test]
async fn reconcile_greader_unread_state_does_not_mark_read_when_stream_fails_midway() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);

    let mut server = mockito::Server::new_async().await;
    server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_status(200)
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::AllOf(vec![
            mockito::Matcher::UrlEncoded("output".into(), "json".into()),
            mockito::Matcher::UrlEncoded("n".into(), "200".into()),
            mockito::Matcher::UrlEncoded("xt".into(), "user/-/state/com.google/read".into()),
        ]))
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(r#"{"items": [{"id": "remote-page-1"}], "continuation": "page-2"}"#)
        .expect(1)
        .create_async()
        .await;
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::AllOf(vec![
            mockito::Matcher::UrlEncoded("output".into(), "json".into()),
            mockito::Matcher::UrlEncoded("n".into(), "200".into()),
            mockito::Matcher::UrlEncoded("xt".into(), "user/-/state/com.google/read".into()),
            mockito::Matcher::UrlEncoded("c".into(), "page-2".into()),
        ]))
        .with_status(503)
        .with_body("temporarily unavailable")
        .create_async()
        .await;

    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("password".to_string()),
            token: Some("user".to_string()),
        })
        .await
        .unwrap();

    let mut outcome = ReconcileOutcome::SkippedIncomplete;
    let result = reconcile_greader_unread_state_for_feed(
        &db,
        &provider,
        &account,
        &feed,
        2,
        &[],
        &mut outcome,
    )
    .await;
    assert!(
        result.is_err(),
        "a mid-stream provider error must be observable"
    );
    assert_article_is_unread(&db, &feed, &local_article.id);
}

#[tokio::test]
async fn reconcile_greader_unread_state_does_not_mark_read_for_empty_stream() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);

    let mut server = mockito::Server::new_async().await;
    server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_status(200)
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::UrlEncoded(
            "xt".into(),
            "user/-/state/com.google/read".into(),
        ))
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(r#"{"items": []}"#)
        .create_async()
        .await;

    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("password".to_string()),
            token: Some("user".to_string()),
        })
        .await
        .unwrap();

    let mut outcome = ReconcileOutcome::SkippedIncomplete;
    let result = reconcile_greader_unread_state_for_feed(
        &db,
        &provider,
        &account,
        &feed,
        1,
        &[],
        &mut outcome,
    )
    .await;
    assert!(
        result.is_ok(),
        "an empty snapshot should be a warning-only no-op when its count is inconsistent"
    );
    assert_article_is_unread(&db, &feed, &local_article.id);
}

#[tokio::test]
async fn reconcile_greader_unread_state_does_not_mark_read_when_count_mismatches() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);

    let mut server = mockito::Server::new_async().await;
    server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_status(200)
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::UrlEncoded(
            "xt".into(),
            "user/-/state/com.google/read".into(),
        ))
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(r#"{"items": [{"id": "remote-only"}]}"#)
        .create_async()
        .await;

    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("password".to_string()),
            token: Some("user".to_string()),
        })
        .await
        .unwrap();

    let mut outcome = ReconcileOutcome::SkippedIncomplete;
    let result = reconcile_greader_unread_state_for_feed(
        &db,
        &provider,
        &account,
        &feed,
        2,
        &[],
        &mut outcome,
    )
    .await;
    assert!(
        result.is_ok(),
        "a remote count mismatch should be a warning-only no-op"
    );
    assert_article_is_unread(&db, &feed, &local_article.id);
}
