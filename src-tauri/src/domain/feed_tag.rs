pub(crate) mod daily;
pub(crate) mod inbox;
pub(crate) mod transfer;

use serde::Serialize;

use crate::domain::error::{DomainError, DomainResult};

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct FeedTag {
    pub id: String,
    pub account_id: String,
    pub name: String,
    pub feed_ids: Vec<String>,
}

#[derive(Clone, Copy)]
pub enum FeedTagChange {
    Add,
    Remove,
}

pub(crate) fn validate_name(name: &str) -> DomainResult<&str> {
    let name = name.trim();
    if name.is_empty() || name.encode_utf16().count() > 50 || name.chars().any(char::is_control) {
        return Err(DomainError::Validation("Invalid feed tag name".into()));
    }
    Ok(name)
}

pub(crate) fn is_uuid(value: &str) -> bool {
    uuid::Uuid::parse_str(value).is_ok_and(|id| !id.is_nil() && id.to_string() == value)
}
