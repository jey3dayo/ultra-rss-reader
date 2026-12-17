use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use super::daily::is_uuid;
use super::transfer::{is_digest, validate_definition, TagDefinition};

pub(crate) const VERSION: u8 = 1;
pub(crate) const MAX_REQUEST_BYTES: u64 = 256 * 1024;
const MAX_TAGS: usize = 128;
const MAX_ASSIGNMENTS: usize = 1024;

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Mode {
    Preview,
    Apply,
}

#[derive(Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(deny_unknown_fields)]
pub(crate) struct Assignment {
    pub tag_id: String,
    pub subscription_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request {
    version: u8,
    request_id: String,
    receiver_id: String,
    pub mode: Mode,
    pub tags: Vec<TagDefinition>,
    pub assignments: Vec<Assignment>,
}

impl Request {
    pub fn parse(bytes: &[u8], request_id: &str, receiver_id: &str) -> Option<Self> {
        if bytes.len() as u64 > MAX_REQUEST_BYTES {
            return None;
        }
        let request = serde_json::from_slice::<Self>(bytes).ok()?;
        if request.version != VERSION
            || request.request_id != request_id
            || request.receiver_id != receiver_id
            || request.tags.len() > MAX_TAGS
            || request.assignments.len() > MAX_ASSIGNMENTS
            || request.tags.is_empty() && request.assignments.is_empty()
        {
            return None;
        }
        let mut tags = BTreeSet::new();
        let mut names = BTreeSet::new();
        if request.tags.iter().any(|tag| {
            validate_definition(tag).is_err()
                || !tags.insert(&tag.id)
                || !names.insert(tag.name.to_ascii_lowercase())
        }) {
            return None;
        }
        let mut assignments = BTreeSet::new();
        if request.assignments.iter().any(|assignment| {
            !is_uuid(&assignment.tag_id)
                || !is_digest(&assignment.subscription_id)
                || !assignments.insert(assignment)
        }) {
            return None;
        }
        Some(request)
    }
}

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Decision {
    Invalid,
    Blocked,
    Unavailable,
    Preview,
    Applied,
}

#[derive(Serialize)]
pub(crate) struct Receipt {
    version: u8,
    pub request_id: String,
    pub receiver_id: String,
    pub status: Decision,
    pub tags_added: usize,
    pub assignments_added: usize,
    pub unknown_subscription_ids: BTreeSet<String>,
    pub unknown_tag_ids: BTreeSet<String>,
    pub conflicting_tag_ids: BTreeSet<String>,
}

impl Receipt {
    pub fn new(request_id: &str, receiver_id: &str, status: Decision) -> Self {
        Self {
            version: VERSION,
            request_id: request_id.to_owned(),
            receiver_id: receiver_id.to_owned(),
            status,
            tags_added: 0,
            assignments_added: 0,
            unknown_subscription_ids: BTreeSet::new(),
            unknown_tag_ids: BTreeSet::new(),
            conflicting_tag_ids: BTreeSet::new(),
        }
    }
}
