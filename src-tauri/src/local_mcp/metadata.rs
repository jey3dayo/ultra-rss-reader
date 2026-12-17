use icu_properties::{props::GeneralCategory, CodePointMapData};
use unicode_normalization::UnicodeNormalization;

pub(super) fn safe_text(text: String) -> String {
    let categories = CodePointMapData::<GeneralCategory>::new();
    let text = text
        .chars()
        .filter(|ch| {
            !matches!(
                categories.get(*ch),
                GeneralCategory::Control | GeneralCategory::Format
            )
        })
        .take(512)
        .collect::<String>();
    let normalized = text.nfkc().collect::<String>();
    let lower = normalized.to_ascii_lowercase();
    if normalized.contains("://")
        || (normalized.contains("//") && normalized.contains('@'))
        || ["http:", "https:", "mailto:"]
            .iter()
            .any(|scheme| lower.contains(*scheme))
    {
        String::new()
    } else {
        text
    }
}
