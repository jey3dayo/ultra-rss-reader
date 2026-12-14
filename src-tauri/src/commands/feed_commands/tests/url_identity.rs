use super::fixtures::*;
use super::*;
use crate::domain::feed::feed_url_identity;

const LEGACY_URLS: [&str; 4] = [
    "https://example.com/feed.xml",
    "https://EXAMPLE.COM/feed.xml",
    "https://example.com:443/feed.xml",
    "https://example.com/feed.xml#old",
];

#[test]
fn feed_url_identity_trims_unicode_whitespace_and_uses_parser_preprocessing() {
    let url = "https://example.com/%7EFeed?q='";
    let expected = feed_url_identity(url);
    assert!(expected.is_some());
    for variant in [
        "\u{1f} https://example.com/%7EFeed?q=' \u{1f}",
        "htt\tps://exa\nmple.com/%7EFe\red?q=\n'",
        "https://example.com/%7EFeed?q='\t\r\n",
        "\u{a0}https://example.com/%7EFeed?q='\u{a0}",
    ] {
        assert_eq!(feed_url_identity(variant), expected, "{variant:?}");
    }
}

#[tokio::test]
async fn adding_feed_trims_unicode_whitespace_before_request_and_save() {
    let mut server = mockito::Server::new_async().await;
    let request = server
        .mock("GET", "/feed.xml")
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_body(SAMPLE_RSS)
        .expect_at_least(1)
        .create_async()
        .await;
    let url = format!("{}/feed.xml", server.url());
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let db = Mutex::new(db);

    let added = add_local_feed_with_db(&db, account_id.0, format!("{url}\u{a0}"))
        .await
        .expect("the request should use the trimmed feed URL");

    assert_eq!(added.url, url);
    assert_eq!(added.remote_id.as_deref(), Some(url.as_str()));
    request.assert_async().await;
}

#[tokio::test]
async fn adding_feed_serializes_urls_and_checks_equivalent_existing_feeds() {
    let mut server = mockito::Server::new_async().await;
    let request = server
        .mock("GET", "/feed.xml")
        .match_query(Matcher::UrlEncoded("q".to_string(), "'".to_string()))
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_body(SAMPLE_RSS)
        .expect_at_least(1)
        .create_async()
        .await;
    let entered_url = format!("{}/feed.xml?q='", server.url());
    let serialized_url = format!("{}/feed.xml?q=%27", server.url());
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let other_account_id = insert_test_account(&db, "Other");
    let existing_id = insert_test_feed_with_url(&db, &account_id, &entered_url);
    let db = Mutex::new(db);
    let provider = LocalProvider::new();

    let duplicate =
        add_local_feed_with_provider(&db, account_id.0, serialized_url.clone(), &provider)
            .await
            .expect_err("the serialized URL should match the legacy spelling in the same account");
    assert!(matches!(
        duplicate,
        AppError::UserVisible { message } if message == "Feed URL is already subscribed"
    ));

    let added =
        add_local_feed_with_provider(&db, other_account_id.0, entered_url.clone(), &provider)
            .await
            .expect("the URL should be available in the other account");
    assert_eq!(added.url, serialized_url);
    assert_eq!(added.remote_id.as_deref(), Some(serialized_url.as_str()));
    request.assert_async().await;

    let db = db.lock().unwrap();
    let repo = SqliteFeedRepository::new(db.reader());
    assert_eq!(
        repo.find_by_id(&existing_id).unwrap().unwrap().url,
        entered_url
    );
}

#[test]
fn feed_url_identity_uses_the_url_parsers_canonical_spelling() {
    for (first, second) in [
        ("https://example.com/feed/%2e", "https://example.com/feed/"),
        ("https://example.com", "https://example.com/"),
        (
            "https://example.com/feed?q='",
            "https://example.com/feed?q=%27",
        ),
    ] {
        let key = feed_url_identity(first);
        assert!(key.is_some());
        assert_eq!(key, feed_url_identity(second));
    }
}

#[test]
fn updating_feed_url_checks_and_persists_the_serialized_url() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let entered_url = "https://example.com/feed?q='\u{a0}";
    let serialized_url = "https://example.com/feed?q=%27";
    let existing_id = insert_test_feed_with_url(&db, &account_id, entered_url);
    let edited_id = insert_test_feed_with_url(&db, &account_id, "https://example.com/old");
    let db = Mutex::new(db);
    let syncing = AtomicBool::new(false);

    let duplicate =
        update_feed_url_with_boundary(&db, &syncing, edited_id.0, serialized_url.to_string())
            .expect_err("editing another feed to the serialized URL should report a duplicate");
    assert!(matches!(
        duplicate,
        AppError::UserVisible { message } if message == "Feed URL is already subscribed"
    ));

    update_feed_url_with_boundary(
        &db,
        &syncing,
        existing_id.0.clone(),
        entered_url.to_string(),
    )
    .expect("editing the feed itself should serialize its URL");
    let db = db.lock().unwrap();
    let repo = SqliteFeedRepository::new(db.reader());
    let stored = repo.find_by_id(&existing_id).unwrap().unwrap();
    assert_eq!(stored.url, serialized_url);
    assert_eq!(stored.remote_id.as_deref(), Some(serialized_url));
}

#[test]
fn subscription_add_checks_urls_within_one_account() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let other_account_id = insert_test_account(&db, "Other");
    insert_test_feed_with_url(&db, &account_id, LEGACY_URLS[1]);

    for url in LEGACY_URLS {
        let error = validate_add_local_feed_duplicate_url_in_db(&db, &account_id, url)
            .expect_err("an equivalent URL in the same account should be rejected");
        assert!(matches!(
            error,
            AppError::UserVisible { message } if message == "Feed URL is already subscribed"
        ));
    }
    assert!(
        validate_add_local_feed_duplicate_url_in_db(&db, &other_account_id, LEGACY_URLS[0]).is_ok()
    );
}

#[test]
fn updating_feed_url_checks_other_feeds_in_the_account() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let feed_id = insert_test_feed_with_url(&db, &account_id, "https://example.com/old.xml");
    insert_test_feed_with_url(&db, &account_id, LEGACY_URLS[1]);
    let db = Mutex::new(db);

    let error = update_feed_url_with_boundary(
        &db,
        &AtomicBool::new(false),
        feed_id.0.clone(),
        "https://EXAMPLE.COM:443/feed.xml#new".to_string(),
    )
    .expect_err("another feed already uses an equivalent URL");
    assert!(matches!(
        error,
        AppError::UserVisible { message } if message == "Feed URL is already subscribed"
    ));

    let db = db.lock().unwrap();
    let repo = SqliteFeedRepository::new(db.reader());
    let stored = repo.find_by_id(&feed_id).unwrap().unwrap();
    assert_eq!(stored.url, "https://example.com/old.xml");
}

#[test]
fn four_legacy_spellings_can_coexist() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let feed_ids = LEGACY_URLS.map(|url| insert_test_feed_with_url(&db, &account_id, url));
    let db = Mutex::new(db);

    let error = update_feed_url_with_boundary(
        &db,
        &AtomicBool::new(false),
        feed_ids[0].0.clone(),
        "https://example.com/feed.xml#new".to_string(),
    )
    .expect_err(
        "equivalent legacy feeds should block the update even when the feed itself matches",
    );
    assert!(matches!(
        error,
        AppError::UserVisible { message } if message == "Feed URL is already subscribed"
    ));

    let db = db.lock().unwrap();
    let repo = SqliteFeedRepository::new(db.reader());
    assert_eq!(repo.find_by_account(&account_id).unwrap().len(), 4);
    for (id, url) in feed_ids.iter().zip(LEGACY_URLS) {
        let stored = repo.find_by_id(id).unwrap().unwrap();
        assert_eq!(stored.url, url);
    }
}

#[test]
fn updating_feed_url_allows_the_same_feed_and_matches_only_within_its_account() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let other_account_id = insert_test_account(&db, "Other");
    let feed_id = insert_test_feed_with_url(&db, &account_id, LEGACY_URLS[1]);
    insert_test_feed_with_url(&db, &other_account_id, LEGACY_URLS[3]);
    let db = Mutex::new(db);

    update_feed_url_with_boundary(
        &db,
        &AtomicBool::new(false),
        feed_id.0.clone(),
        LEGACY_URLS[3].to_string(),
    )
    .expect("only this feed matches in the same account");

    let db = db.lock().unwrap();
    let repo = SqliteFeedRepository::new(db.reader());
    let stored = repo.find_by_id(&feed_id).unwrap().unwrap();
    assert_eq!(stored.url, LEGACY_URLS[3]);
}

#[test]
fn feed_url_identity_normalizes_http_url_spellings() {
    for (url, expected) in [
        ("HTTP://EXAMPLE.COM:80/feed#x", "http://example.com/feed"),
        ("https://EXAMPLE.COM:443/feed#", "https://example.com/feed"),
        (
            "https://bücher.example/feed",
            "https://xn--bcher-kva.example/feed",
        ),
        (
            "https://[2001:DB8::1]:443/feed#x",
            "https://[2001:db8::1]/feed",
        ),
        (
            "https://user:dummy@EXAMPLE.COM:443/feed#x",
            "https://user:dummy@example.com/feed",
        ),
        (
            "https://user:dummy:pass@EXAMPLE.COM:08443/feed#x",
            "https://user:dummy%3Apass@example.com:8443/feed",
        ),
    ] {
        assert_eq!(feed_url_identity(url).as_deref(), Some(expected), "{url}");
    }
}

#[test]
fn feed_url_identity_keeps_distinct_feed_urls() {
    let base = feed_url_identity("https://example.com/~feed?b=2&a=1");
    assert!(base.is_some());
    for url in [
        "http://example.com/~feed?b=2&a=1",
        "https://www.example.com/~feed?b=2&a=1",
        "https://example.com:8443/~feed?b=2&a=1",
        "https://example.com/~feed/?b=2&a=1",
        "https://example.com/~feed?a=1&b=2",
        "https://example.com/~feed?b=2&a=3",
        "https://example.com/%7Efeed?b=2&a=1",
        "https://user@example.com/~feed?b=2&a=1",
    ] {
        let key = feed_url_identity(url);
        assert!(key.is_some(), "{url}");
        assert_ne!(key, base, "{url}");
    }
    assert_ne!(
        feed_url_identity("https://example.com/%7Efeed"),
        feed_url_identity("https://example.com/%7efeed")
    );
}

#[test]
fn feed_url_identity_rejects_invalid_or_non_http_inputs() {
    for input in [
        "",
        " ",
        "not a URL",
        "https://",
        "https://example.com:bad",
        "ftp://example.com/feed",
        "file:///feed",
    ] {
        assert_eq!(feed_url_identity(input), None, "{input}");
    }
}

#[test]
fn updating_feed_url_clears_orphaned_legacy_validators_at_destination() {
    use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
    use crate::repository::sync_state::SyncStateRepository;

    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let feed_id = insert_test_feed_with_url(&db, &account_id, "https://example.com/old.xml");
    let destination = "https://example.com/destination.xml?b=2&a=1";
    let destination_key = "local_feed:https://example.com/destination.xml?a=1&b=2";
    let unrelated_key = "local_feed:https://example.com/unrelated.xml";
    let last_success = "2026-12-01T10:00:00+00:00";
    let etag = "\"legacy-etag\"";
    let last_modified = "Thu, 02 Jan 2025 00:00:00 GMT";
    for key in [destination_key, unrelated_key] {
        db.writer()
            .execute(
                "INSERT INTO sync_state (account_id, scope_key, etag, last_modified, last_success_at, error_count)
                 VALUES (?1, ?2, ?3, ?4, ?5, 2)",
                params![account_id.as_ref(), key, etag, last_modified, last_success],
            )
            .unwrap();
    }
    let db = Mutex::new(db);

    update_feed_url_with_boundary(&db, &AtomicBool::new(false), feed_id.0, destination.into())
        .expect("the feed should be moved to the redirect destination");

    let db = db.lock().unwrap();
    let states = SqliteSyncStateRepository::new(db.reader());
    let legacy = states.get(&account_id, destination_key).unwrap().unwrap();
    assert_eq!(legacy.etag, None);
    assert_eq!(legacy.last_modified, None);
    assert_eq!(legacy.last_success_at.as_deref(), Some(last_success));
    assert_eq!(legacy.error_count, 2);
    let unrelated = states.get(&account_id, unrelated_key).unwrap().unwrap();
    assert_eq!(unrelated.etag.as_deref(), Some(etag));
    assert_eq!(unrelated.last_modified.as_deref(), Some(last_modified));
}
