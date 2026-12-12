use serde::Serialize;

#[derive(Debug, Serialize, Clone)]
pub struct AccountSyncWarning {
    pub account_id: String,
    pub account_name: String,
    pub kind: AccountSyncWarningKind,
    pub message: String,
    pub retry_at: Option<String>,
    pub retry_in_seconds: Option<u64>,
    pub detail: AccountSyncWarningDetail,
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AccountSyncWarningKind {
    Generic,
    RetryPending,
    RetryScheduled,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AccountSyncWarningDetail {
    PendingMutationRetry {
        mutation: String,
    },
    DroppedPendingMutation {
        mutation: String,
    },
    DeletedGreaderFolders {
        count: usize,
    },
    FeedSkippedEntries {
        feed_title: String,
        count: usize,
    },
    FeedArticlesVanished {
        feed_title: String,
        count_before: usize,
    },
    AccountSkippedEntries {
        account_name: String,
        count: usize,
    },
    LocalFeedSyncFailed {
        feed_title: String,
        message: String,
    },
    LocalAccountSyncOperationFailed {
        operation: String,
        message: String,
    },
    LocalImportResult {
        conflicted: usize,
        rejected_files: usize,
        rejected_operations: usize,
    },
    StartupRepairMarkerFailed {
        message: String,
    },
    SchedulerLoadFailed {
        message: String,
    },
    BackoffPersistFailed {
        account_name: String,
        message: String,
    },
    CredentialAccessRequired {
        account_name: String,
    },
    BackgroundSyncRetryScheduled {
        account_name: String,
    },
}
