use super::*;

#[test]
fn import_preserves_raw_path_and_query_in_one_opml() {
    let db = test_db();
    let account_id = insert_test_account(&db, "Primary");
    let urls = [
        "https://example.com/feed/%2e",
        "https://example.com/feed/",
        "https://example.com",
        "https://example.com/",
        "https://example.com/feed?q='",
        "https://example.com/feed?q=%27",
    ];
    let parsed = urls.map(|url| OpmlFeed {
        title: "Feed".to_string(),
        xml_url: url.to_string(),
        html_url: None,
        folder: None,
    });

    let imported = import_opml_in_db(&db, &parsed, account_id.0).unwrap();

    assert_eq!(
        imported
            .iter()
            .map(|feed| feed.url.as_str())
            .collect::<Vec<_>>(),
        urls
    );
}
