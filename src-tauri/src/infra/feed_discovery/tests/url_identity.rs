use super::*;

#[test]
fn test_extract_feed_links_preserves_raw_url_identity_after_resolution() {
    let html = r#"
        <base href="../root/">
        <link rel="alternate" type="application/rss+xml" href="/feed/%2e#one">
        <link rel="alternate" type="application/rss+xml" href="/feed/#two">
        <link rel="alternate" type="application/rss+xml" href="https://example.com">
        <link rel="alternate" type="application/rss+xml" href="//example.com/">
        <link rel="alternate" type="application/rss+xml" href="./feed?q='">
        <link rel="alternate" type="application/rss+xml" href="./feed?q=%27">
        <link rel="alternate" type="application/rss+xml" href="https://EXAMPLE.COM:443/root/feed?q='#one">
    "#;
    let feeds = extract_feed_links(html, "https://example.com/page/index.html");
    assert_eq!(
        feeds
            .iter()
            .map(|feed| feed.url.as_str())
            .collect::<Vec<_>>(),
        [
            "https://example.com/feed/%2e#one",
            "https://example.com/feed/#two",
            "https://example.com",
            "https://example.com/",
            "https://example.com/root/feed?q='",
            "https://example.com/root/feed?q=%27",
        ]
    );
}

#[test]
fn test_extract_feed_links_keeps_the_base_path_for_query_and_fragment_references() {
    let html = r##"
        <base href="/root/%2e?old='">
        <link rel="alternate" type="application/rss+xml" href="#first">
        <link rel="alternate" type="application/rss+xml" href="?new=%27">
        <link rel="alternate" type="application/rss+xml" href="./feed.xml">
    "##;
    let feeds = extract_feed_links(html, "https://example.com/page/index.html");
    assert_eq!(
        feeds
            .iter()
            .map(|feed| feed.url.as_str())
            .collect::<Vec<_>>(),
        [
            "https://example.com/root/%2e?old='#first",
            "https://example.com/root/%2e?new=%27",
            "https://example.com/root/feed.xml",
        ]
    );
}

#[tokio::test]
async fn discover_feeds_returns_the_entered_url_for_a_direct_feed() {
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
        [url]
    );
}
