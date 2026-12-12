use super::*;

#[test]
fn test_extract_feed_links_resolves_and_dedupes_with_the_url_parser() {
    let html = r#"
        <base href="../root/%2e%2e/nested/page.html">
        <link rel="alternate" type="application/rss+xml" title="First" href="./feed/%2e?q='#one">
        <link rel="alternate" type="application/rss+xml" title="Duplicate" href="./feed/?q=%27#two">
        <link rel="alternate" type="application/rss+xml" href="./feed?q=%27">
    "#;
    let feeds = extract_feed_links(html, "https://example.com/site/path/index.html");
    assert_eq!(
        feeds
            .iter()
            .map(|feed| (feed.url.as_str(), feed.title.as_str()))
            .collect::<Vec<_>>(),
        [
            ("https://example.com/site/nested/feed/?q=%27#one", "First"),
            ("https://example.com/site/nested/feed?q=%27", ""),
        ]
    );
}

#[tokio::test]
async fn discover_feeds_returns_the_serialized_url_for_a_direct_feed() {
    let mut server = mockito::Server::new_async().await;
    let request = server
        .mock("GET", "/feed.xml?q=%27")
        .with_status(200)
        .with_header("content-type", "application/rss+xml")
        .with_body("<rss version='2.0'><channel><title>Feed</title></channel></rss>")
        .expect(1)
        .create_async()
        .await;
    let url = format!("{}/feed.xml?q='", server.url());

    let feeds = discover_feeds(&url).await.unwrap();

    request.assert_async().await;
    assert_eq!(
        feeds
            .iter()
            .map(|feed| feed.url.as_str())
            .collect::<Vec<_>>(),
        [format!("{}/feed.xml?q=%27", server.url())]
    );
}
