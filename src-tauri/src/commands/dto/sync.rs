use serde::{Deserialize, Serialize};

use super::AccountSyncWarning;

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

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum WakeSyncAccountResult {
    Succeeded {
        account_id: String,
    },
    Failed {
        account_id: String,
        message: String,
    },
    Backoff {
        account_id: String,
        retry_at: String,
    },
    WaitingForCredentialAccess {
        account_id: String,
    },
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

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct LocalFeedSyncStatus {
    pub feed_id: String,
    pub last_attempt_at: Option<String>,
    pub last_success_at: Option<String>,
    pub error_kind: Option<LocalFeedSyncErrorKind>,
    pub error_count: i32,
    pub diagnostic_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LocalFeedSyncErrorKind {
    PrivateAddressBlocked,
    Validation,
    Network,
    Parse,
    Persistence,
    Other,
}

impl LocalFeedSyncErrorKind {
    pub const fn diagnostic_label(self) -> &'static str {
        match self {
            Self::PrivateAddressBlocked => "private_address_blocked",
            Self::Validation => "validation",
            Self::Network => "network",
            Self::Parse => "parse",
            Self::Persistence => "persistence",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AccountSyncFailureReason {
    CredentialsRejected,
}

#[derive(Debug, Serialize, Clone)]
pub struct AccountSyncError {
    pub account_id: String,
    pub account_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action_owner: Option<super::error::SyncIssueOwner>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<AccountSyncFailureReason>,
    pub message: String,
}

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum SyncProgressStage {
    Started,
    AccountStarted,
    AccountFinished,
    Finished,
}

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum SyncProgressKind {
    ManualAll,
    ManualAccount,
    Automatic,
}

#[derive(Debug, Serialize, Clone)]
pub struct SyncProgressEvent {
    pub stage: SyncProgressStage,
    pub session_id: u64,
    pub kind: SyncProgressKind,
    pub total: usize,
    pub completed: usize,
    pub account_id: Option<String>,
    pub account_name: Option<String>,
    pub success: Option<bool>,
}
