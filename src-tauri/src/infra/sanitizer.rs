use std::borrow::Cow;

use crate::domain::url_policy;

pub const SANITIZER_VERSION: u32 = 8;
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

const RAW_TEXT_TAG_NAMES: &[&str] = &[
    "script",
    "style",
    "textarea",
    "title",
    "iframe",
    "xmp",
    "noembed",
    "noframes",
    "plaintext",
];

#[derive(Default)]
struct PrefilterState {
    in_tag: bool,
    quote: Option<u8>,
    last_significant: Option<u8>,
    open_tag: Option<&'static str>,
    open_foreign: Option<(&'static str, bool)>,
    foreign_stack: Vec<&'static str>,
    raw_text: Option<&'static str>,
    in_comment: bool,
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
        if state.in_comment {
            let end = comment_end(bytes, index).unwrap_or(bytes.len());
            out.extend_from_slice(&bytes[index..end]);
            index = end;
            state.in_comment = false;
            continue;
        }

        if !state.in_tag
            && !state.foreign_stack.is_empty()
            && bytes[index..].starts_with(b"<![CDATA[")
        {
            let end = find_subsequence(bytes, index + 9, b"]]>")
                .map(|start| start + 3)
                .unwrap_or(bytes.len());
            out.extend_from_slice(&bytes[index..end]);
            index = end;
            continue;
        }

        if let Some(tag_name) = state.raw_text {
            match find_raw_text_end(bytes, index, tag_name) {
                Some(end_tag_start) => {
                    out.extend_from_slice(&bytes[index..end_tag_start]);
                    index = end_tag_start;
                    state.raw_text = None;
                    continue;
                }
                None => {
                    out.extend_from_slice(&bytes[index..]);
                    break;
                }
            }
        }

        let byte = bytes[index];
        if !state.in_tag && byte == b'<' && bytes[index..].starts_with(b"<!--") {
            state.in_comment = true;
            out.extend_from_slice(b"<!--");
            index += 4;
            continue;
        }

        let was_in_tag = state.in_tag;
        if state.consume_plain(byte) {
            if !was_in_tag && state.in_tag {
                state.open_tag = if state.foreign_stack.is_empty() {
                    raw_text_tag_at(bytes, index)
                } else {
                    None
                };
                state.open_foreign = foreign_tag_at(bytes, index);
                state.last_significant = None;
            } else if was_in_tag && !state.in_tag {
                state.raw_text = state.open_tag.take();
                match state.open_foreign.take() {
                    Some((name, true)) if bytes[index - 1] != b'/' => {
                        state.foreign_stack.push(name);
                    }
                    Some((name, false)) => {
                        if let Some(position) =
                            state.foreign_stack.iter().rposition(|open| *open == name)
                        {
                            state.foreign_stack.truncate(position);
                        }
                    }
                    _ => {}
                }
                state.last_significant = None;
            } else if state.in_tag && byte != b'<' && !byte.is_ascii_whitespace() {
                state.last_significant = Some(byte);
            }
            out.push(byte);
            index += 1;
            continue;
        }

        if opens_quoted_value(&state, byte) {
            state.quote = Some(byte);
            state.last_significant = Some(byte);
            out.push(byte);
            index += 1;
            continue;
        }

        if let Some((value, next)) = read_srcset_attribute(raw, bytes, index) {
            write_filtered_srcset(&mut out, value);
            if !bytes[next - 1].is_ascii_whitespace() {
                state.last_significant = Some(bytes[next - 1]);
            }
            index = next;
            continue;
        }

        if !byte.is_ascii_whitespace() {
            state.last_significant = Some(byte);
        }
        out.push(byte);
        index += 1;
    }

    String::from_utf8(out).expect("prefilter preserves valid UTF-8")
}

fn find_subsequence(bytes: &[u8], from: usize, needle: &[u8]) -> Option<usize> {
    bytes
        .get(from..)?
        .windows(needle.len())
        .position(|window| window == needle)
        .map(|offset| from + offset)
}

fn is_tag_name_boundary(byte: Option<u8>) -> bool {
    matches!(
        byte,
        None | Some(b' ' | b'\t' | b'\n' | b'\x0C' | b'\r' | b'/' | b'>')
    )
}

/// Returns the raw-text tag name when a start tag for one opens at
/// `index`, which must point at its `<`. Only called outside foreign
/// content: inside SVG or MathML these elements hold markup instead.
fn raw_text_tag_at(bytes: &[u8], index: usize) -> Option<&'static str> {
    let rest = &bytes[index + 1..];
    RAW_TEXT_TAG_NAMES.iter().copied().find(|name| {
        let name_bytes = name.as_bytes();
        rest.len() > name_bytes.len()
            && rest[..name_bytes.len()].eq_ignore_ascii_case(name_bytes)
            && is_tag_name_boundary(rest.get(name_bytes.len()).copied())
    })
}

/// Returns the element name and whether it opens for an `<svg>` or
/// `<math>` tag at `index`, which must point at the `<`.
fn foreign_tag_at(bytes: &[u8], index: usize) -> Option<(&'static str, bool)> {
    let rest = &bytes[index + 1..];
    let (is_end, rest) = match rest.first() {
        Some(b'/') => (true, &rest[1..]),
        _ => (false, rest),
    };
    ["svg", "math"].iter().copied().find_map(|name| {
        let name_bytes = name.as_bytes();
        (rest.len() > name_bytes.len()
            && rest[..name_bytes.len()].eq_ignore_ascii_case(name_bytes)
            && is_tag_name_boundary(rest.get(name_bytes.len()).copied()))
        .then_some((name, !is_end))
    })
}

/// Returns the offset just past a comment's terminator. `from` is the
/// offset just after the opening `<!--`. Besides `-->` and `--!>`, the
/// tokenizer also closes a comment abruptly at `<!-->` and `<!--->`.
fn comment_end(bytes: &[u8], from: usize) -> Option<usize> {
    let rest = bytes.get(from..)?;
    if rest.starts_with(b">") {
        return Some(from + 1);
    }
    if rest.starts_with(b"->") {
        return Some(from + 2);
    }
    let mut cursor = from;
    while let Some(start) = find_subsequence(bytes, cursor, b"--") {
        if bytes.get(start + 2) == Some(&b'>') {
            return Some(start + 3);
        }
        if bytes.get(start + 2) == Some(&b'!') && bytes.get(start + 3) == Some(&b'>') {
            return Some(start + 4);
        }
        cursor = start + 1;
    }
    None
}

/// Finds the end tag closing a raw-text element, returning the offset
/// of its `<`. The content before it is raw text, never markup.
fn find_raw_text_end(bytes: &[u8], from: usize, tag_name: &str) -> Option<usize> {
    let name_bytes = tag_name.as_bytes();
    let mut cursor = from;
    while let Some(start) = find_subsequence(bytes, cursor, b"</") {
        let name_start = start + 2;
        if bytes.len() >= name_start + name_bytes.len()
            && bytes[name_start..name_start + name_bytes.len()].eq_ignore_ascii_case(name_bytes)
            && is_tag_name_boundary(bytes.get(name_start + name_bytes.len()).copied())
        {
            return Some(start);
        }
        cursor = start + 2;
    }
    None
}

// A quote only opens a quoted value when it follows `=`; a quote
// inside an unquoted value is literal text, not a delimiter.
fn opens_quoted_value(state: &PrefilterState, byte: u8) -> bool {
    matches!(byte, b'"' | b'\'') && state.last_significant == Some(b'=')
}

// Only treat `srcset` as an attribute when it follows whitespace,
// `>`, or `/`, so `data-srcset` and similar names pass through.
fn is_srcset_attribute_at(bytes: &[u8], index: usize) -> bool {
    let preceded_by_separator = index == 0
        || matches!(
            bytes[index - 1],
            b' ' | b'\t' | b'\n' | b'\x0C' | b'\r' | b'>' | b'/'
        );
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
/// Follows the HTML tokenizer rules: numeric references decode with or
/// without a trailing semicolon, hex references accept `x` and `X`, and
/// named references decode when they name a single ASCII character (the
/// set that can carry URL structure), plus the legacy semicolon-less
/// names when they are not followed by `=` in an attribute value.
/// Unknown or malformed references pass through unchanged.
fn decode_html_entities(value: &str) -> String {
    let mut decoded = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(index) = rest.find('&') {
        decoded.push_str(&rest[..index]);
        rest = &rest[index..];
        match decode_character_reference(rest) {
            Some((character, consumed)) => {
                decoded.push(character);
                rest = &rest[consumed..];
            }
            None => {
                decoded.push('&');
                rest = &rest[1..];
            }
        }
    }
    decoded.push_str(rest);
    decoded
}

/// Decodes one character reference at the start of `input`, which must
/// begin with `&`. Returns the decoded character and the number of bytes
/// consumed, including the leading `&` and any trailing `;`.
fn decode_character_reference(input: &str) -> Option<(char, usize)> {
    let bytes = input.as_bytes();
    if bytes.get(1) == Some(&b'#') {
        let (radix, digits_start) = match bytes.get(2) {
            Some(b'x' | b'X') => (16, 3),
            _ => (10, 2),
        };
        let digits = &input[digits_start..];
        let digits_len = digits
            .find(|character: char| !character.is_digit(radix))
            .unwrap_or(digits.len());
        if digits_len == 0 {
            return None;
        }
        let mut value: u32 = 0;
        for character in digits[..digits_len].chars() {
            let digit = character
                .to_digit(radix)
                .expect("digit run only holds digits");
            value = (value * radix + digit).min(0x11_0000);
        }
        let digits_end = digits_start + digits_len;
        let consumed = digits_end + usize::from(bytes.get(digits_end) == Some(&b';'));
        return Some((numeric_character_reference_char(value), consumed));
    }

    let name_end = input[1..]
        .find(|character: char| !character.is_ascii_alphanumeric())
        .map(|offset| 1 + offset)
        .unwrap_or(input.len());
    if name_end == 1 {
        return None;
    }
    let name = &input[1..name_end];
    if bytes.get(name_end) == Some(&b';') {
        return named_ascii_character_reference(name).map(|character| (character, name_end + 1));
    }
    if bytes.get(name_end) == Some(&b'=') {
        return None;
    }
    legacy_named_character_reference(name).map(|character| (character, name_end))
}

/// Maps a numeric character reference value the way the HTML tokenizer
/// does: null, surrogates and out-of-range values become U+FFFD, and the
/// C1 range follows the Windows-1252 replacement table.
fn numeric_character_reference_char(value: u32) -> char {
    match value {
        0x00 => '\u{FFFD}',
        0x80 => '\u{20AC}',
        0x82 => '\u{201A}',
        0x83 => '\u{0192}',
        0x84 => '\u{201E}',
        0x85 => '\u{2026}',
        0x86 => '\u{2020}',
        0x87 => '\u{2021}',
        0x88 => '\u{02C6}',
        0x89 => '\u{2030}',
        0x8A => '\u{0160}',
        0x8B => '\u{2039}',
        0x8C => '\u{0152}',
        0x8E => '\u{017D}',
        0x91 => '\u{2018}',
        0x92 => '\u{2019}',
        0x93 => '\u{201C}',
        0x94 => '\u{201D}',
        0x95 => '\u{2022}',
        0x96 => '\u{2013}',
        0x97 => '\u{2014}',
        0x98 => '\u{02DC}',
        0x99 => '\u{2122}',
        0x9A => '\u{0161}',
        0x9B => '\u{203A}',
        0x9C => '\u{0153}',
        0x9E => '\u{017E}',
        0x9F => '\u{0178}',
        0xD800..=0xDFFF => '\u{FFFD}',
        _ => char::from_u32(value).unwrap_or('\u{FFFD}'),
    }
}

/// Named references whose replacement is a single ASCII character.
fn named_ascii_character_reference(name: &str) -> Option<char> {
    Some(match name {
        "Tab" => '\t',
        "NewLine" => '\n',
        "excl" => '!',
        "quot" | "QUOT" => '"',
        "num" => '#',
        "dollar" => '$',
        "percnt" => '%',
        "amp" | "AMP" => '&',
        "apos" => '\'',
        "lpar" => '(',
        "rpar" => ')',
        "ast" => '*',
        "plus" => '+',
        "comma" => ',',
        "period" => '.',
        "sol" => '/',
        "colon" => ':',
        "semi" => ';',
        "lt" | "LT" => '<',
        "equals" => '=',
        "gt" | "GT" => '>',
        "quest" => '?',
        "commat" => '@',
        "lsqb" => '[',
        "bsol" => '\\',
        "rsqb" => ']',
        "Hat" => '^',
        "lowbar" => '_',
        "grave" => '`',
        "lcub" => '{',
        "verbar" => '|',
        "rcub" => '}',
        _ => return None,
    })
}

/// Named references the HTML tokenizer also accepts without a semicolon.
fn legacy_named_character_reference(name: &str) -> Option<char> {
    Some(match name {
        "amp" | "AMP" => '&',
        "quot" | "QUOT" => '"',
        "lt" | "LT" => '<',
        "gt" | "GT" => '>',
        _ => return None,
    })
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
