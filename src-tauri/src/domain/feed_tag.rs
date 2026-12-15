use serde::Serialize;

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
