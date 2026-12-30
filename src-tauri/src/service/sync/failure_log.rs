use std::time::Duration;

use reqwest::Url;

use crate::domain::provider::{ProviderKind, GREADER_FEED_ID_PREFIX};
use crate::domain::url_policy::is_private_host;
use crate::service::app_error::AppError;

use super::all_accounts::SyncResult;
use super::provider_outcome::LocalFeedSyncErrorKind;
use super::warnings::{AccountSyncWarning, AccountSyncWarningDetail, AccountSyncWarningKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SyncTrigger {
    ManualAll,
    ManualAccount,
    ManualFeed,
    Background,
    Startup,
    StartupRepair,
}

impl SyncTrigger {
    fn label(self) -> &'static str {
        match self {
            Self::ManualAll => "manual-all",
            Self::ManualAccount => "manual-account",
            Self::ManualFeed => "manual-feed",
            Self::Background => "background",
            Self::Startup => "startup",
            Self::StartupRepair => "startup-repair",
        }
    }
}

fn sync_request_diagnostic(
    trigger: SyncTrigger,
    provider: Option<&ProviderKind>,
    accepted: bool,
) -> String {
    let provider = provider.map_or(
        if matches!(trigger, SyncTrigger::ManualAll) {
            "all"
        } else {
            "unknown"
        },
        ProviderKind::diagnostic_label,
    );
    if accepted {
        format!(
            "event=sync-started trigger={} provider={}",
            trigger.label(),
            provider
        )
    } else {
        format!(
            "event=sync-rejected trigger={} provider={} reason=already_running",
            trigger.label(),
            provider
        )
    }
}

pub(crate) fn log_sync_request(
    trigger: SyncTrigger,
    provider: Option<&ProviderKind>,
    accepted: bool,
) {
    log::info!(target: "sync", "{}", sync_request_diagnostic(trigger, provider, accepted));
}

fn sync_failure_diagnostic(
    trigger: SyncTrigger,
    provider: &ProviderKind,
    error_kind: &str,
    retry_after_seconds: Option<u64>,
) -> String {
    let retry_after = retry_after_seconds.map_or_else(String::new, |seconds| {
        format!(" retry_after_seconds={seconds}")
    });
    format!(
        "event=sync-failed trigger={} provider={} error_kind={}{}",
        trigger.label(),
        provider.diagnostic_label(),
        error_kind,
        retry_after
    )
}

pub(crate) fn log_sync_failure(trigger: SyncTrigger, provider: &ProviderKind, error: &AppError) {
    let retry_after_seconds = match error {
        AppError::RetryableWithMetadata {
            retry_after_seconds,
            ..
        } => *retry_after_seconds,
        AppError::Retryable { .. }
        | AppError::UserVisible { .. }
        | AppError::UserVisibleWithKind { .. }
        | AppError::UserVisibleDatabaseMigration { .. }
        | AppError::UserVisibleCredentialRollback { .. }
        | AppError::CredentialStore { .. } => None,
    };
    log::warn!(
        target: "sync",
        "{}",
        sync_failure_diagnostic(
            trigger,
            provider,
            error.diagnostic_kind(),
            retry_after_seconds
        )
    );
}

pub(crate) fn log_background_sync_outcome(
    provider: &ProviderKind,
    result: Result<(), &AppError>,
    warnings: &[AccountSyncWarning],
) {
    for warning in warnings {
        log_sync_warning(
            SyncTrigger::Background,
            provider,
            warning.kind,
            &warning.detail,
        );
    }
    let (succeeded, failed) = if result.is_ok() { (1, 0) } else { (0, 1) };
    log_sync_counts(
        SyncTrigger::Background,
        Some(provider),
        1,
        succeeded,
        failed,
        warnings.len(),
    );
}

pub(crate) fn log_sync_completion(
    trigger: SyncTrigger,
    provider: Option<&ProviderKind>,
    result: &SyncResult,
) {
    log_sync_counts(
        trigger,
        provider,
        result.total,
        result.succeeded,
        result.failed.len(),
        result.warnings.len(),
    );
}

pub(crate) fn log_sync_counts(
    trigger: SyncTrigger,
    provider: Option<&ProviderKind>,
    total: usize,
    succeeded: usize,
    failed: usize,
    warnings: usize,
) {
    let level = if failed == 0 && warnings == 0 {
        log::Level::Info
    } else {
        log::Level::Warn
    };
    log::log!(
        target: "sync",
        level,
        "event=sync-completed trigger={} provider={} total={} succeeded={} failed={} warnings={}",
        trigger.label(),
        provider.map_or("all", ProviderKind::diagnostic_label),
        total,
        succeeded,
        failed,
        warnings
    );
}

pub(crate) fn log_sync_warning(
    trigger: SyncTrigger,
    provider: &ProviderKind,
    kind: AccountSyncWarningKind,
    detail: &AccountSyncWarningDetail,
) {
    let warning_kind = match kind {
        AccountSyncWarningKind::Generic => "generic",
        AccountSyncWarningKind::RetryPending => "retry_pending",
        AccountSyncWarningKind::RetryScheduled => "retry_scheduled",
    };
    let warning_detail = match detail {
        AccountSyncWarningDetail::PendingMutationRetry { .. } => "pending_mutation_retry",
        AccountSyncWarningDetail::DroppedPendingMutation { .. } => "dropped_pending_mutation",
        AccountSyncWarningDetail::DeletedGreaderFolders { .. } => "deleted_greader_folders",
        AccountSyncWarningDetail::FeedSkippedEntries { .. } => "feed_skipped_entries",
        AccountSyncWarningDetail::FeedArticlesVanished { .. } => "feed_articles_vanished",
        AccountSyncWarningDetail::AccountSkippedEntries { .. } => "account_skipped_entries",
        AccountSyncWarningDetail::LocalFeedSyncFailed { .. } => "local_feed_sync_failed",
        AccountSyncWarningDetail::LocalAccountSyncOperationFailed { .. } => {
            "local_account_sync_operation_failed"
        }
        AccountSyncWarningDetail::LocalImportResult { .. } => "local_import_result",
        AccountSyncWarningDetail::StartupRepairMarkerFailed { .. } => {
            "startup_repair_marker_failed"
        }
        AccountSyncWarningDetail::SchedulerLoadFailed { .. } => "scheduler_load_failed",
        AccountSyncWarningDetail::BackoffPersistFailed { .. } => "backoff_persist_failed",
        AccountSyncWarningDetail::CredentialAccessRequired { .. } => "credential_access_required",
        AccountSyncWarningDetail::BackgroundSyncRetryScheduled { .. } => {
            "background_sync_retry_scheduled"
        }
    };
    log::warn!(
        target: "sync",
        "event=sync-warning trigger={} provider={} warning_kind={} warning_detail={}",
        trigger.label(),
        provider.diagnostic_label(),
        warning_kind,
        warning_detail
    );
}

pub(crate) fn log_sync_panic(trigger: SyncTrigger, provider: &ProviderKind) {
    log::warn!(
        target: "sync",
        "{}",
        sync_failure_diagnostic(trigger, provider, "panic", None)
    );
}

/// Keep provider feed diagnostics to the host class allowed by the privacy policy.
///
/// The input may be a persisted feed URL or a GReader remote feed identifier
/// (`feed/<url>`). Neither form is safe to include in a release log.
pub(crate) fn redacted_feed_host_class(value: &str) -> &'static str {
    let candidate = value.strip_prefix(GREADER_FEED_ID_PREFIX).unwrap_or(value);
    let Ok(url) = Url::parse(candidate) else {
        return "invalid";
    };

    if !matches!(url.scheme(), "http" | "https") {
        return "invalid";
    }

    match url.host_str() {
        Some(host) if is_private_host(host) => "private",
        Some(_) => "public",
        None => "invalid",
    }
}

pub(crate) fn log_local_feed_fetch_failure(
    host_class: &str,
    error: &AppError,
    reason: LocalFeedSyncErrorKind,
    diagnostic_id: &str,
    response_header_timeout: Option<Duration>,
) {
    let timeout_detail = response_header_timeout.map_or_else(String::new, |elapsed| {
        format!(
            " timeout=response_headers elapsed_ms={}",
            elapsed.as_millis()
        )
    });
    log::warn!(
        target: "sync",
        "event=feed-fetch-failed provider={} host_class={} error_kind={} reason={} diagnostic_id={}{}",
        ProviderKind::Local.diagnostic_label(),
        host_class,
        error.diagnostic_kind(),
        reason.diagnostic_label(),
        diagnostic_id,
        timeout_detail
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_request_diagnostics_use_fixed_fields_for_started_and_rejected_requests() {
        assert_eq!(
            sync_request_diagnostic(SyncTrigger::ManualAll, None, true),
            "event=sync-started trigger=manual-all provider=all"
        );
        assert_eq!(
            sync_request_diagnostic(SyncTrigger::ManualAccount, None, false),
            "event=sync-rejected trigger=manual-account provider=unknown reason=already_running"
        );
        assert_eq!(
            sync_request_diagnostic(SyncTrigger::ManualFeed, Some(&ProviderKind::FreshRss), true),
            "event=sync-started trigger=manual-feed provider=freshrss"
        );
    }
}
