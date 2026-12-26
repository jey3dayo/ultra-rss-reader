use std::net::Ipv4Addr;

use serde::{Deserialize, Serialize};

pub(crate) const SOURCE_KIND_PUBLISHER: &str = "publisher";
pub(crate) const SOURCE_KIND_UNKNOWN: &str = "unknown";
pub(crate) const PROVENANCE_USER_CONFIRMED: &str = "user_confirmed";
pub(crate) const PROVENANCE_UNKNOWN: &str = "unknown";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SourceKind {
    Publisher,
    Transform,
    Unknown,
}

impl SourceKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Publisher => SOURCE_KIND_PUBLISHER,
            Self::Transform => "transform",
            Self::Unknown => SOURCE_KIND_UNKNOWN,
        }
    }
}

const TRANSFORM_SERVICE_NAME: &str = "manga-feeds";
const TRANSFORM_CLUSTER_SUFFIX: &str = ".svc.cluster.local";

pub(crate) fn classify_source_kind(raw_url: &str) -> SourceKind {
    let Some(host) = parse_http_host(raw_url) else {
        return SourceKind::Unknown;
    };
    if is_transform_host(&host) {
        SourceKind::Transform
    } else {
        SourceKind::Unknown
    }
}

fn parse_http_host(raw_url: &str) -> Option<String> {
    let url = reqwest::Url::parse(raw_url).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    url.host_str()
        .map(|host| host.strip_suffix('.').unwrap_or(host).to_ascii_lowercase())
}

fn is_transform_host(host: &str) -> bool {
    let Some(rest) = host.strip_prefix(TRANSFORM_SERVICE_NAME) else {
        return false;
    };
    rest.is_empty() || (rest.starts_with('.') && rest.ends_with(TRANSFORM_CLUSTER_SUFFIX))
}

const RESERVED_TLDS: &[&str] = &[
    "arpa",
    "corp",
    "example",
    "home",
    "internal",
    "intranet",
    "invalid",
    "lan",
    "local",
    "localdomain",
    "localhost",
    "onion",
    "private",
    "test",
];

/// Normalizes a publishable site URL to an ASCII lowercase hostname (IDN as Punycode,
/// trailing dot removed, `www` kept). Non-HTTP(S), userinfo, IP literals, single-label,
/// localhost, and internal/reserved domains return `None`.
pub(crate) fn normalize_site_domain(raw_url: &str) -> Option<String> {
    let url = reqwest::Url::parse(raw_url.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str()?;
    if host.starts_with('[') || host.ends_with(']') || host.contains(':') {
        return None;
    }
    let host = host.strip_suffix('.').unwrap_or(host).to_ascii_lowercase();
    if host.is_empty() || host.len() > 253 || !host.is_ascii() {
        return None;
    }
    if host.parse::<Ipv4Addr>().is_ok() {
        return None;
    }
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 {
        return None;
    }
    if labels.iter().any(|label| {
        label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    }) {
        return None;
    }
    let last = labels.last()?;
    if last.bytes().all(|byte| byte.is_ascii_digit())
        || host == "localhost"
        || host.ends_with(".localhost")
        || RESERVED_TLDS.contains(last)
    {
        return None;
    }
    Some(host)
}

/// Validates an already-normalized domain literal supplied as a search filter.
/// Rejects blank, whitespace, uppercase, URL forms, single labels, and IP literals.
pub(crate) fn is_normalized_domain_literal(input: &str) -> bool {
    if input.is_empty() || input.len() > 253 || input.trim() != input {
        return false;
    }
    if !input.is_ascii() || input != input.to_ascii_lowercase() {
        return false;
    }
    if input.contains("://")
        || input.contains(['/', '?', '#', '@', ':', '\\', ' ', '\t', '\n', '\r'])
    {
        return false;
    }
    let labels: Vec<&str> = input.split('.').collect();
    if labels.len() < 2 {
        return false;
    }
    if labels.iter().any(|label| {
        label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    }) {
        return false;
    }
    if input.parse::<Ipv4Addr>().is_ok() {
        return false;
    }
    !labels
        .last()
        .is_some_and(|last| last.bytes().all(|byte| byte.is_ascii_digit()))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SiteDomainApproval {
    pub feed_id: String,
    pub feed_url: String,
    pub site_url: String,
    pub source_kind: String,
    pub source_provenance: String,
    pub public_site_domain: Option<String>,
}

impl SiteDomainApproval {
    pub(crate) fn candidate_domain(&self) -> Option<String> {
        publishable_candidate(&self.feed_url, &self.site_url)
    }

    pub(crate) fn effective(&self) -> (SourceKind, Option<String>) {
        effective_source_kind_and_domain(
            &self.feed_url,
            &self.source_kind,
            &self.source_provenance,
            self.public_site_domain.as_deref(),
            &self.site_url,
        )
    }
}

pub(crate) fn publishable_candidate(feed_url: &str, site_url: &str) -> Option<String> {
    if classify_source_kind(feed_url) == SourceKind::Transform {
        return None;
    }
    normalize_site_domain(site_url)
}

/// Effective source kind and publicly exposed site domain for a subscription.
/// Publisher provenance is only honored when the stored approval still matches the
/// current site candidate and the feed is not served through a transform service.
pub(crate) fn effective_source_kind_and_domain(
    feed_url: &str,
    stored_kind: &str,
    source_provenance: &str,
    public_site_domain: Option<&str>,
    site_url: &str,
) -> (SourceKind, Option<String>) {
    if classify_source_kind(feed_url) == SourceKind::Transform {
        return (SourceKind::Transform, None);
    }
    if stored_kind == SOURCE_KIND_PUBLISHER && source_provenance == PROVENANCE_USER_CONFIRMED {
        let stored_domain =
            public_site_domain.filter(|domain| is_normalized_domain_literal(domain));
        if let (Some(stored_domain), Some(candidate)) =
            (stored_domain, normalize_site_domain(site_url))
        {
            if stored_domain == candidate {
                return (SourceKind::Publisher, Some(stored_domain.to_string()));
            }
        }
    }
    (SourceKind::Unknown, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_hostnames_to_ascii_lowercase_punycode_and_strips_trailing_dot() {
        assert_eq!(
            normalize_site_domain("https://Example.COM./path?x=1#frag"),
            Some("example.com".to_string())
        );
        assert_eq!(
            normalize_site_domain("http://www.example.com"),
            Some("www.example.com".to_string())
        );
        assert_eq!(
            normalize_site_domain("https://例え.jp/feed"),
            Some("xn--r8jz45g.jp".to_string())
        );
    }

    #[test]
    fn rejects_non_publishable_hosts() {
        for url in [
            "",
            "not a url",
            "ftp://example.com/feed",
            "file:///etc/hosts",
            "https://user:pass@example.com/",
            "https://user@example.com/",
            "https://192.0.2.10/",
            "https://[2001:db8::1]/",
            "https://localhost/",
            "https://app.localhost/",
            "https://singlelabel/",
            "https://example.local/",
            "https://service.internal/",
            "https://printer.lan/",
            "https://foo.example/",
            "https://foo.test/",
            "https://foo.invalid/",
            "https://foo.onion/",
            "https://home.arpa/",
            "https://foo.home.arpa/",
            "https://999.999.999.999/",
        ] {
            assert_eq!(normalize_site_domain(url), None, "should reject {url}");
        }
    }

    #[test]
    fn filter_literal_requires_normalized_domain_shape() {
        assert!(is_normalized_domain_literal("example.com"));
        assert!(is_normalized_domain_literal("sub.example.co.jp"));
        assert!(is_normalized_domain_literal("xn--r8jz45g.jp"));
        for input in [
            "",
            " ",
            " example.com",
            "example.com ",
            "Example.com",
            "https://example.com",
            "example.com/path",
            "example.com?x=1",
            "example.com.",
            "user@example.com",
            "example.com:443",
            "localhost",
            "192.0.2.10",
            "[2001:db8::1]",
        ] {
            assert!(
                !is_normalized_domain_literal(input),
                "should reject filter literal {input:?}"
            );
        }
    }

    #[test]
    fn classifies_transform_hosts_even_with_trailing_dot_or_case() {
        for url in [
            "http://manga-feeds/feed.xml",
            "http://manga-feeds./feed.xml",
            "http://MANGA-FEEDS./feed.xml",
            "http://manga-feeds.default.svc.cluster.local./feed.xml",
        ] {
            assert_eq!(
                classify_source_kind(url),
                SourceKind::Transform,
                "should classify {url} as transform"
            );
        }
        assert_eq!(
            classify_source_kind("https://example.com/feed.xml"),
            SourceKind::Unknown
        );
    }

    #[test]
    fn publisher_domain_requires_confirmed_matching_provenance() {
        assert_eq!(
            effective_source_kind_and_domain(
                "https://example.com/feed.xml",
                "publisher",
                "user_confirmed",
                Some("example.com"),
                "https://example.com/",
            ),
            (SourceKind::Publisher, Some("example.com".to_string()))
        );
        assert_eq!(
            effective_source_kind_and_domain(
                "https://example.com/feed.xml",
                "publisher",
                "user_confirmed",
                Some("example.com"),
                "https://changed.example.org/",
            ),
            (SourceKind::Unknown, None)
        );
        assert_eq!(
            effective_source_kind_and_domain(
                "https://example.com/feed.xml",
                "publisher",
                "unknown",
                Some("example.com"),
                "https://example.com/",
            ),
            (SourceKind::Unknown, None)
        );
        assert_eq!(
            effective_source_kind_and_domain(
                "http://manga-feeds/feed.xml",
                "publisher",
                "user_confirmed",
                Some("manga-feeds"),
                "http://manga-feeds/feed.xml",
            ),
            (SourceKind::Transform, None)
        );
    }
}
