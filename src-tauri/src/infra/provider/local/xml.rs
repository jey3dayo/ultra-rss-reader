use std::borrow::Cow;
use std::ops::Range;

use quick_xml::encoding::{detect_encoding, DetectedEncoding};
use quick_xml::events::{BytesDecl, Event};
use quick_xml::name::ResolveResult;
use quick_xml::{NsReader, Reader};

use crate::domain::error::{DomainError, DomainResult};

pub(super) fn prepare_feed_body(body: &[u8]) -> DomainResult<Cow<'_, [u8]>> {
    let detected = detect_encoding(body).unwrap_or(DetectedEncoding::AsciiCompatible);
    let utf8 = DetectedEncoding::AsciiCompatible.encoding();
    if detected.encoding() != utf8 {
        let xml = quick_xml::encoding::decode(&body[detected.bom_len()..], detected.encoding())
            .map_err(parse_error)?;
        return rewrite_xml_declaration(xml.as_bytes()).map(Cow::Owned);
    }

    if body.iter().find(|&&byte| matches!(byte, b'<' | b'{')) != Some(&b'<') {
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
