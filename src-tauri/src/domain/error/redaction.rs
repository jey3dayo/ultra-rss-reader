const SENSITIVE_HEADER_MARKERS: &[&str] = &[
    "authorization:",
    "proxy-authorization:",
    "cookie:",
    "set-cookie:",
];
const SENSITIVE_KV_PREFIXES: &[&str] = &["auth=", "token=", "access_token=", "refresh_token="];

pub(super) fn redact_sensitive_network_error_message(message: &str) -> String {
    redact_sensitive_header_lines(message)
        .split_whitespace()
        .map(redact_sensitive_network_token)
        .collect::<Vec<_>>()
        .join(" ")
}

fn redact_sensitive_header_lines(message: &str) -> String {
    message
        .lines()
        .map(|line| {
            let normalized = line.to_ascii_lowercase();
            let Some((marker, marker_start)) = SENSITIVE_HEADER_MARKERS
                .iter()
                .find_map(|marker| normalized.find(marker).map(|start| (*marker, start)))
            else {
                return line.to_string();
            };
            format!("{}{} <redacted>", &line[..marker_start], marker)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn redact_sensitive_network_token(token: &str) -> String {
    let url_redacted = redact_sensitive_url_token(token);
    if url_redacted != token {
        return url_redacted;
    }

    redact_sensitive_kv_token(token)
}

fn redact_sensitive_kv_token(token: &str) -> String {
    let lower = token.to_ascii_lowercase();
    if let Some(prefix) = SENSITIVE_KV_PREFIXES
        .iter()
        .find(|prefix| lower.starts_with(**prefix))
    {
        return format!("{prefix}<redacted>");
    }

    token.to_string()
}

fn redact_sensitive_url_token(token: &str) -> String {
    let trimmed_start = token.trim_start_matches(['"', '\'', '(', '[']);
    let prefix_len = token.len() - trimmed_start.len();
    let trimmed = trimmed_start.trim_end_matches(|c| {
        matches!(
            c,
            '"' | '\''
                | ')'
                | ']'
                | ','
                | '.'
                | ';'
                | ':'
                | '。'
                | '、'
                | '，'
                | '．'
                | '！'
                | '？'
        )
    });
    let suffix_len = trimmed_start.len() - trimmed.len();

    let Ok(mut url) = reqwest::Url::parse(trimmed) else {
        return token.to_string();
    };

    if url.scheme() != "http" && url.scheme() != "https" {
        return token.to_string();
    }

    let has_userinfo = !url.username().is_empty() || url.password().is_some();
    if !has_userinfo && url.query().is_none() && url.fragment().is_none() {
        return token.to_string();
    }

    if has_userinfo {
        let _ = url.set_username("");
        let _ = url.set_password(None);
    }
    url.set_query(url.query().map(|_| "redacted"));
    if url.fragment().is_some() {
        url.set_fragment(Some("redacted"));
    }

    format!(
        "{}{}{}",
        &token[..prefix_len],
        url,
        &token[token.len() - suffix_len..]
    )
}
