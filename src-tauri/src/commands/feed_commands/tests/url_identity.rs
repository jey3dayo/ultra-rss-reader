use super::fixtures::*;
use super::*;
use crate::commands::opml_commands::import_opml_in_db;
use crate::domain::feed::feed_url_identity;
use crate::infra::opml::OpmlFeed;

const LEGACY_URLS: [&str; 4] = [
    "https://example.com/feed.xml",
    "https://EXAMPLE.COM/feed.xml",
    "https://example.com:443/feed.xml",
    "https://example.com/feed.xml#old",
];

const RAW_URL_PAIRS: [(&str, &str); 3] = [
    ("https://example.com/feed/%2e", "https://example.com/feed/"),
    ("https://example.com", "https://example.com/"),
    (
        "https://example.com/feed?q='",
        "https://example.com/feed?q=%27",
    ),
];

#[test]
fn feed_url_identity_ignores_url_parser_whitespace() {
    let url = "https://example.com/%7EFeed?q='";
    let expected = feed_url_identity(url);
    assert!(expected.is_some());
    for variant in [
        "\u{1f} https://example.com/%7EFeed?q=' \u{1f}",
        "htt\tps://exa\nmple.com/%7EFe\red?q=\n'",
        "https://example.com/%7EFeed?q='\t\r\n",
    ] {
        assert_eq!(feed_url_identity(variant), expected, "{variant:?}");
    }
}

#[tokio::test]
async fn adding_feed_preserves_raw_url_and_rejects_an_existing_raw_duplicate() {
    let mut server = mockito::Server::new_async().await;
    let feed_request = server
        .mock("GET", "/feed.xml")
        .match_query(Matcher::UrlEncoded("q".to_string(), "'".to_string()))
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_body(SAMPLE_RSS)
        .expect_at_least(1)
        .create_async()
        .await;
    let raw_url = format!("{}/feed.xml?q='", server.url());
    let encoded_url = format!("{}/feed.xml?q=%27", server.url());
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let existing_id = insert_test_feed_with_url(&db, &account_id, &raw_url);
    let db = Mutex::new(db);
    let provider = LocalProvider::new();

    let duplicate =
        add_local_feed_with_provider(&db, account_id.0.clone(), raw_url.clone(), &provider)
            .await
            .expect_err("adding the stored raw URL should be rejected as a duplicate");
    assert!(
        matches!(duplicate, AppError::UserVisible { message } if message == "Feed URL is already subscribed")
    );

    let added =
        add_local_feed_with_provider(&db, account_id.0.clone(), encoded_url.clone(), &provider)
            .await
            .expect("an explicitly encoded query is a distinct feed URL");
    assert_eq!(added.url, encoded_url);
    feed_request.assert_async().await;
    let db = db.lock().unwrap();
    let repo = SqliteFeedRepository::new(db.reader());
    let mut urls = repo
        .find_by_account(&account_id)
        .unwrap()
        .into_iter()
        .map(|feed| feed.url)
        .collect::<Vec<_>>();
    urls.sort();
    assert_eq!(urls, [encoded_url, raw_url.clone()]);
    assert_eq!(repo.find_by_id(&existing_id).unwrap().unwrap().url, raw_url);
}

#[tokio::test]
async fn subscription_add_update_and_opml_agree_on_raw_queries() {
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
    let raw_url = format!("{}/feed.xml?q='", server.url());
    let encoded_url = format!("{}/feed.xml?q=%27", server.url());
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let feeds = [&encoded_url, &raw_url].map(|url| OpmlFeed {
        title: "Feed".to_string(),
        xml_url: url.clone(),
        html_url: None,
        folder: None,
    });
    let encoded = import_opml_in_db(&db, &feeds[..1], account_id.0.clone()).unwrap();
    assert_eq!(encoded[0].url, encoded_url);

    let db = Mutex::new(db);
    let provider = LocalProvider::new();
    let added = add_local_feed_with_provider(&db, account_id.0.clone(), raw_url.clone(), &provider)
        .await
        .expect("the raw query should coexist with the encoded query imported from OPML");
    assert_eq!(added.url, raw_url);

    let amended_url = format!("{raw_url}#edited");
    update_feed_url_with_boundary(
        &db,
        &AtomicBool::new(false),
        added.id.clone(),
        amended_url.clone(),
    )
    .expect("editing the raw URL's fragment should succeed");
    let error = update_feed_url_with_boundary(
        &db,
        &AtomicBool::new(false),
        encoded[0].id.clone(),
        raw_url.clone(),
    )
    .expect_err("the edited URL should still block moving another subscription to the raw URL");
    assert!(matches!(
        error,
        AppError::UserVisible { message } if message == "Feed URL is already subscribed"
    ));

    request.assert_async().await;
    let db = db.lock().unwrap();
    let imported = import_opml_in_db(&db, &feeds, account_id.0.clone()).unwrap();
    assert!(imported.is_empty());
    let repo = SqliteFeedRepository::new(db.reader());
    let mut urls = repo
        .find_by_account(&account_id)
        .unwrap()
        .into_iter()
        .map(|feed| feed.url)
        .collect::<Vec<_>>();
    urls.sort();
    assert_eq!(urls, [encoded_url, amended_url]);
}

#[test]
fn feed_url_identity_preserves_raw_path_and_query() {
    let urls = RAW_URL_PAIRS
        .into_iter()
        .flat_map(|(left, right)| [left, right]);
    assert_eq!(
        urls.clone().map(feed_url_identity).collect::<Vec<_>>(),
        urls.map(|url| Some(url.to_string())).collect::<Vec<_>>()
    );
}

#[test]
fn updating_feed_url_preserves_raw_path_and_query_without_conflicts() {
    let updates = RAW_URL_PAIRS
        .into_iter()
        .flat_map(|(left, right)| [(left, right), (right, left)]);
    let outcomes = updates
        .clone()
        .map(|(existing, replacement)| {
            let db = test_db();
            let account_id = insert_test_account(&db, "Primary");
            let existing_id = insert_test_feed_with_url(&db, &account_id, existing);
            let edited_id = insert_test_feed_with_url(&db, &account_id, "https://example.com/old");
            let db = Mutex::new(db);

            let result = update_feed_url_with_boundary(
                &db,
                &AtomicBool::new(false),
                edited_id.0.clone(),
                replacement.to_string(),
            );
            let db = db.lock().unwrap();
            let repo = SqliteFeedRepository::new(db.reader());
            let existing_url = repo.find_by_id(&existing_id).unwrap().unwrap().url;
            let edited_url = repo.find_by_id(&edited_id).unwrap().unwrap().url;
            (
                result.map_err(|error| error.to_string()),
                existing_url,
                edited_url,
            )
        })
        .collect::<Vec<_>>();
    let expected = updates
        .map(|(existing, replacement)| (Ok(()), existing.to_string(), replacement.to_string()))
        .collect::<Vec<_>>();
    assert_eq!(outcomes, expected);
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
            "https://user:dummy:pass@example.com:08443/feed",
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
