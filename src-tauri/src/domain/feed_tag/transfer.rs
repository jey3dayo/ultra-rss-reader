pub(crate) mod plan;

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::validate_name;
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed::feed_url_identity;
use crate::domain::provider::GREADER_FEED_ID_PREFIX;
use crate::domain::url_policy::validate_user_provided_server_url;

const MAX_FILE_BYTES: usize = 8 * 1024 * 1024;
const VERSION: u32 = 1;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct TagDefinition {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct TagAssignment {
    pub tag_id: String,
    pub feed_id: String,
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub(crate) struct Additions {
    pub tags: Vec<TagDefinition>,
    pub links: Vec<TagAssignment>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(deny_unknown_fields)]
pub(crate) struct FeedReference {
    pub remote_digest: Option<String>,
    pub url_digest: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(deny_unknown_fields)]
pub(crate) struct Assignment {
    pub tag_id: String,
    pub feed: FeedReference,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct TagFile {
    version: u32,
    pub group: Option<String>,
    pub tags: Vec<TagDefinition>,
    pub assignments: Vec<Assignment>,
}

fn invalid_file() -> DomainError {
    DomainError::Validation("Invalid or unsupported subscription tag file".into())
}

pub(crate) fn is_digest(digest: &str) -> bool {
    digest.len() == 64
        && digest
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

pub(crate) fn validate_definition(tag: &TagDefinition) -> DomainResult<()> {
    let id = uuid::Uuid::parse_str(&tag.id).map_err(|_| invalid_file())?;
    if id.is_nil() || id.to_string() != tag.id || validate_name(&tag.name)? != tag.name {
        return Err(invalid_file());
    }
    Ok(())
}

impl TagFile {
    pub fn new(
        group: Option<String>,
        tags: Vec<TagDefinition>,
        assignments: BTreeSet<Assignment>,
    ) -> Self {
        Self {
            version: VERSION,
            group,
            tags,
            assignments: assignments.into_iter().collect(),
        }
    }

    pub fn parse(text: &str) -> DomainResult<Self> {
        if text.len() > MAX_FILE_BYTES {
            return Err(invalid_file());
        }
        let file: Self = serde_json::from_str(text).map_err(|_| invalid_file())?;
        file.validate()?;
        Ok(file)
    }

    pub fn encode(&self) -> DomainResult<String> {
        self.validate()?;
        let json = serde_json::to_string_pretty(self).map_err(|_| invalid_file())?;
        if json.len() > MAX_FILE_BYTES {
            return Err(invalid_file());
        }
        Ok(json)
    }

    fn validate(&self) -> DomainResult<()> {
        if self.version != VERSION || self.group.as_deref().is_some_and(|s| !is_digest(s)) {
            return Err(invalid_file());
        }
        let mut ids = BTreeSet::new();
        let mut names = BTreeSet::new();
        for tag in &self.tags {
            validate_definition(tag)?;
            if !ids.insert(&tag.id) || !names.insert(tag.name.to_ascii_lowercase()) {
                return Err(invalid_file());
            }
        }
        let mut seen = BTreeSet::new();
        for link in &self.assignments {
            let remote = link.feed.remote_digest.as_deref();
            let url = link.feed.url_digest.as_deref();
            if !ids.contains(&link.tag_id)
                || !seen.insert(link)
                || (remote.is_none() && url.is_none())
                || (remote.is_some() && self.group.is_none())
                || remote.is_some_and(|s| !is_digest(s))
                || url.is_some_and(|s| !is_digest(s))
            {
                return Err(invalid_file());
            }
        }
        Ok(())
    }
}

pub(crate) fn group_digest(server_url: &str, username: &str) -> Option<String> {
    if username.trim().is_empty() || username.chars().any(char::is_control) {
        return None;
    }
    let mut url = reqwest::Url::parse(server_url.trim()).ok()?;
    validate_user_provided_server_url(&url).ok()?;
    url.set_query(None);
    url.set_fragment(None);
    let base = url.as_str().trim_end_matches('/');
    let server = base.strip_suffix("/api/greader.php").unwrap_or(base);
    Some(digest("freshrss", &format!("{server}\0{username}")))
}

pub(crate) fn feed_digest(raw_url: &str) -> Option<String> {
    let identity = feed_url_identity(raw_url)?;
    let url = reqwest::Url::parse(&identity).ok()?;
    validate_user_provided_server_url(&url).ok()?;
    if url.query_pairs().any(|(key, _)| {
        let key = key.to_ascii_lowercase();
        matches!(key.as_str(), "key" | "pwd" | "pass" | "sig" | "session")
            || [
                "auth",
                "token",
                "password",
                "secret",
                "signature",
                "passkey",
            ]
            .iter()
            .any(|&part| key.contains(part))
            || key.ends_with("api_key")
            || key.ends_with("apikey")
    }) {
        return None;
    }
    Some(digest("url", &identity))
}

pub(crate) fn remote_digest(remote_id: &str) -> Option<String> {
    let raw = remote_id.strip_prefix(GREADER_FEED_ID_PREFIX)?;
    if raw.trim().is_empty() || raw.chars().any(char::is_control) {
        return None;
    }
    if raw.contains("://") {
        feed_digest(raw)?;
    }
    Some(digest("remote", remote_id))
}

fn digest(scope: &str, value: &str) -> String {
    hex::encode(Sha256::digest(format!("urr:feed-tags:v1:{scope}\0{value}")))
}
