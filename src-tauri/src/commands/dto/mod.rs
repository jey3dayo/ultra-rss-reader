mod error;
mod feed;
mod notification_history;
mod platform;
mod read_diagnostics;
mod sync;

pub use crate::service::app_error::{
    AppError, AppErrorKind, CredentialRollbackTarget, APP_ERROR_MESSAGE_MAX_CHARS,
};
pub use crate::service::sync::account_failure::{
    sync_issue_owner_for_app_error, AccountSyncError, AccountSyncFailureReason, SyncIssueOwner,
};
pub use crate::service::sync::progress::{SyncProgressEvent, SyncProgressKind, SyncProgressStage};
pub use crate::service::sync::warnings::{
    AccountSyncWarning, AccountSyncWarningDetail, AccountSyncWarningKind,
};
pub use crate::service::sync_scheduler::WakeSyncAccountResult;
pub use error::{user_facing_error_support_policy, UserFacingErrorSupportPolicy};
pub use feed::{
    AccountDto, AccountProviderCapabilitiesDto, ArticleDto, DiscoveredFeedDto, FeedDto,
    FeedIntegrityCleanupDto, FeedIntegrityIssueDto, FeedIntegrityReportDto,
    FeedSiteDomainApprovalDto, FolderDto, MuteKeywordDto, TagDto,
};
pub use notification_history::{
    NotificationHistoryEntryDto, NotificationHistorySeverity,
    NOTIFICATION_HISTORY_CONTEXT_MAX_CHARS, NOTIFICATION_HISTORY_FILE_NAME,
    NOTIFICATION_HISTORY_LIST_MAX_ENTRIES, NOTIFICATION_HISTORY_MAX_BYTES,
    NOTIFICATION_HISTORY_MESSAGE_MAX_CHARS,
};
pub use platform::{
    DevRuntimeOptionsDto, PlatformCapabilitiesDto, PlatformInfoDto, PlatformKindDto,
};
pub use read_diagnostics::{
    is_valid_read_diagnostic_request_id, ReadDiagnosticCancelReasonArg, ReadDiagnosticContextArg,
    ReadDiagnosticErrorClassArg, ReadDiagnosticEventArg, ReadDiagnosticOutcomeArg,
    ReadDiagnosticSkipReasonArg, READ_DIAGNOSTICS_BATCH_MAX_BYTES,
    READ_DIAGNOSTICS_BATCH_MAX_EVENTS, READ_DIAGNOSTICS_SESSION_MAX_BYTES,
    READ_DIAGNOSTIC_REQUEST_ID_MAX_CHARS,
};
pub use sync::{
    AccountSyncStatus, FeedArticleSummaryDto, FeedStarredCountDto, LocalFeedSyncErrorKind,
    LocalFeedSyncStatus, RemoteFeedSyncStatus, SyncResult, COUNT_RESPONSE_MAX_VALUE,
};

#[derive(Debug, serde::Serialize)]
pub struct ReleaseNotesDto {
    pub body: Option<String>,
}

#[derive(Debug, serde::Serialize)]
pub struct ReleaseHistoryEntryDto {
    pub version: String,
    pub body: Option<String>,
}

#[derive(Debug, serde::Serialize)]
pub struct ReleaseHistoryDto {
    pub releases: Vec<ReleaseHistoryEntryDto>,
    pub has_more: bool,
}
