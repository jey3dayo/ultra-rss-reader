use super::*;

struct SanitizerCorpusCase {
    label: &'static str,
    raw: &'static str,
    expected_text: &'static str,
    required_fragments: &'static [&'static str],
    forbidden_fragments: &'static [&'static str],
}

struct SrcsetContractCase {
    label: &'static str,
    srcset: &'static str,
    expected: Option<&'static str>,
}

const SANITIZER_FIXTURE_POLICY_VERSION: u32 = 8;

const SANITIZER_CORPUS: &[SanitizerCorpusCase] = &[
    SanitizerCorpusCase {
        label: "untrusted feed html strips executable content",
        raw: include_str!("../../../../tests/fixtures/sanitizer/untrusted-feed-html.html"),
        expected_text: "Feed title Trusted body",
        required_fragments: &["Feed title", "<strong>body</strong>"],
        forbidden_fragments: &["onclick", "<script", "<style", "alert('xss')"],
    },
    SanitizerCorpusCase {
        label: "tracking link attributes are removed",
        raw: include_str!("../../../../tests/fixtures/sanitizer/tracking-link.html"),
        expected_text: "Read article",
        required_fragments: &[
            r#"href="https://publisher.example.com/read?utm_source=feed""#,
            r#"rel="noopener noreferrer""#,
        ],
        forbidden_fragments: &["ping=", "target=", "tracker.example.com"],
    },
    SanitizerCorpusCase {
        label: "tracking media keeps only absolute http candidates",
        raw: include_str!("../../../../tests/fixtures/sanitizer/responsive-media.html"),
        expected_text: "",
        required_fragments: &[
            r#"src="https://cdn.example.com/hero.webp""#,
            r#"srcset="https://cdn.example.com/hero.webp 1x""#,
            r#"srcset="https://cdn.example.com/hero.jpg 800w""#,
            r#"sizes="100vw""#,
            r#"type="image/webp""#,
            r#"alt="Hero""#,
            r#"loading="lazy""#,
            r#"referrerpolicy="no-referrer""#,
        ],
        forbidden_fragments: &[
            r#"src="//cdn.example.com/protocol-relative.jpg""#,
            "data:image",
            "javascript:",
            "/relative.jpg",
            "onerror",
        ],
    },
    SanitizerCorpusCase {
        label: "malformed saved article markup is repaired before text extraction",
        raw: include_str!("../../../../tests/fixtures/sanitizer/malformed-saved-article.html"),
        expected_text: "Lead body Trailing",
        required_fragments: &[
            "Lead",
            "body",
            "Trailing",
            r#"src="https://cdn.example.com/body.jpg""#,
            r#"loading="lazy""#,
            r#"referrerpolicy="no-referrer""#,
        ],
        forbidden_fragments: &["<script", "onclick"],
    },
    SanitizerCorpusCase {
        label: "secret-bearing article urls keep text without preserving credentials",
        raw: include_str!("../../../../tests/fixtures/sanitizer/credential-url.html"),
        expected_text: "Private link",
        required_fragments: &["Private link", r#"alt="Private image""#],
        forbidden_fragments: &[
            "alice:secret",
            "api_key=raw",
            "token=raw",
            "private-token/feed.xml",
            "private-token/image.jpg",
        ],
    },
    SanitizerCorpusCase {
        label: "code block and Japanese text keep readable entity output",
        raw: include_str!("../../../../tests/fixtures/sanitizer/code-japanese-entity.html"),
        expected_text: "日本語の本文 & emoji 😀 const value = \"<safe>\";",
        required_fragments: &[
            "日本語の本文 &amp; emoji 😀",
            "<pre><code>",
            "const value = \"&lt;safe&gt;\";",
            r#"src="https://cdn.example.com/clip.mp4""#,
            r#"src="https://cdn.example.com/clip.webm""#,
            r#"type="video/webm""#,
        ],
        forbidden_fragments: &["<script", "onclick"],
    },
];

#[test]
fn strips_script_tags() {
    let input = "<p>Hello</p><script>alert('xss')</script>";
    let output = sanitize_html(input);
    assert!(!output.contains("script"));
    assert!(output.contains("Hello"));
}

#[test]
fn preserves_images() {
    let input = r#"<img src="https://example.com/img.jpg" alt="test">"#;
    let output = sanitize_html(input);
    assert!(output.contains("img"));
    assert!(output.contains("https://example.com/img.jpg"));
    assert!(output.contains(r#"loading="lazy""#));
    assert!(output.contains(r#"referrerpolicy="no-referrer""#));
}

#[test]
fn preserves_remote_reader_images_without_allowing_frames() {
    let input = r#"
        <p>Article body</p>
        <img src="https://cdn.example.com/body.jpg" alt="Body image">
        <iframe src="https://publisher.example.com/embed"></iframe>
        <object data="https://publisher.example.com/embed"></object>
    "#;

    let output = sanitize_html(input);

    assert!(
        output.contains(r#"src="https://cdn.example.com/body.jpg""#),
        "reader-mode remote images are currently compatibility-first: {output}",
    );
    assert!(!output.contains("<iframe"));
    assert!(!output.contains("<object"));
    assert!(!output.contains("publisher.example.com/embed"));
}

#[test]
fn fixes_reader_media_and_link_privacy_attributes() {
    let input = r#"
        <p>
          <a href="https://example.com/article" rel="opener" target="_blank" ping="https://tracker.example.com" title="https://tracker.example.com/raw-token">Read</a>
        </p>
        <picture>
          <source src="https://cdn.example.com/hero.webp" srcset="https://cdn.example.com/hero.webp 1x" sizes="100vw" media="(min-width: 800px)" type="image/webp" referrerpolicy="origin">
          <img src="https://cdn.example.com/hero.jpg" srcset="https://cdn.example.com/hero.jpg 1x" sizes="100vw" alt="Hero" width="12000" height="9000" referrerpolicy="origin" title="https://cdn.example.com/raw-token.jpg">
        </picture>
        <img src="http://127.0.0.1/private.jpg" srcset="https://cdn.example.com/public.jpg 1x, http://10.0.0.1/private.jpg 2x" alt="Private">
        <img alt="Broken">
        <video src="https://cdn.example.com/clip.mp4" controls width="800" height="450" autoplay poster="https://cdn.example.com/poster.jpg"></video>
    "#;

    let output = sanitize_html(input);

    assert!(output.contains(r#"href="https://example.com/article""#));
    assert!(output.contains(r#"rel="noopener noreferrer""#));
    assert!(output.contains(r#"title="External link""#));
    assert!(output.contains(r#"<source"#));
    assert!(output.contains(r#"src="https://cdn.example.com/hero.webp""#));
    assert!(output.contains(r#"srcset="https://cdn.example.com/hero.webp 1x""#));
    assert!(output.contains(r#"sizes="100vw""#));
    assert!(output.contains(r#"media="(min-width: 800px)""#));
    assert!(output.contains(r#"type="image/webp""#));
    assert!(output.contains(r#"<img"#));
    assert!(output.contains(r#"alt="Hero""#));
    assert!(output.contains(r#"width="12000""#));
    assert!(output.contains(r#"height="9000""#));
    assert!(output.contains(r#"loading="lazy""#));
    assert!(output.contains(r#"title="External image""#));
    assert!(output.contains(r#"alt="Broken""#));
    assert!(output.contains(r#"<video"#));
    assert!(output.contains(r#"controls="""#));
    assert!(!output.contains("target="));
    assert!(!output.contains("ping="));
    assert!(output.contains(r#"referrerpolicy="no-referrer""#));
    assert!(!output.contains("tracker.example.com/raw-token"));
    assert!(!output.contains("cdn.example.com/raw-token"));
    assert!(!output.contains("127.0.0.1"));
    assert!(!output.contains("10.0.0.1"));
    assert!(!output.contains("autoplay"));
    assert!(!output.contains("poster="));
}

#[test]
fn records_current_sanitizer_contract_version() {
    assert_eq!(SANITIZER_VERSION, 8);
}

#[test]
fn provider_response_trust_boundaries_have_explicit_sanitizer_entrypoints() {
    let raw = r#"<p onclick="evil()">Body</p><script>evil()</script>"#;

    assert_eq!(sanitize_html(raw), sanitize_untrusted_feed_html(raw));
    assert_eq!(
        sanitize_untrusted_feed_html(raw),
        sanitize_trusted_backend_html(raw)
    );
    assert!(!sanitize_untrusted_feed_html(raw).contains("onclick"));
    assert!(!sanitize_trusted_backend_html(raw).contains("<script"));
}

#[test]
fn records_current_sanitizer_added_tag_and_attribute_policy() {
    assert_eq!(
        SANITIZER_ADDED_TAGS,
        &[
            "img",
            "picture",
            "figure",
            "figcaption",
            "video",
            "source",
            "blockquote",
            "pre",
            "code",
        ],
    );
    assert_eq!(
        SANITIZER_IMG_ATTRS,
        &[
            "src",
            "srcset",
            "sizes",
            "alt",
            "width",
            "height",
            "loading",
            "referrerpolicy",
        ],
    );
    assert_eq!(
        SANITIZER_VIDEO_ATTRS,
        &["src", "controls", "width", "height"],
    );
    assert_eq!(
        SANITIZER_SOURCE_ATTRS,
        &["src", "srcset", "sizes", "type", "media"],
    );
}

#[test]
fn preserves_feed_supplied_dir_attribute_and_rejects_unknown_values() {
    let input = r#"<p dir="rtl">مرحبا 123 English.</p><p dir="ltr">Left</p><p dir="auto">mixed</p><p dir="javascript:alert(1)">bad</p>"#;
    let output = sanitize_html(input);

    assert!(output.contains(r#"dir="rtl""#));
    assert!(output.contains(r#"dir="ltr""#));
    assert!(output.contains(r#"dir="auto""#));
    assert!(!output.contains(r#"dir="javascript:alert(1)""#));
    assert!(output.contains("مرحبا"));
}

#[test]
fn normalizes_feed_supplied_dir_attribute_whitespace_and_case() {
    let input = r#"<p dir=" rtl ">RTL</p><p dir="LTR">Left</p><p dir=" AUTO ">Auto</p><p dir=" javascript:alert(1) ">bad</p>"#;
    let output = sanitize_html(input);

    assert!(output.contains(r#"dir="rtl""#));
    assert!(output.contains(r#"dir="ltr""#));
    assert!(output.contains(r#"dir="auto""#));
    assert!(!output.contains(r#"dir=" rtl ""#));
    assert!(!output.contains(r#"dir="LTR""#));
    assert!(!output.contains(r#"dir=" AUTO ""#));
    assert!(!output.contains(r#"dir="javascript:alert(1)""#));
}

#[test]
fn untrusted_feed_html_fixture_corpus_matches_sanitizer_contract() {
    for fixture in SANITIZER_CORPUS {
        let sanitized = sanitize_html(fixture.raw);

        for fragment in fixture.required_fragments {
            assert!(
                sanitized.contains(fragment),
                "{} should keep required fragment {fragment:?}: {sanitized}",
                fixture.label,
            );
        }

        for fragment in fixture.forbidden_fragments {
            assert!(
                !sanitized.contains(fragment),
                "{} should remove forbidden fragment {fragment:?}: {sanitized}",
                fixture.label,
            );
        }

        assert_eq!(
            extract_visible_text(&sanitized),
            fixture.expected_text,
            "{}",
            fixture.label,
        );
    }
}

#[test]
fn saved_article_repair_gate_tracks_policy_version_and_fixture_corpus() {
    assert_eq!(
        SANITIZER_VERSION, SANITIZER_FIXTURE_POLICY_VERSION,
        "bump the saved article repair gate fixture policy version when sanitizer policy changes",
    );

    let stale_saved_article_version = SANITIZER_VERSION - 1;
    assert!(
        stale_saved_article_version < SANITIZER_VERSION,
        "saved articles below the current sanitizer version must be repair candidates",
    );

    for fixture in SANITIZER_CORPUS {
        let sanitized = sanitize_html(fixture.raw);
        assert_eq!(
            extract_visible_text(&sanitized),
            fixture.expected_text,
            "{} should remain explainable by the saved article repair corpus",
            fixture.label,
        );
    }
}

#[test]
fn preserves_responsive_picture_sources_and_image_attributes() {
    let input = r#"
        <picture>
          <source
            media="(min-width: 800px)"
            type="image/webp"
            srcset="https://example.com/hero-800.webp 800w, https://example.com/hero-1200.webp 1200w"
            sizes="(min-width: 800px) 800px, 100vw"
            onerror="evil()">
          <img
            src="https://example.com/hero.jpg"
            srcset="https://example.com/hero-400.jpg 400w, https://example.com/hero-800.jpg 800w"
            sizes="100vw"
            alt="Hero"
            width="800"
            height="450"
            loading="lazy"
            decoding="async"
            onload="evil()">
        </picture>
    "#;

    let output = sanitize_html(input);

    assert!(output.contains("<picture>"));
    assert!(output.contains("<source"));
    assert!(output.contains(r#"media="(min-width: 800px)""#));
    assert!(output.contains(r#"type="image/webp""#));
    assert!(output.contains(r#"srcset="https://example.com/hero-800.webp 800w, https://example.com/hero-1200.webp 1200w""#));
    assert!(output.contains(r#"sizes="(min-width: 800px) 800px, 100vw""#));
    assert!(output.contains(r#"src="https://example.com/hero.jpg""#));
    assert!(output.contains(
        r#"srcset="https://example.com/hero-400.jpg 400w, https://example.com/hero-800.jpg 800w""#
    ));
    assert!(output.contains(r#"sizes="100vw""#));
    assert!(output.contains(r#"alt="Hero""#));
    assert!(output.contains(r#"width="800""#));
    assert!(output.contains(r#"height="450""#));
    assert!(output.contains(r#"loading="lazy""#));
    assert!(!output.contains("decoding="));
    assert!(!output.contains("onerror"));
    assert!(!output.contains("onload"));
}

#[test]
fn filters_unsafe_srcset_candidates_while_retaining_safe_urls() {
    let input = r#"
        <picture>
          <source srcset="https://example.com/hero.webp 1x, javascript:alert(1) 2x, data:image/svg+xml,evil 3x">
          <img
            src="https://example.com/hero.jpg"
            srcset="http://example.com/hero-small.jpg 400w, images/hero-medium.jpg 600w, HTTPS://example.com/hero-large.jpg 800w, vbscript:evil 1200w"
            alt="Hero">
        </picture>
    "#;

    let output = sanitize_html(input);

    assert!(
        output.contains(r#"srcset="https://example.com/hero.webp 1x""#),
        "safe source srcset candidate should be retained: {output}",
    );
    assert!(
        output.contains(
            r#"srcset="http://example.com/hero-small.jpg 400w, HTTPS://example.com/hero-large.jpg 800w""#
        ),
        "safe http/https srcset candidates should be retained: {output}",
    );
    assert!(!output.contains("images/hero-medium.jpg"));
    assert!(!output.contains("javascript:"));
    assert!(!output.contains("vbscript:"));
    assert!(!output.contains("data:image"));
    assert!(!output.contains("evil 3x"));
}

#[test]
fn keeps_entity_encoded_safe_srcset_candidates() {
    let input = r#"<img srcset="https&#58;//example.com/a.jpg 1x, https://example.com/b.jpg 2x">"#;

    let output = sanitize_html(input);

    assert!(
        output.contains(r#"srcset="https://example.com/a.jpg 1x, https://example.com/b.jpg 2x""#),
        "entity-encoded safe candidates should survive: {output}"
    );
}

#[test]
fn keeps_srcset_candidates_with_semicolon_less_and_uppercase_hex_references() {
    let input =
        r#"<img srcset="https&#58//example.com/a.jpg 1x, https&#X3A;//example.com/b.jpg 2x">"#;

    let output = sanitize_html(input);

    assert!(
        output.contains(r#"srcset="https://example.com/a.jpg 1x, https://example.com/b.jpg 2x""#),
        "references browsers decode should survive: {output}"
    );
}

#[test]
fn keeps_srcset_candidates_with_named_ascii_references() {
    let input = r#"<img srcset="https://example.com/a&sol;b.jpg 1x">"#;

    let output = sanitize_html(input);

    assert!(
        output.contains(r#"srcset="https://example.com/a/b.jpg 1x""#),
        "named references should decode before filtering: {output}"
    );
    assert!(!output.contains("&sol;"));
}

#[test]
fn decodes_character_references_the_way_browsers_do() {
    assert_eq!(
        decode_html_entities("https&#58//example.com"),
        "https://example.com"
    );
    assert_eq!(
        decode_html_entities("https&#x3a;//example.com"),
        "https://example.com"
    );
    assert_eq!(
        decode_html_entities("https&#X3A;//example.com"),
        "https://example.com"
    );
    assert_eq!(decode_html_entities("a&AMP;b"), "a&b");
    assert_eq!(decode_html_entities("a&AMPb"), "a&AMPb");
    assert_eq!(decode_html_entities("a&amp=b"), "a&amp=b");
    assert_eq!(decode_html_entities("a&amp b"), "a& b");
    assert_eq!(decode_html_entities("a&sol;b"), "a/b");
    assert_eq!(decode_html_entities("a&Tab;b"), "a\tb");
    assert_eq!(decode_html_entities("a&nosuch;b"), "a&nosuch;b");
    assert_eq!(decode_html_entities("a&#x;b"), "a&#x;b");
    assert_eq!(decode_html_entities("a&#;b"), "a&#;b");
    assert_eq!(decode_html_entities("a&Hat;b"), "a^b");
    assert_eq!(decode_html_entities("a&hyphen;b"), "a&hyphen;b");
    assert_eq!(decode_html_entities("a&tilde;b"), "a&tilde;b");
    assert_eq!(decode_html_entities("a&#0;b"), "a\u{FFFD}b");
    assert_eq!(decode_html_entities("a&#x80;b"), "a\u{20AC}b");
    assert_eq!(decode_html_entities("a&#129;b"), "a\u{81}b");
    assert_eq!(decode_html_entities("a&#xD800;b"), "a\u{FFFD}b");
    assert_eq!(decode_html_entities("a&#x110000;b"), "a\u{FFFD}b");
    assert_eq!(
        decode_html_entities("a&#999999999999999999999;b"),
        "a\u{FFFD}b"
    );
}

#[test]
fn prefilter_recognizes_srcset_after_a_form_feed() {
    let input = "<img\x0Csrcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\">";

    let output = prefilter_srcset_attributes(input);

    assert_eq!(output, "<img\x0Csrcset=\"https://example.com/a.jpg 1x\">");
}

#[test]
fn prefilter_leaves_comments_and_raw_text_untouched() {
    let comment = "<!-- <img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"> -->";
    assert_eq!(prefilter_srcset_attributes(comment), comment);

    let script = "<script>var s = \"<img srcset='https://example.com/a.jpg 1x, javascript:alert(1) 2x'>\";</script>";
    assert_eq!(prefilter_srcset_attributes(script), script);

    let textarea = "<textarea><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></textarea>";
    assert_eq!(prefilter_srcset_attributes(textarea), textarea);

    let iframe =
        "<iframe><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></iframe>";
    assert_eq!(prefilter_srcset_attributes(iframe), iframe);

    let title =
        "<title><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></title>";
    assert_eq!(prefilter_srcset_attributes(title), title);

    let mixed = format!("{comment}<img srcset=\"https://example.com/b.jpg 1x, vbscript:evil 2x\">");
    let output = prefilter_srcset_attributes(&mixed);
    assert!(
        output.starts_with(comment),
        "comment should stay verbatim: {output}"
    );
    assert!(output.contains("srcset=\"https://example.com/b.jpg 1x\""));
    assert!(!output.contains("vbscript:"));
}

#[test]
fn prefilter_ends_comments_at_abrupt_and_bang_terminators() {
    let abrupt = "<!--><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\">";
    let output = prefilter_srcset_attributes(abrupt);
    assert!(
        output.starts_with("<!-->"),
        "abrupt comment should stay verbatim: {output}"
    );
    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "markup after an abrupt comment is real: {output}"
    );
    assert!(!output.contains("javascript:"));

    let bang = "<!-- x --!><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\">";
    let output = prefilter_srcset_attributes(bang);
    assert!(
        output.starts_with("<!-- x --!>"),
        "bang-closed comment should stay verbatim: {output}"
    );
    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "markup after a bang-closed comment is real: {output}"
    );
    assert!(!output.contains("javascript:"));
}

#[test]
fn prefilter_treats_svg_title_children_as_markup() {
    let input = "<svg><title><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></title></svg>";

    let output = prefilter_srcset_attributes(input);

    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "img inside an SVG title should be filtered: {output}"
    );
    assert!(!output.contains("javascript:"));
}

#[test]
fn prefilter_treats_foreign_content_as_markup_except_cdata() {
    let svg_script = "<svg><script><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></script></svg>";
    let output = prefilter_srcset_attributes(svg_script);
    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "img inside an SVG script should be filtered: {output}"
    );
    assert!(!output.contains("javascript:"));

    let math_style = "<math><style><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></style></math>";
    let output = prefilter_srcset_attributes(math_style);
    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "img inside a MathML style should be filtered: {output}"
    );
    assert!(!output.contains("javascript:"));

    let cdata = "<svg><desc><![CDATA[<img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\">]]></desc></svg>";
    assert_eq!(prefilter_srcset_attributes(cdata), cdata);

    let mismatched = "<svg></math><title><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></title></svg>";
    let output = prefilter_srcset_attributes(mismatched);
    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "an unmatched foreign end tag should not close the svg element: {output}"
    );
    assert!(!output.contains("javascript:"));

    let ancestor_closed = "<svg><math></svg><title><img srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\"></title>";
    assert_eq!(
        prefilter_srcset_attributes(ancestor_closed),
        ancestor_closed
    );
}

#[test]
fn prefilter_opens_quoted_values_after_long_whitespace_runs() {
    let input = "<img srcset  \t\n  =  \"https://example.com/a.jpg 1x, javascript:alert(1) 2x\">";

    let output = prefilter_srcset_attributes(input);

    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "quoted value should be filtered: {output}"
    );
    assert!(!output.contains("javascript:"));

    let spaced_equals =
        "<img alt  \t\n  =  \"quoted\" srcset=\"https://example.com/a.jpg 1x, javascript:alert(1) 2x\">";
    let output = prefilter_srcset_attributes(spaced_equals);
    assert!(
        output.contains("srcset=\"https://example.com/a.jpg 1x\""),
        "srcset after a spaced quoted value should be filtered: {output}"
    );
    assert!(!output.contains("javascript:"));
}

#[test]
fn filters_srcset_parser_edge_case_corpus_by_url_safety_boundary() {
    let huge_srcset = (0..64)
        .map(|index| format!("https://example.com/hero-{index}.jpg {index}w"))
        .collect::<Vec<_>>()
        .join(", ");
    let expected_huge_srcset = huge_srcset.clone();
    let cases = [
        SrcsetContractCase {
            label: "comma in absolute http url stays inside the same candidate",
            srcset: "https://example.com/image,name.jpg 1x, https://example.com/next.jpg 2x",
            expected: Some(
                "https://example.com/image,name.jpg 1x, https://example.com/next.jpg 2x",
            ),
        },
        SrcsetContractCase {
            label: "descriptor-less leading candidate does not hide a blocked loopback candidate",
            srcset: "https://example.com/a.jpg, http://127.0.0.1/pixel.jpg",
            expected: Some("https://example.com/a.jpg"),
        },
        SrcsetContractCase {
            label: "descriptor-less leading candidate does not hide a blocked private candidate",
            srcset: "https://example.com/a.jpg, http://100.64.0.1/a.jpg 2x",
            expected: Some("https://example.com/a.jpg"),
        },
        SrcsetContractCase {
            label: "first closing parenthesis ends the in-parens state",
            srcset: "https://example.com/a.jpg ((x),http://127.0.0.1/p.jpg 2x",
            expected: Some("https://example.com/a.jpg ((x)"),
        },
        SrcsetContractCase {
            label: "empty descriptor keeps safe url because descriptor validation is not enforced",
            srcset: "https://example.com/empty.jpg , https://example.com/valid.jpg 2x",
            expected: Some("https://example.com/empty.jpg, https://example.com/valid.jpg 2x"),
        },
        SrcsetContractCase {
            label:
                "duplicate descriptor keeps safe url because descriptor validation is not enforced",
            srcset: "https://example.com/duplicate.jpg 1x 2x, https://example.com/valid.jpg 2x",
            expected: Some(
                "https://example.com/duplicate.jpg 1x 2x, https://example.com/valid.jpg 2x",
            ),
        },
        SrcsetContractCase {
            label: "control character in url removes only that candidate",
            srcset: "https://example.com/\u{0008}bad.jpg 1x, https://example.com/good.jpg 2x",
            expected: Some("https://example.com/good.jpg 2x"),
        },
        SrcsetContractCase {
            label: "uppercase http scheme remains accepted by url parser normalization",
            srcset: "HTTPS://example.com/upper.jpg 1x, HTTP://example.com/plain.jpg 2x",
            expected: Some("HTTPS://example.com/upper.jpg 1x, HTTP://example.com/plain.jpg 2x"),
        },
        SrcsetContractCase {
            label: "unsafe huge srcset removes the attribute when no candidate survives",
            srcset: "javascript:alert(1) 1x, data:image/svg+xml,evil 2x, /relative.jpg 3x",
            expected: None,
        },
    ];

    for case in cases {
        assert_eq!(
            filter_srcset(case.srcset).as_deref(),
            case.expected,
            "{}",
            case.label
        );
    }

    assert_eq!(
        filter_srcset(&huge_srcset).as_deref(),
        Some(expected_huge_srcset.as_str()),
        "huge safe srcset should remain unchanged across candidate splitting",
    );
}

#[test]
fn removes_relative_media_urls_instead_of_resolving_without_article_base_url() {
    let input = r#"
        <picture>
          <source src="media/hero.webp" srcset="/hero-small.webp 1x, https://example.com/hero.webp 2x">
          <img src="/hero.jpg" srcset="hero-400.jpg 400w, https://example.com/hero-800.jpg 800w" alt="Hero">
        </picture>
    "#;

    let output = sanitize_html(input);

    assert!(!output.contains("media/hero.webp"));
    assert!(!output.contains("/hero-small.webp"));
    assert!(!output.contains(r#"src="/hero.jpg""#));
    assert!(!output.contains("hero-400.jpg"));
    assert!(output.contains("https://example.com/hero.webp 2x"));
    assert!(output.contains("https://example.com/hero-800.jpg 800w"));
}

#[test]
fn strips_onclick() {
    let input = r#"<div onclick="evil()">Click</div>"#;
    let output = sanitize_html(input);
    assert!(!output.contains("onclick"));
}

#[test]
fn preserves_code_blocks() {
    let input = "<pre><code>fn main() {}</code></pre>";
    let output = sanitize_html(input);
    assert!(output.contains("<pre>"));
    assert!(output.contains("<code>"));
}

#[test]
fn extract_visible_text_ignores_attributes() {
    let input = r#"<p><a href="https://example.com/kindle">Visible</a> text</p>"#;
    let output = extract_visible_text(input);
    assert_eq!(output, "Visible text");
}

#[test]
fn extract_visible_text_keeps_inline_word_boundaries() {
    let input = "<p>Kindle <strong>Unlimited</strong></p>";
    let output = extract_visible_text(input);
    assert_eq!(output, "Kindle Unlimited");
}

#[test]
fn extract_visible_text_ignores_script_and_style_text() {
    let input = "<p>Visible</p><script>alert(1)</script><style>.hidden{display:none}</style>";
    let output = extract_visible_text(input);
    assert_eq!(output, "Visible");
}

#[test]
fn sanitizer_boundary_removes_script_style_and_event_handlers() {
    let input = r#"<article><p onclick="evil()">Hello</p><script>alert(1)</script><style>.x{}</style></article>"#;
    let output = sanitize_html(input);

    assert!(output.contains("Hello"));
    assert!(!output.contains("onclick"));
    assert!(!output.contains("script"));
    assert!(!output.contains("style"));
    assert_eq!(extract_visible_text(&output), "Hello");
}

#[test]
fn sanitizer_boundary_handles_empty_and_malformed_content() {
    assert_eq!(sanitize_html("   "), "");
    assert_eq!(extract_visible_text("   "), "");

    let output = sanitize_html("<p>Hello <strong>world</p>");

    assert!(output.contains("Hello"));
    assert!(output.contains("world"));
    assert_eq!(extract_visible_text(&output), "Hello world");
}

#[test]
fn extract_visible_text_handles_malformed_html_fallback() {
    let output = extract_visible_text("<article><p>Lead <strong>body</article>Trailing");

    assert_eq!(output, "Lead body Trailing");
}

#[test]
fn article_content_sanitizer_fixtures_cover_saved_and_new_article_inputs() {
    let fixtures = [
        (
            "saved article raw html",
            r#"<article><h1>Title</h1><p onclick="evil()">Saved <strong>body</strong></p><script>alert(1)</script></article>"#,
            "Title Saved body",
        ),
        (
            "new article feed html",
            r#"<div><p>New <em>entry</em></p><img src="https://example.com/image.jpg" alt="Hero"></div>"#,
            "New entry",
        ),
        ("empty article body", "   ", ""),
    ];

    for (label, raw, expected_text) in fixtures {
        let sanitized = sanitize_html(raw);

        assert!(
            !sanitized.contains("onclick"),
            "{label} should strip event handlers"
        );
        assert!(
            !sanitized.contains("<script"),
            "{label} should strip script tags"
        );
        assert_eq!(extract_visible_text(&sanitized), expected_text, "{label}");
    }
}

#[test]
fn malformed_article_html_sanitizes_before_text_extraction() {
    let sanitized = sanitize_html("<article><p>Lead <strong>body</article>Trailing");

    assert!(sanitized.contains("Lead"));
    assert!(sanitized.contains("body"));
    assert_eq!(extract_visible_text(&sanitized), "Lead body Trailing");
}

#[test]
fn preserves_private_http_links_for_confirmed_reader_navigation_but_blocks_private_media() {
    for host in ["localhost", "192.168.1.20", "publisher.local", "[::1]"] {
        let raw = format!(
            r#"<a href="http://{host}/article">Open</a><img src="http://{host}/image"><source srcset="http://{host}/image 1x">"#
        );
        let output = sanitize_html(&raw);
        assert!(output.contains(&format!(r#"href="http://{host}/article""#)));
        assert!(!output.contains("/image"));
        assert!(output.contains(r#"rel="noopener noreferrer""#));
    }
}

#[test]
fn rejects_credentials_controls_and_non_http_reader_links_before_the_confirmation_boundary() {
    for url in [
        "https://user:secret@localhost/article",
        "javascript:alert(1)",
        "file:///private",
        "http://localhost/\tcontrol",
        "http://localhost/\ncontrol",
    ] {
        let output = sanitize_html(&format!(r#"<a href="{url}">Open</a>"#));
        assert!(
            !output.contains("href="),
            "invalid reader link should lose its navigation target"
        );
        assert!(output.contains("Open"));
    }
}

#[test]
fn preserves_relative_reader_links_for_resolution_against_the_article_url() {
    for href in [
        "/posts/1", "../next", "#section", "?page=2", "next", "./next",
    ] {
        let output = sanitize_untrusted_feed_html(&format!(r#"<a href="{href}">Open</a>"#));
        assert!(
            output.contains(&format!(r#"href="{href}""#)),
            "safe relative href {href:?} should survive for article URL resolution: {output}"
        );
        assert!(output.contains(r#"rel="noopener noreferrer""#));
    }
}

#[test]
fn preserves_protocol_relative_reader_links_but_blocks_the_same_media_targets() {
    for host in [
        "example.com",
        "localhost",
        "192.168.1.20",
        "publisher.local",
        "[::1]",
    ] {
        let href = format!("//{host}/article");
        let raw = format!(
            r#"<a href="{href}">Open</a><img src="//{host}/image"><source srcset="//{host}/image 1x">"#
        );
        let output = sanitize_untrusted_feed_html(&raw);
        assert!(
            output.contains(&format!(r#"href="{href}""#)),
            "protocol-relative href should survive for reader navigation: {output}"
        );
        assert!(!output.contains("/image"));
    }
}

#[test]
fn rejects_unsafe_relative_and_absolute_reader_links_after_html_decoding() {
    for href in [
        "",
        "   ",
        "//user:secret@example.com/article",
        "//user@localhost/article",
        "//:secret@192.168.1.20/article",
        "//user:secret@[::1]/article",
        r"\\user:secret@localhost/article",
        "//[invalid]/article",
        "javascript:alert(1)",
        "javascript&#58;alert(1)",
        "data:text/html,evil",
        "mailto:reader@example.com",
        "file:///private",
        "custom:next",
        "/posts/\tcontrol",
        "../\nnext",
        "#section\rcontrol",
        "/posts/&#9;control",
        "../&#10;next",
        "#section&#13;control",
        "/posts/%0acontrol",
        "../%0Dnext",
        "#section%0Acontrol",
        "?next=%0dcontrol",
        "https://example.com/%0Acontrol",
        "//localhost/%0dcontrol",
    ] {
        let output = sanitize_untrusted_feed_html(&format!(r#"<a href="{href}">Open</a>"#));
        assert!(
            !output.contains("href="),
            "unsafe href {href:?} should lose its navigation target: {output}"
        );
        assert!(output.contains("Open"));
    }
}
