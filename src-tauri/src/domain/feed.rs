use std::borrow::Cow;

use serde::{Deserialize, Serialize};

use crate::domain::types::{AccountId, FeedId, FolderId};

pub(crate) fn preprocess_feed_url(raw_url: &str) -> Cow<'_, str> {
    let trimmed = raw_url.trim_matches(|ch| ch <= ' ');
    if trimmed.contains(['\t', '\n', '\r']) {
        Cow::Owned(trimmed.replace(['\t', '\n', '\r'], ""))
    } else {
        Cow::Borrowed(trimmed)
    }
}

pub(crate) fn feed_url_identity(raw_url: &str) -> Option<String> {
    let raw_url = preprocess_feed_url(raw_url);
    let url = reqwest::Url::parse(&raw_url).ok()?;
    let (prefix, suffix) = feed_url_prefix_and_suffix(&raw_url, &url)?;
    let path_and_query = suffix.split_once('#').map_or(suffix, |(head, _)| head);
    Some(prefix + path_and_query)
}

pub(crate) fn feed_url_prefix_and_suffix<'a>(
    raw_url: &'a str,
    url: &reqwest::Url,
) -> Option<(String, &'a str)> {
    let scheme = url.scheme();
    if !matches!(scheme, "http" | "https") {
        return None;
    }

    let (_, after_scheme) = raw_url.split_once(':')?;
    let after_scheme = after_scheme.trim_start_matches(['/', '\\']);
    let authority_end = after_scheme
        .find(['/', '\\', '?', '#'])
        .unwrap_or(after_scheme.len());
    let (authority, suffix) = after_scheme.split_at(authority_end);
    let userinfo = authority.rfind('@').map_or("", |end| &authority[..=end]);
    let host = url.host_str()?;
    let port = url
        .port()
        .and_then(|_| authority.rfind(':'))
        .map_or("", |start| &authority[start..]);
    Some((format!("{scheme}://{userinfo}{host}{port}"), suffix))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Feed {
    pub id: FeedId,
    pub account_id: AccountId,
    pub folder_id: Option<FolderId>,
    pub remote_id: Option<String>,
    pub title: String,
    pub url: String,
    pub site_url: String,
    pub icon: Option<Vec<u8>>,
    pub icon_url: Option<String>,
    pub unread_count: i32,
    pub reader_mode: String,
    pub web_preview_mode: String,
    /// Assigned by the database on insert and never overwritten, so callers pass `None`.
    /// Approximation: a feed recreated by import or re-subscription starts a new clock, and
    /// feeds that predate the column start at the migration time.
    pub created_at: Option<String>,
}
