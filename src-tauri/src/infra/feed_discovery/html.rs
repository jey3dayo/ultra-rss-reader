use std::collections::HashSet;

use kuchikiki::traits::TendrilSink;

use super::DiscoveredFeed;
use crate::domain::feed::feed_url_identity;
use crate::domain::url_policy::{is_private_host, validate_user_provided_feed_url};

/// Extract feed URLs from HTML `<link>` tags using simple string parsing.
///
/// Looks for `<link rel="alternate" type="application/rss+xml" ...>`,
/// `<link rel="alternate" type="application/atom+xml" ...>`, and
/// `<link rel="alternate" type="application/feed+json" ...>` tags.
pub(crate) fn extract_feed_links(html: &str, base_url: &str) -> Vec<DiscoveredFeed> {
    let mut feeds = Vec::new();
    let mut seen_urls = HashSet::new();
    let html_lower = html.to_lowercase();
    let feed_base_url = resolve_html_base_url(html, &html_lower, base_url);

    let mut search_from = 0;
    while let Some(start) = html_lower[search_from..].find("<link") {
        let abs_start = search_from + start;
        let remaining = &html_lower[abs_start..];
        let end = match remaining.find('>') {
            Some(e) => e,
            None => break,
        };
        let tag = &html[abs_start..abs_start + end + 1];
        search_from = abs_start + end + 1;

        if !has_alternate_rel(tag) {
            continue;
        }

        if !extract_attribute(tag, "type").is_some_and(|feed_type| is_feed_link_type(&feed_type)) {
            continue;
        }

        let href = extract_attribute(tag, "href").unwrap_or_default();
        if href.is_empty() {
            continue;
        }

        let Some(resolved_url) = resolve_feed_candidate_url(&feed_base_url, &href) else {
            continue;
        };
        let Some(key) = feed_url_identity(&resolved_url) else {
            continue;
        };
        if !seen_urls.insert(key) {
            continue;
        }

        let title = extract_raw_attribute(tag, "title")
            .map(decode_feed_title)
            .unwrap_or_default();
        feeds.push(DiscoveredFeed {
            url: resolved_url,
            title,
        });
    }

    feeds
}

pub(crate) fn resolve_html_base_url(html: &str, html_lower: &str, base_url: &str) -> String {
    let Some(start) = html_lower.find("<base") else {
        return base_url.to_string();
    };
    let remaining = &html_lower[start..];
    let Some(end) = remaining.find('>') else {
        return base_url.to_string();
    };
    let tag = &html[start..start + end + 1];
    let Some(href) = extract_attribute(tag, "href").filter(|href| !href.trim().is_empty()) else {
        return base_url.to_string();
    };

    let resolved = resolve_url(base_url, &href);
    let Ok(page_url) = reqwest::Url::parse(base_url) else {
        return base_url.to_string();
    };
    let Ok(base_href_url) = reqwest::Url::parse(&resolved) else {
        return base_url.to_string();
    };

    if page_url.origin() == base_href_url.origin() {
        base_href_url.to_string()
    } else {
        base_url.to_string()
    }
}

pub(crate) fn has_alternate_rel(tag: &str) -> bool {
    extract_attribute(tag, "rel").is_some_and(|rel| {
        rel.split_ascii_whitespace()
            .any(|token| token.eq_ignore_ascii_case("alternate"))
    })
}

pub(crate) fn is_feed_link_type(feed_type: &str) -> bool {
    let normalized = feed_type
        .split(';')
        .next()
        .unwrap_or(feed_type)
        .trim()
        .to_ascii_lowercase();

    matches!(
        normalized.as_str(),
        "application/rss+xml" | "application/atom+xml" | "application/feed+json"
    )
}

/// Return the first index at or after `pos` that is not ASCII whitespace.
fn skip_ascii_whitespace(tag: &str, pos: usize) -> usize {
    tag[pos..]
        .find(|c: char| !c.is_ascii_whitespace())
        .map_or(tag.len(), |offset| pos + offset)
}

/// Extract the value of an HTML attribute from a tag string.
pub(crate) fn extract_attribute(tag: &str, attr_name: &str) -> Option<String> {
    extract_raw_attribute(tag, attr_name).map(decode_html_attribute_value)
}

fn extract_raw_attribute<'a>(tag: &'a str, attr_name: &str) -> Option<&'a str> {
    let mut cursor = 0;

    while let Some((name, value, next_cursor)) = next_attribute(tag, cursor) {
        if name.eq_ignore_ascii_case(attr_name) {
            return Some(value);
        }
        cursor = next_cursor;
    }

    None
}

fn next_attribute(tag: &str, mut cursor: usize) -> Option<(&str, &str, usize)> {
    while cursor < tag.len() {
        let name_start = find_non_whitespace(tag, cursor)?;
        let name_end = attribute_name_end(tag, name_start);

        if name_start == name_end {
            cursor = name_start + 1;
            continue;
        }

        let after_name = skip_ascii_whitespace(tag, name_end);
        if !tag[after_name..].starts_with('=') {
            cursor = after_name;
            continue;
        }

        let value_start = skip_ascii_whitespace(tag, after_name + '='.len_utf8());
        match read_attribute_value(tag, value_start) {
            AttributeValue::Found { value, next_cursor } => {
                return Some((&tag[name_start..name_end], value, next_cursor));
            }
            AttributeValue::Skip(next) => cursor = next,
            AttributeValue::Stop => return None,
        }
    }

    None
}

enum AttributeValue<'a> {
    Found { value: &'a str, next_cursor: usize },
    Skip(usize),
    Stop,
}

fn find_non_whitespace(tag: &str, pos: usize) -> Option<usize> {
    tag[pos..]
        .find(|c: char| !c.is_ascii_whitespace())
        .map(|offset| pos + offset)
}

fn attribute_name_end(tag: &str, name_start: usize) -> usize {
    tag[name_start..]
        .find(|c: char| c.is_ascii_whitespace() || c == '=' || c == '>')
        .map_or(tag.len(), |end| name_start + end)
}

fn read_attribute_value<'a>(tag: &'a str, value_start: usize) -> AttributeValue<'a> {
    let Some(quote) = tag[value_start..].chars().next() else {
        return AttributeValue::Stop;
    };

    if quote == '"' || quote == '\'' {
        return read_quoted_attribute_value(tag, value_start, quote);
    }

    let value_end = tag[value_start..]
        .find(|c: char| c.is_ascii_whitespace() || c == '>')
        .map_or(tag.len(), |end| value_start + end);
    if value_end == value_start {
        return AttributeValue::Skip(value_start + quote.len_utf8());
    }

    AttributeValue::Found {
        value: &tag[value_start..value_end],
        next_cursor: value_end,
    }
}

fn read_quoted_attribute_value<'a>(
    tag: &'a str,
    value_start: usize,
    quote: char,
) -> AttributeValue<'a> {
    let content_start = value_start + quote.len_utf8();
    let Some(value_end_offset) = tag[content_start..].find(quote) else {
        return AttributeValue::Stop;
    };

    AttributeValue::Found {
        value: &tag[content_start..content_start + value_end_offset],
        next_cursor: content_start + value_end_offset + quote.len_utf8(),
    }
}

fn decode_feed_title(value: &str) -> String {
    if !value.contains('&') {
        return value.to_owned();
    }

    let markup = format!(r#"<span title="{}"></span>"#, value.replace('"', "&quot;"));
    let document = kuchikiki::parse_html().one(markup.as_str()).document_node;
    let Some(span) = document
        .select("span")
        .ok()
        .and_then(|mut nodes| nodes.next())
    else {
        return value.to_owned();
    };
    let attributes = span.attributes.borrow();
    attributes.get("title").unwrap_or(value).to_owned()
}

pub(crate) fn decode_html_attribute_value(value: &str) -> String {
    value
        .replace("&amp;", "&")
        .replace("&#38;", "&")
        .replace("&#x26;", "&")
        .replace("&#X26;", "&")
        .replace("&quot;", "\"")
        .replace("&#34;", "\"")
        .replace("&#x22;", "\"")
        .replace("&#X22;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&#X27;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

pub(crate) fn resolve_url(base: &str, href: &str) -> String {
    reqwest::Url::parse(base)
        .and_then(|base_url| base_url.join(href))
        .map(|url| url.to_string())
        .unwrap_or_else(|_| href.to_string())
}

pub(crate) fn resolve_feed_candidate_url(base: &str, href: &str) -> Option<String> {
    let resolved_url = resolve_url(base, href);
    let parsed_url = reqwest::Url::parse(&resolved_url).ok()?;
    if super::validate_discovery_url(&parsed_url).is_ok() {
        return Some(parsed_url.to_string());
    }
    // A page the user opened on a private host may advertise its feed on that
    // same host; candidates pointing anywhere else stay rejected.
    let base_url = reqwest::Url::parse(base).ok()?;
    let same_private_host = base_url.host_str().is_some_and(is_private_host)
        && parsed_url.host_str().is_some_and(|host| {
            base_url
                .host_str()
                .is_some_and(|base_host| same_host_name(base_host, host))
        });
    if same_private_host && validate_user_provided_feed_url(&parsed_url).is_ok() {
        return Some(parsed_url.to_string());
    }
    None
}

fn same_host_name(left: &str, right: &str) -> bool {
    left.trim_end_matches('.')
        .eq_ignore_ascii_case(right.trim_end_matches('.'))
}
