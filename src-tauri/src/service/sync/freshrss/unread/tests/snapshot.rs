use super::*;

#[tokio::test]
async fn reconcile_greader_unread_counts_skips_empty_page_with_continuation() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);

    let mut server = mockito::Server::new_async().await;
    let unread_stream_mock = server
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
        .with_body(r#"{"items": [], "continuation": "page-2"}"#)
        .create_async()
        .await;
    let provider = authenticated_provider(&mut server).await;

    let backfilled = reconcile_greader_unread_counts(
        &db,
        &provider,
        &account,
        std::slice::from_ref(&feed),
        &HashMap::from([("feed/a".to_string(), 1)]),
        &[],
    )
    .await
    .unwrap();

    assert_eq!(backfilled, 0);
    unread_stream_mock.assert_async().await;
    assert_article_is_unread(&db, &feed, &local_article.id);
}

#[tokio::test]
async fn reconcile_greader_unread_state_skips_repeated_continuation() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);

    let mut server = mockito::Server::new_async().await;
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::AllOf(vec![
            mockito::Matcher::UrlEncoded("xt".into(), "user/-/state/com.google/read".into()),
            mockito::Matcher::UrlEncoded("output".into(), "json".into()),
        ]))
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(stream_items_response(["remote-page-1"], Some("same-page")))
        .create_async()
        .await;
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::AllOf(vec![
            mockito::Matcher::UrlEncoded("xt".into(), "user/-/state/com.google/read".into()),
            mockito::Matcher::UrlEncoded("c".into(), "same-page".into()),
        ]))
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(stream_items_response(["remote-page-2"], Some("same-page")))
        .create_async()
        .await;
    let provider = authenticated_provider(&mut server).await;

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

    assert!(result.is_ok());
    assert!(matches!(outcome, ReconcileOutcome::SkippedIncomplete));
    assert_article_is_unread(&db, &feed, &local_article.id);
}

#[tokio::test]
async fn reconcile_greader_unread_state_skips_full_page_without_continuation() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);
    let ids = (0..200)
        .map(|index| format!("full-page-{index}"))
        .collect::<Vec<_>>();

    let mut server = mockito::Server::new_async().await;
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
        .with_body(stream_items_response(&ids, None))
        .create_async()
        .await;
    let provider = authenticated_provider(&mut server).await;

    let mut outcome = ReconcileOutcome::SkippedIncomplete;
    let result = reconcile_greader_unread_state_for_feed(
        &db,
        &provider,
        &account,
        &feed,
        200,
        &[],
        &mut outcome,
    )
    .await;

    assert!(result.is_ok());
    assert!(matches!(outcome, ReconcileOutcome::SkippedIncomplete));
    assert_article_is_unread(&db, &feed, &local_article.id);
}

#[tokio::test]
async fn reconcile_greader_unread_state_skips_when_snapshot_id_set_changes() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);
    let response_count = Arc::new(AtomicUsize::new(0));

    let mut server = mockito::Server::new_async().await;
    let response_count_for_mock = Arc::clone(&response_count);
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
        .with_body_from_request(move |_| {
            if response_count_for_mock.fetch_add(1, Ordering::SeqCst) == 0 {
                stream_items_response(["remote-stable", "remote-old"], None)
            } else {
                stream_items_response(["remote-stable", "remote-new"], None)
            }
            .into_bytes()
        })
        .create_async()
        .await;
    let provider = authenticated_provider(&mut server).await;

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

    assert!(result.is_ok());
    assert!(matches!(outcome, ReconcileOutcome::SkippedIncomplete));
    assert_eq!(response_count.load(Ordering::SeqCst), 2);
    assert_article_is_unread(&db, &feed, &local_article.id);
}

#[tokio::test]
async fn reconcile_greader_unread_state_skips_duplicate_ids_across_pages() {
    let db = test_db();
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let local_article = save_unread_fixture(&db, &account, &feed);

    let mut server = mockito::Server::new_async().await;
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
        .with_body(stream_items_response(["duplicate-id"], Some("page-2")))
        .create_async()
        .await;
    server
        .mock(
            "GET",
            "/api/greader.php/reader/api/0/stream/contents/feed%2Fa",
        )
        .match_query(mockito::Matcher::AllOf(vec![
            mockito::Matcher::UrlEncoded("xt".into(), "user/-/state/com.google/read".into()),
            mockito::Matcher::UrlEncoded("c".into(), "page-2".into()),
        ]))
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(stream_items_response(["duplicate-id"], None))
        .create_async()
        .await;
    let provider = authenticated_provider(&mut server).await;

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

    assert!(result.is_ok());
    assert!(matches!(outcome, ReconcileOutcome::SkippedIncomplete));
    assert_article_is_unread(&db, &feed, &local_article.id);
}

#[tokio::test]
async fn unread_snapshot_scan_is_incomplete_when_entry_limit_is_exceeded() {
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let ids = (0..=MAX_UNREAD_RECONCILE_ENTRIES)
        .map(|index| format!("entry-{index}"))
        .collect::<Vec<_>>();

    let mut server = mockito::Server::new_async().await;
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
        .with_body(stream_items_response(&ids, None))
        .create_async()
        .await;
    let provider = authenticated_provider(&mut server).await;

    let scan = scan_greader_unread_pages(&provider, &account, &feed, "feed/a", 0)
        .await
        .expect("an oversized unread page should be reported as incomplete, not as an error");
    let PageScan::Incomplete(incomplete) = scan else {
        panic!("an unread page above the entry limit should not produce a complete snapshot");
    };
    assert_eq!(incomplete.reason, "entry_limit");
    assert_eq!(incomplete.page, 1);
    assert_eq!(incomplete.entries, MAX_UNREAD_RECONCILE_ENTRIES + 1);

    let snapshot = fetch_greader_unread_snapshot_once(&provider, &account, &feed, 0).await;
    assert!(matches!(snapshot, Ok(None)));
}

#[tokio::test]
async fn unread_snapshot_scan_is_incomplete_when_page_limit_is_reached() {
    let account = test_account();
    let feed = test_feed(&account.id, "feed/a", "https://example.com/a.rss");
    let request_count = Arc::new(AtomicUsize::new(0));

    let mut server = mockito::Server::new_async().await;
    let request_count_for_mock = Arc::clone(&request_count);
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
        .with_body_from_request(move |_| {
            let page = request_count_for_mock.fetch_add(1, Ordering::SeqCst) + 1;
            stream_items_response([format!("page-{page}")], Some(&format!("cursor-{page}")))
                .into_bytes()
        })
        .create_async()
        .await;
    let provider = authenticated_provider(&mut server).await;

    let server_unread_count =
        i32::try_from(MAX_UNREAD_RECONCILE_PAGES).expect("page limit should fit in i32");
    let scan = scan_greader_unread_pages(&provider, &account, &feed, "feed/a", server_unread_count)
        .await
        .expect("reaching the page limit should be reported as incomplete, not as an error");
    let PageScan::Incomplete(incomplete) = scan else {
        panic!("reaching the page limit should not produce a complete snapshot");
    };
    assert_eq!(incomplete.reason, "page_limit");
    assert_eq!(incomplete.page, MAX_UNREAD_RECONCILE_PAGES);
    assert_eq!(incomplete.entries, MAX_UNREAD_RECONCILE_PAGES);
    assert_eq!(
        request_count.load(Ordering::SeqCst),
        MAX_UNREAD_RECONCILE_PAGES
    );
}

fn cursor_with_continuation(continuation: Option<&str>) -> SyncCursor {
    SyncCursor {
        continuation: continuation.map(str::to_string),
        since: None,
        etag: None,
        last_modified: None,
    }
}

#[test]
fn next_unread_cursor_reports_missing_continuation_without_cursor() {
    let reason = next_unread_cursor(1, None).expect_err("a missing cursor should be incomplete");

    assert_eq!(reason, "missing_continuation");
}

#[test]
fn next_unread_cursor_reports_missing_continuation_for_cursor_without_continuation() {
    let reason = next_unread_cursor(1, Some(cursor_with_continuation(None)))
        .expect_err("a cursor without continuation should be incomplete");

    assert_eq!(reason, "missing_continuation");
}

#[test]
fn next_unread_cursor_returns_cursor_with_continuation() {
    let cursor = next_unread_cursor(1, Some(cursor_with_continuation(Some("next"))))
        .expect("a cursor with continuation should continue the scan");

    assert_eq!(cursor.continuation.as_deref(), Some("next"));
}
