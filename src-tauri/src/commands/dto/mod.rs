mod error;
mod feed;
mod platform;
mod read_diagnostics;
mod sync;

pub use crate::service::app_error::{AppError, AppErrorKind, APP_ERROR_MESSAGE_MAX_CHARS};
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
    FeedIntegrityCleanupDto, FeedIntegrityIssueDto, FeedIntegrityReportDto, FolderDto,
    MuteKeywordDto, TagDto,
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
