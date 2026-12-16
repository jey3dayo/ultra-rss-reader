use super::*;
use crate::domain::local_account_sync::normalize_feed_url;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::repository::feed::FeedRepository;

const FEED_WITH_TRAILING_WHITESPACE: &str = r#"<opml version="2.0">
<body><outline text="Feed" type="rss" xmlUrl="https://8.8.8.8/feed&#xA0;"/></body>
</opml>"#;

#[test]
fn import_trims_unicode_whitespace_before_persisting_the_sync_url() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let db = Mutex::new(db);
    let imported = import_opml_inner(
        &db,
        &AtomicBool::new(false),
        FEED_WITH_TRAILING_WHITESPACE,
        account_id.0.clone(),
    )
    .unwrap();
    assert_eq!(imported.feeds.len(), 1);
    assert_eq!(imported.duplicate_count, 0);

    let db = db.lock().unwrap();
    let feeds = SqliteFeedRepository::new(db.reader())
        .find_by_account(&account_id)
        .unwrap();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].url, "https://8.8.8.8/feed");
    assert_eq!(
        normalize_feed_url(&feeds[0].url).unwrap(),
        normalize_feed_url("https://8.8.8.8/feed\u{a0}").unwrap()
    );
}

#[test]
fn import_skips_a_padded_url_when_the_trimmed_feed_already_exists() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let existing_id = insert_test_feed(&db, &account_id, None, "Existing", "https://8.8.8.8/feed");
    let db = Mutex::new(db);
    let imported = import_opml_inner(
        &db,
        &AtomicBool::new(false),
        FEED_WITH_TRAILING_WHITESPACE,
        account_id.0.clone(),
    )
    .unwrap();

    assert!(imported.feeds.is_empty());
    assert_eq!(imported.duplicate_count, 1);
    let db = db.lock().unwrap();
    let feeds = SqliteFeedRepository::new(db.reader())
        .find_by_account(&account_id)
        .unwrap();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].id, existing_id);
}

#[test]
fn import_persists_site_url_without_embedded_tabs_or_line_breaks() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let db = Mutex::new(db);
    let opml = r#"<opml version="2.0"><body>
  <outline text="Feed" type="rss" xmlUrl="https://8.8.8.8/feed" htmlUrl="https://8.8.8.8/s&#9;i&#10;t&#13;e"/>
</body></opml>"#;

    import_opml_inner(&db, &AtomicBool::new(false), opml, account_id.0.clone()).unwrap();

    let db = db.lock().unwrap();
    let feeds = SqliteFeedRepository::new(db.reader())
        .find_by_account(&account_id)
        .unwrap();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].site_url, "https://8.8.8.8/site");
}

#[test]
fn import_serializes_feed_urls_and_keeps_distinct_subscriptions() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let opml = r#"<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <body>
    <outline text="First" type="rss" xmlUrl="HTTPS://8.8.8.8:443/%7Efeed/%2e?b=2&amp;a=1&amp;q='#first"/>
    <outline text="Duplicate" type="rss" xmlUrl="https://8.8.8.8/%7Efeed/?b=2&amp;a=1&amp;q=%27#second"/>
    <outline text="No slash" type="rss" xmlUrl="https://8.8.8.8/%7Efeed?b=2&amp;a=1&amp;q=%27"/>
    <outline text="Reordered query" type="rss" xmlUrl="https://8.8.8.8/%7Efeed/?a=1&amp;b=2&amp;q=%27"/>
    <outline text="Unescaped path" type="rss" xmlUrl="https://8.8.8.8/~feed/?b=2&amp;a=1&amp;q=%27"/>
  </body>
</opml>"#;

    let db = Mutex::new(db);
    let imported = import_opml_inner(&db, &AtomicBool::new(false), opml, account_id.0).unwrap();

    assert_eq!(imported.duplicate_count, 1);
    assert_eq!(
        imported
            .feeds
            .iter()
            .map(|feed| (feed.title.as_str(), feed.url.as_str()))
            .collect::<Vec<_>>(),
        [
            ("First", "https://8.8.8.8/%7Efeed/?b=2&a=1&q=%27#first"),
            ("No slash", "https://8.8.8.8/%7Efeed?b=2&a=1&q=%27"),
            ("Reordered query", "https://8.8.8.8/%7Efeed/?a=1&b=2&q=%27"),
            ("Unescaped path", "https://8.8.8.8/~feed/?b=2&a=1&q=%27"),
        ]
    );
}
