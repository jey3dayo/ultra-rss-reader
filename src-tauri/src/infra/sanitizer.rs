use std::borrow::Cow;

use crate::domain::url_policy;

pub const SANITIZER_VERSION: u32 = 7;
const SANITIZER_ADDED_TAGS: &[&str] = &[
    "img",
    "picture",
    "figure",
    "figcaption",
    "video",
    "source",
    "blockquote",
    "pre",
    "code",
];
const SANITIZER_IMG_ATTRS: &[&str] = &[
    "src",
    "srcset",
    "sizes",
    "alt",
    "width",
    "height",
    "loading",
    "referrerpolicy",
];
const SANITIZER_VIDEO_ATTRS: &[&str] = &["src", "controls", "width", "height"];
const SANITIZER_SOURCE_ATTRS: &[&str] = &["src", "srcset", "sizes", "type", "media"];
const SANITIZER_GENERIC_ATTRS: &[&str] = &["dir"];
const REDACTED_LINK_TITLE: &str = "External link";
const REDACTED_IMAGE_TITLE: &str = "External image";

pub fn sanitize_html(raw: &str) -> String {
    sanitize_untrusted_feed_html(raw)
}

pub fn sanitize_untrusted_feed_html(raw: &str) -> String {
    sanitize_article_html(raw)
}

pub fn sanitize_trusted_backend_html(raw: &str) -> String {
    sanitize_article_html(raw)
}

fn sanitize_article_html(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }

    // Ammonia drops a whole `srcset` attribute when any candidate fails its
    // scheme check, so prune unsafe candidates before handing the markup over.
    let prepared = prefilter_srcset_attributes(raw);
    let sanitized = ammonia::Builder::default()
        .add_tags(SANITIZER_ADDED_TAGS)
        .add_generic_attributes(SANITIZER_GENERIC_ATTRS)
        .add_tag_attributes("img", SANITIZER_IMG_ATTRS)
        .add_tag_attributes("video", SANITIZER_VIDEO_ATTRS)
        .add_tag_attributes("source", SANITIZER_SOURCE_ATTRS)
        .url_schemes(std::collections::HashSet::from(["http", "https"]))
        .attribute_filter(|_, attribute, value| {
            if attribute.eq_ignore_ascii_case("href") {
                return is_reader_navigation_http_url(value).then_some(Cow::Borrowed(value));
            }

            if attribute.eq_ignore_ascii_case("src") {
                return is_public_absolute_http_url(value).then_some(Cow::Borrowed(value));
            }

            if attribute.eq_ignore_ascii_case("srcset") {
                return filter_srcset(value).map(Cow::Owned);
            }

            if attribute.eq_ignore_ascii_case("title") {
                return Some(Cow::Borrowed(redact_url_title(value).unwrap_or(value)));
            }

            if attribute.eq_ignore_ascii_case("dir") {
                return normalize_bidi_direction(value).map(Cow::Borrowed);
            }

            Some(Cow::Borrowed(value))
        })
        .clean(&prepared)
        .to_string();

    apply_reader_media_policy(&sanitized)
}

fn filter_srcset(srcset: &str) -> Option<String> {
    let filtered = srcset_candidates(srcset)
        .filter_map(|candidate| {
            let candidate = candidate.trim();
            if candidate.is_empty() {
                return None;
            }

            let url_end = candidate
                .find(|character: char| character.is_ascii_whitespace())
                .unwrap_or(candidate.len());
            let url = &candidate[..url_end];
            is_safe_srcset_url(url).then(|| candidate.to_string())
        })
        .collect::<Vec<_>>()
        .join(", ");

    (!filtered.is_empty()).then_some(filtered)
}

#[derive(Default)]
struct PrefilterState {
    in_tag: bool,
    quote: Option<u8>,
}

impl PrefilterState {
    /// Handles bytes that need no srcset inspection: markup outside tags,
    /// quoted values, and tag terminators. Returns whether the byte was consumed.
    fn consume_plain(&mut self, byte: u8) -> bool {
        if !self.in_tag {
            if byte == b'<' {
                self.in_tag = true;
            }
            return true;
        }

        if let Some(quote_byte) = self.quote {
            if byte == quote_byte {
                self.quote = None;
            }
            return true;
        }

        if byte == b'>' {
            self.in_tag = false;
            return true;
        }

        false
    }
}

fn prefilter_srcset_attributes(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(raw.len());
    let mut index = 0;
    let mut state = PrefilterState::default();

    while index < bytes.len() {
        let byte = bytes[index];
        if state.consume_plain(byte) {
            out.push(byte);
            index += 1;
            continue;
        }

        if opens_quoted_value(bytes, index, byte) {
            state.quote = Some(byte);
            out.push(byte);
            index += 1;
            continue;
        }

        if let Some((value, next)) = read_srcset_attribute(raw, bytes, index) {
            write_filtered_srcset(&mut out, value);
            index = next;
            continue;
        }

        out.push(byte);
        index += 1;
    }

    String::from_utf8(out).expect("prefilter preserves valid UTF-8")
}

// A quote only opens a quoted value when it follows `=`; a quote
// inside an unquoted value is literal text, not a delimiter.
fn opens_quoted_value(bytes: &[u8], index: usize, byte: u8) -> bool {
    if !matches!(byte, b'"' | b'\'') {
        return false;
    }
    index > 0
        && bytes[..index]
            .iter()
            .rev()
            .find(|candidate| !candidate.is_ascii_whitespace())
            .is_some_and(|candidate| *candidate == b'=')
}

// Only treat `srcset` as an attribute when it follows whitespace,
// `>`, or `/`, so `data-srcset` and similar names pass through.
fn is_srcset_attribute_at(bytes: &[u8], index: usize) -> bool {
    let preceded_by_separator =
        index == 0 || matches!(bytes[index - 1], b' ' | b'\t' | b'\n' | b'\r' | b'>' | b'/');
    preceded_by_separator
        && bytes[index..].len() >= 6
        && bytes[index..index + 6].eq_ignore_ascii_case(b"srcset")
}

fn skip_ascii_whitespace(bytes: &[u8], mut cursor: usize) -> usize {
    while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
        cursor += 1;
    }
    cursor
}

fn read_quoted_srcset_value<'a>(raw: &'a str, bytes: &[u8], cursor: usize) -> (&'a str, usize) {
    let quote_byte = bytes[cursor];
    let start = cursor + 1;
    let end = bytes[start..]
        .iter()
        .position(|candidate| *candidate == quote_byte)
        .map(|offset| start + offset)
        .unwrap_or(bytes.len());
    (
        &raw[start..end],
        end.min(bytes.len()) + usize::from(end < bytes.len()),
    )
}

fn read_unquoted_srcset_value<'a>(raw: &'a str, bytes: &[u8], cursor: usize) -> (&'a str, usize) {
    let start = cursor;
    let end = bytes[start..]
        .iter()
        .position(|candidate| candidate.is_ascii_whitespace() || *candidate == b'>')
        .map(|offset| start + offset)
        .unwrap_or(bytes.len());
    (&raw[start..end], end)
}

fn read_srcset_attribute<'a>(raw: &'a str, bytes: &[u8], index: usize) -> Option<(&'a str, usize)> {
    if !is_srcset_attribute_at(bytes, index) {
        return None;
    }

    let cursor = skip_ascii_whitespace(bytes, index + 6);
    if bytes.get(cursor) != Some(&b'=') {
        return None;
    }

    let cursor = skip_ascii_whitespace(bytes, cursor + 1);
    if matches!(bytes.get(cursor), Some(b'"' | b'\'')) {
        Some(read_quoted_srcset_value(raw, bytes, cursor))
    } else {
        Some(read_unquoted_srcset_value(raw, bytes, cursor))
    }
}

fn write_filtered_srcset(out: &mut Vec<u8>, value: &str) {
    let Some(filtered) = filter_srcset(&decode_html_entities(value)) else {
        return;
    };
    out.extend_from_slice(b"srcset=\"");
    out.extend_from_slice(
        filtered
            .replace('&', "&amp;")
            .replace('"', "&quot;")
            .as_bytes(),
    );
    out.push(b'"');
}

/// Decode the character references a `srcset` value may carry before
/// filtering, so `https&#58;//...` is judged on the URL ammonia would see.
/// Unknown or malformed references pass through unchanged.
fn decode_html_entities(value: &str) -> String {
    let mut decoded = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(index) = rest.find('&') {
        decoded.push_str(&rest[..index]);
        rest = &rest[index + 1..];
        let Some(end) = rest.find(';') else {
            decoded.push('&');
            break;
        };
        let body = &rest[..end];
        let replacement = match body {
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "colon" => Some(':'),
            _ if body.starts_with('#') => body[1..]
                .strip_prefix('x')
                .and_then(|digits| u32::from_str_radix(digits, 16).ok())
                .or_else(|| body[1..].parse::<u32>().ok())
                .and_then(char::from_u32),
            _ => None,
        };
        match replacement {
            Some(character) => {
                decoded.push(character);
                rest = &rest[end + 1..];
            }
            None => {
                decoded.push('&');
                rest = &rest[..end + 1];
            }
        }
    }
    decoded.push_str(rest);
    decoded
}

fn srcset_candidates(srcset: &str) -> impl Iterator<Item = &str> {
    let mut candidates = Vec::new();
    let mut rest = srcset;

    loop {
        rest = rest.trim_start_matches(|character: char| {
            character.is_ascii_whitespace() || character == ','
        });
        if rest.is_empty() {
            break;
        }

        let url_end = rest
            .find(|character: char| character.is_ascii_whitespace())
            .unwrap_or(rest.len());
        let url = rest[..url_end].trim_end_matches(',');
        if url.len() != url_end {
            candidates.push(url);
            rest = &rest[url_end..];
            continue;
        }

        let mut in_parens = false;
        let mut candidate_end = rest.len();
        for (offset, character) in rest[url_end..].char_indices() {
            match character {
                ')' if in_parens => in_parens = false,
                '(' => in_parens = true,
                ',' if !in_parens => {
                    candidate_end = url_end + offset;
                    break;
                }
                _ => {}
            }
        }
        candidates.push(&rest[..candidate_end]);
        rest = &rest[candidate_end..];
    }

    candidates.into_iter()
}

fn is_safe_srcset_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
        return false;
    }

    is_public_absolute_http_url(trimmed)
}

fn is_reader_navigation_http_url(url: &str) -> bool {
    if url.trim().is_empty()
        || url.chars().any(char::is_control)
        || url.as_bytes().windows(3).any(|encoded| {
            encoded[0] == b'%'
                && encoded[1] == b'0'
                && matches!(encoded[2], b'a' | b'A' | b'd' | b'D')
        })
    {
        return false;
    }

    // Resolve only for validation; preserve the href for the frontend's article URL base.
    reqwest::Url::parse("https://reader.invalid/")
        .and_then(|base| base.join(url))
        .is_ok_and(|parsed| {
            parsed.host_str().is_some()
                && url_policy::validate_http_url_without_credentials(&parsed).is_ok()
        })
}

fn normalize_bidi_direction(value: &str) -> Option<&'static str> {
    let trimmed = value.trim();
    if trimmed.eq_ignore_ascii_case("ltr") {
        Some("ltr")
    } else if trimmed.eq_ignore_ascii_case("rtl") {
        Some("rtl")
    } else if trimmed.eq_ignore_ascii_case("auto") {
        Some("auto")
    } else {
        None
    }
}

fn is_public_absolute_http_url(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|parsed| {
        matches!(parsed.scheme(), "http" | "https")
            && parsed.username().is_empty()
            && parsed.password().is_none()
            && !parsed.host_str().is_some_and(url_policy::is_private_host)
    })
}

fn redact_url_title(value: &str) -> Option<&'static str> {
    reqwest::Url::parse(value.trim())
        .is_ok()
        .then_some(REDACTED_LINK_TITLE)
}

fn apply_reader_media_policy(sanitized: &str) -> String {
    use kuchikiki::traits::TendrilSink;

    let document = kuchikiki::parse_html().one(sanitized).document_node;
    if let Ok(images) = document.select("img") {
        for image in images {
            let mut attributes = image.attributes.borrow_mut();
            attributes.insert("loading", "lazy".to_string());
            attributes.insert("referrerpolicy", "no-referrer".to_string());
            if attributes.get("title") == Some(REDACTED_LINK_TITLE) {
                attributes.insert("title", REDACTED_IMAGE_TITLE.to_string());
            }
        }
    }

    let mut bytes = Vec::new();
    if let Some(body) = document
        .select("body")
        .ok()
        .and_then(|mut body| body.next())
    {
        for child in body.as_node().children() {
            child
                .serialize(&mut bytes)
                .expect("sanitized HTML serialization should succeed");
        }
    } else {
        document
            .serialize(&mut bytes)
            .expect("sanitized HTML serialization should succeed");
    }
    String::from_utf8(bytes).expect("sanitized HTML should serialize as UTF-8")
}

pub fn extract_visible_text(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }

    use kuchikiki::traits::{NodeIterator, TendrilSink};

    let document = kuchikiki::parse_html().one(raw).document_node;
    for matched_node in document
        .select("script, style")
        .expect("static script/style selector should parse")
    {
        matched_node.as_node().detach();
    }

    document
        .inclusive_descendants()
        .text_nodes()
        .filter(|text_node| {
            !text_node.as_node().ancestors().any(|ancestor| {
                ancestor.as_element().is_some_and(|element| {
                    let local_name = element.name.local.as_ref();
                    local_name == "script" || local_name == "style"
                })
            })
        })
        .flat_map(|text_node| {
            text_node
                .borrow()
                .split_whitespace()
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests;
