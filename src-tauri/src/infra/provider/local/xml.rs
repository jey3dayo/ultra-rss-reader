use std::borrow::Cow;
use std::ops::Range;

use quick_xml::encoding::{detect_encoding, DetectedEncoding};
use quick_xml::events::{BytesDecl, BytesStart, Event};
use quick_xml::name::ResolveResult;
use quick_xml::{NsReader, Reader};

use crate::domain::error::{DomainError, DomainResult};

const ATOM_NAMESPACE: &str = "http://www.w3.org/2005/Atom";

pub(super) fn prepare_feed_body(body: &[u8]) -> DomainResult<Cow<'_, [u8]>> {
    let prepared = decode_feed_body(body)?;
    Ok(match remove_empty_atom_text_constructs(&prepared) {
        Some(stripped) => Cow::Owned(stripped),
        None => prepared,
    })
}

fn decode_feed_body(body: &[u8]) -> DomainResult<Cow<'_, [u8]>> {
    let detected = detect_encoding(body).unwrap_or(DetectedEncoding::AsciiCompatible);
    let utf8 = DetectedEncoding::AsciiCompatible.encoding();
    if detected.encoding() != utf8 {
        let xml = quick_xml::encoding::decode(&body[detected.bom_len()..], detected.encoding())
            .map_err(parse_error)?;
        return rewrite_xml_declaration(xml.as_bytes()).map(Cow::Owned);
    }

    if !starts_with_xml_markup(body) {
        return Ok(Cow::Borrowed(body));
    }

    let mut reader = Reader::from_reader(body);
    reader.config_mut().trim_text(true);
    if let Ok(Event::Decl(declaration)) = reader.read_event() {
        if let Some(encoding) = declaration.encoder().filter(|&encoding| encoding != utf8) {
            // feed-rs 3.1 can decode bytes as UTF-8 before it reads the XML declaration.
            let xml = quick_xml::encoding::decode(&body[detected.bom_len()..], encoding)
                .map_err(parse_error)?;
            return rewrite_xml_declaration(xml.as_bytes()).map(Cow::Owned);
        }
    }

    if std::str::from_utf8(body).is_err() {
        if let Some(element) = malformed_rss_channel_title(body) {
            return Ok(Cow::Owned(
                [&body[..element.start], &body[element.end..]].concat(),
            ));
        }
    }
    Ok(Cow::Borrowed(body))
}

fn rewrite_xml_declaration(xml: &[u8]) -> DomainResult<Vec<u8>> {
    let mut reader = Reader::from_reader(xml);
    reader.config_mut().trim_text(true);
    let Event::Decl(declaration) = reader.read_event().map_err(parse_error)? else {
        return Ok(xml.to_vec());
    };
    let version = declaration.version().map_err(parse_error)?;
    let standalone = declaration.standalone().transpose().map_err(parse_error)?;
    let utf8 = BytesDecl::new(&version, Some("UTF-8"), standalone.as_deref());
    Ok([
        b"<?",
        utf8.as_bytes(),
        b"?>",
        &xml[reader.buffer_position() as usize..],
    ]
    .concat())
}

fn parse_error(error: impl std::fmt::Display) -> DomainError {
    DomainError::Parse(error.to_string())
}

fn malformed_rss_channel_title(body: &[u8]) -> Option<Range<usize>> {
    // Keep byte offsets aligned so only the title containing malformed bytes is removed.
    let mut probe = Vec::with_capacity(body.len());
    for chunk in body.utf8_chunks() {
        probe.extend_from_slice(chunk.valid().as_bytes());
        probe.resize(probe.len() + chunk.invalid().len(), b'?');
    }
    let (element, content) = rss_channel_title(&probe)?;
    std::str::from_utf8(&body[content])
        .is_err()
        .then_some(element)
}

pub(super) fn has_empty_rss_channel_title(body: &[u8]) -> bool {
    let Some((_, content)) = rss_channel_title(body) else {
        return false;
    };
    let mut reader = Reader::from_reader(&body[content]);
    loop {
        match reader.read_event() {
            Ok(Event::Comment(_) | Event::PI(_)) => {}
            Ok(Event::CData(text)) if text.is_empty() => {}
            Ok(Event::Eof) => return true,
            _ => return false,
        }
    }
}

fn rss_channel_title(body: &[u8]) -> Option<(Range<usize>, Range<usize>)> {
    let mut reader = NsReader::from_reader(body);
    reader.config_mut().expand_empty_elements = true;
    let mut depth = 0;
    let mut in_channel = false;
    let mut title = None;

    loop {
        let start = reader.buffer_position() as usize;
        let (namespace, event) = reader.read_resolved_event().ok()?;
        let is_rss = match namespace {
            ResolveResult::Unbound => true,
            ResolveResult::Bound(ns) => ns.as_ref() == "http://purl.org/rss/1.0/",
            ResolveResult::Unknown(_) => false,
        };
        match event {
            Event::Start(element) => match (depth, is_rss, element.local_name().as_ref()) {
                (0, _, "rss" | "RDF") => depth += 1,
                (0, _, _) => return None,
                (1, true, "channel") => {
                    in_channel = true;
                    depth += 1;
                }
                (2, true, "title") if in_channel => {
                    let content = reader.read_to_end(element.name()).ok()?;
                    let end = reader.buffer_position() as usize;
                    title = Some((start..end, content.start as usize..content.end as usize));
                }
                _ => depth += 1,
            },
            Event::End(_) if depth == 2 && in_channel => return title,
            Event::End(_) => depth -= 1,
            Event::Eof => return None,
            _ => {}
        }
    }
}

fn starts_with_xml_markup(body: &[u8]) -> bool {
    body.iter().find(|&&byte| matches!(byte, b'<' | b'{')) == Some(&b'<')
}

fn remove_empty_atom_text_constructs(body: &[u8]) -> Option<Vec<u8>> {
    if !starts_with_xml_markup(body) {
        return None;
    }
    let removals = collect_empty_atom_removals(body)?;
    if removals.is_empty() {
        return None;
    }
    Some(remove_ranges(body, &removals))
}

fn collect_empty_atom_removals(body: &[u8]) -> Option<Vec<Range<usize>>> {
    let mut reader = NsReader::from_reader(body);
    let mut depth = 0usize;
    let mut removals: Vec<Range<usize>> = Vec::new();

    loop {
        let start = reader.buffer_position() as usize;
        let (namespace, event) = reader.read_resolved_event().ok()?;
        let is_atom = is_atom_namespace(namespace);
        match event {
            Event::Start(element) if depth == 0 => {
                if !is_atom_root(&element) {
                    return None;
                }
                depth += 1;
            }
            Event::Start(element) if is_atom && is_removable_when_empty(&element) => {
                remove_if_blank_element(&mut reader, body, start, &element, &mut removals)?;
            }
            Event::Empty(element) if depth > 0 && is_atom && is_removable_when_empty(&element) => {
                removals.push(start..reader.buffer_position() as usize);
            }
            Event::Start(_) => depth += 1,
            Event::End(_) => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }

    Some(removals)
}

fn is_atom_namespace(namespace: ResolveResult) -> bool {
    match namespace {
        ResolveResult::Unbound => true,
        ResolveResult::Bound(ns) => ns.as_ref() == ATOM_NAMESPACE,
        ResolveResult::Unknown(_) => false,
    }
}

fn is_atom_root(element: &BytesStart<'_>) -> bool {
    matches!(element.local_name().as_ref(), "feed" | "entry")
}

fn remove_if_blank_element(
    reader: &mut NsReader<&[u8]>,
    body: &[u8],
    start: usize,
    element: &BytesStart<'_>,
    removals: &mut Vec<Range<usize>>,
) -> Option<()> {
    let content = reader.read_to_end(element.name()).ok()?;
    let end = reader.buffer_position() as usize;
    if is_blank_xml(&body[content.start as usize..content.end as usize]) {
        removals.push(start..end);
    }
    Some(())
}

fn remove_ranges(body: &[u8], removals: &[Range<usize>]) -> Vec<u8> {
    let mut stripped = Vec::with_capacity(body.len());
    let mut cursor = 0;
    for removal in removals {
        stripped.extend_from_slice(&body[cursor..removal.start]);
        cursor = removal.end;
    }
    stripped.extend_from_slice(&body[cursor..]);
    stripped
}

fn is_removable_when_empty(element: &BytesStart<'_>) -> bool {
    match element.local_name().as_ref() {
        "title" | "subtitle" | "summary" | "rights" => true,
        "content" => matches!(element.try_get_attribute("src"), Ok(None)),
        _ => false,
    }
}

fn is_blank_xml(content: &[u8]) -> bool {
    let mut reader = Reader::from_reader(content);
    loop {
        match reader.read_event() {
            Ok(Event::Text(text)) if text.bytes().all(|byte| byte.is_ascii_whitespace()) => {}
            Ok(Event::CData(text)) if text.is_empty() => {}
            Ok(Event::Eof) => return true,
            _ => return false,
        }
    }
}
