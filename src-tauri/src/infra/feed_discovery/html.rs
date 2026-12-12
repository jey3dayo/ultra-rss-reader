use std::collections::HashSet;

use super::DiscoveredFeed;
use crate::domain::feed::{feed_url_identity, feed_url_prefix_and_suffix, preprocess_feed_url};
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

    // Find all <link ...> tags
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

        let title = extract_attribute(tag, "title").unwrap_or_default();
        let Some(resolved_url) = resolve_feed_candidate_url(&feed_base_url, &href) else {
            continue;
        };
        let Some(key) = feed_url_identity(&resolved_url) else {
            continue;
        };
        if !seen_urls.insert(key) {
            continue;
        }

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
        resolved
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
    let mut cursor = 0;

    while cursor < tag.len() {
        let Some(name_start_offset) = tag[cursor..].find(|c: char| !c.is_ascii_whitespace()) else {
            break;
        };
        let name_start = cursor + name_start_offset;
        let name_end = tag[name_start..]
            .find(|c: char| c.is_ascii_whitespace() || c == '=' || c == '>')
            .map_or(tag.len(), |end| name_start + end);

        if name_start == name_end {
            cursor = name_start + 1;
            continue;
        }

        let after_name = skip_ascii_whitespace(tag, name_end);

        if !tag[after_name..].starts_with('=') {
            cursor = after_name;
            continue;
        }

        let mut value_start = skip_ascii_whitespace(tag, after_name + '='.len_utf8());

        let quote = tag[value_start..].chars().next()?;
        if quote != '"' && quote != '\'' {
            let value_end = tag[value_start..]
                .find(|c: char| c.is_ascii_whitespace() || c == '>')
                .map_or(tag.len(), |end| value_start + end);
            if value_end == value_start {
                cursor = value_start + quote.len_utf8();
                continue;
            }
            if tag[name_start..name_end].eq_ignore_ascii_case(attr_name) {
                return Some(decode_html_attribute_value(&tag[value_start..value_end]));
            }

            cursor = value_end;
            continue;
        }

        value_start += quote.len_utf8();
        let value_end_offset = tag[value_start..].find(quote)?;
        if tag[name_start..name_end].eq_ignore_ascii_case(attr_name) {
            return Some(decode_html_attribute_value(
                &tag[value_start..value_start + value_end_offset],
            ));
        }

        cursor = value_start + value_end_offset + quote.len_utf8();
    }

    None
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
    let base = preprocess_feed_url(base);
    let href = preprocess_feed_url(href);
    resolve_feed_reference(&base, &href).unwrap_or_else(|| href.into_owned())
}

fn resolve_feed_reference(base: &str, href: &str) -> Option<String> {
    let parsed_base = reqwest::Url::parse(base).ok()?;
    let resolved = parsed_base.join(href).ok()?;
    let scheme = resolved.scheme();
    if !matches!(scheme, "http" | "https") {
        return Some(resolved.into());
    }

    let explicit_scheme = href
        .split_once(':')
        .filter(|(prefix, _)| prefix.eq_ignore_ascii_case(scheme));
    let reference = explicit_scheme.map_or(href, |(_, rest)| rest);
    let has_authority = reference
        .strip_prefix(['/', '\\'])
        .is_some_and(|rest| rest.starts_with(['/', '\\']));
    if has_authority || (explicit_scheme.is_some() && parsed_base.scheme() != scheme) {
        let absolute = format!("{scheme}:{reference}");
        let (prefix, suffix) = feed_url_prefix_and_suffix(&absolute, &resolved)?;
        return Some(prefix + suffix);
    }

    let (prefix, base_suffix) = feed_url_prefix_and_suffix(base, &parsed_base)?;
    let (base_path, base_query_and_fragment) = split_path_and_suffix(base_suffix);
    let (path, query_and_fragment) = split_path_and_suffix(reference);
    if path.is_empty() {
        let base_query = base_query_and_fragment
            .split_once('#')
            .map_or(base_query_and_fragment, |(query, _)| query);
        let query = if query_and_fragment.starts_with('?') {
            ""
        } else {
            base_query
        };
        return Some(format!("{prefix}{base_path}{query}{query_and_fragment}"));
    }

    let path = resolve_reference_path(base_path, path);
    Some(format!("{prefix}{path}{query_and_fragment}"))
}

fn split_path_and_suffix(input: &str) -> (&str, &str) {
    input.split_at(input.find(['?', '#']).unwrap_or(input.len()))
}

fn resolve_reference_path(base: &str, path: &str) -> String {
    let (directory, path) = match path.strip_prefix(['/', '\\']) {
        Some(path) => ("", path),
        None => (
            base.rsplit_once(['/', '\\']).map_or("", |(dir, _)| dir),
            path,
        ),
    };
    let joined = format!("{directory}/{path}");
    let mut segments = joined.split(['/', '\\']).skip(1).peekable();
    let mut resolved = Vec::new();
    while let Some(segment) = segments.next() {
        match segment {
            "." => {}
            ".." => {
                resolved.pop();
            }
            _ => {
                resolved.push(segment);
                continue;
            }
        }
        if segments.peek().is_none() {
            resolved.push("");
        }
    }
    format!("/{}", resolved.join("/"))
}

pub(crate) fn resolve_feed_candidate_url(base: &str, href: &str) -> Option<String> {
    let resolved_url = resolve_url(base, href);
    let parsed_url = reqwest::Url::parse(&resolved_url).ok()?;
    if super::validate_discovery_url(&parsed_url).is_ok() {
        return Some(resolved_url);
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
        return Some(resolved_url);
    }
    None
}

fn same_host_name(left: &str, right: &str) -> bool {
    left.trim_end_matches('.')
        .eq_ignore_ascii_case(right.trim_end_matches('.'))
}
