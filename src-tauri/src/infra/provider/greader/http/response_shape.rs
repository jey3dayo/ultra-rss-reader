use super::super::stream_types::QuickAddResponse;

pub(super) fn has_html_content_type(response: &reqwest::Response) -> bool {
    response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            let content_type = value.split(';').next().unwrap_or_default().trim();
            content_type.eq_ignore_ascii_case("text/html")
                || content_type.eq_ignore_ascii_case("application/xhtml+xml")
        })
}

pub(super) fn has_item_ids_response_shape(body: &[u8]) -> bool {
    let Ok(serde_json::Value::Object(root)) = serde_json::from_slice(body) else {
        return false;
    };
    root.get("itemRefs")
        .is_some_and(serde_json::Value::is_array)
        && root
            .keys()
            .all(|key| matches!(key.as_str(), "itemRefs" | "continuation"))
}

pub(super) fn html_mime_mutation_success(path: &str, text: &str) -> bool {
    let quickadd = path.ends_with("/reader/api/0/subscription/quickadd");
    if text.trim() == "OK" {
        return quickadd
            || path.ends_with("/reader/api/0/edit-tag")
            || path.ends_with("/reader/api/0/subscription/edit")
            || path.ends_with("/reader/api/0/rename-tag")
            || path.ends_with("/reader/api/0/disable-tag");
    }
    if !quickadd {
        return false;
    }
    let Ok(serde_json::Value::Object(root)) = serde_json::from_str(text) else {
        return false;
    };
    if root.contains_key("error") || root.contains_key("errors") {
        return false;
    }
    let Ok(response) = serde_json::from_value::<QuickAddResponse>(serde_json::Value::Object(root))
    else {
        return false;
    };
    response.stream_id.is_some_and(|id| {
        id.strip_prefix("feed/")
            .is_some_and(|suffix| !suffix.trim().is_empty())
    })
}
