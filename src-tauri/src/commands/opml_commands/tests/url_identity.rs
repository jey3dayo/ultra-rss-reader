use super::*;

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

    assert_eq!(
        imported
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
