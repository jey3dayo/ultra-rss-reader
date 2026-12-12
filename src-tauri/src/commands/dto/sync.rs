use serde::Serialize;

pub use crate::service::sync::provider_outcome::{LocalFeedSyncErrorKind, LocalFeedSyncStatus};

use super::{AccountSyncError, AccountSyncWarning};

pub const COUNT_RESPONSE_MAX_VALUE: i64 = 9_007_199_254_740_991;

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct FeedArticleSummaryDto {
    pub feed_id: String,
    pub latest_article_at: Option<String>,
    pub last_seen_article_at: Option<String>,
    pub last_seen_article_probe_completed: bool,
    pub starred_count: i32,
    pub recent_article_count: i32,
}

#[derive(Debug, Serialize)]
pub struct FeedStarredCountDto {
    pub feed_id: String,
    pub starred_count: i32,
}

#[derive(Debug, Serialize, Clone)]
pub struct SyncResult {
    /// Whether any sync actually ran (false = skipped because already in progress)
    pub synced: bool,
    pub total: usize,
    pub succeeded: usize,
    pub failed: Vec<AccountSyncError>,
    pub warnings: Vec<AccountSyncWarning>,
}

#[derive(Debug, Serialize, Clone)]
pub struct AccountSyncStatus {
    pub last_success_at: Option<String>,
    pub last_error: Option<String>,
    pub error_count: i32,
    pub next_retry_at: Option<String>,
    pub waiting_for_credential_access: bool,
}

/// Per-feed last successful refresh as reported by the remote server
/// (FreshRSS via the Fever API). Unlike [`LocalFeedSyncStatus`] there is no
/// error detail: FreshRSS does not retain the failure kind or status code.
#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct RemoteFeedSyncStatus {
    pub feed_id: String,
    pub last_success_at: Option<String>,
}
