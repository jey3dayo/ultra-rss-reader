use serde::{Deserialize, Serialize};

use crate::domain::types::{AccountId, FeedId, FolderId};

pub(crate) fn feed_url_identity(raw_url: &str) -> Option<String> {
    let url = reqwest::Url::parse(raw_url).ok()?;
    let scheme = url.scheme();
    if !matches!(scheme, "http" | "https") {
        return None;
    }

    let (_, after_scheme) = raw_url.split_once(':')?;
    let after_scheme = after_scheme.trim_start_matches(['/', '\\', '\t', '\n', '\r']);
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
    let path_and_query = suffix.split('#').next()?;
    Some(format!("{scheme}://{userinfo}{host}{port}{path_and_query}"))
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
