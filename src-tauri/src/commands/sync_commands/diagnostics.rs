use std::time::Duration;

use crate::commands::dto::{AppError, LocalFeedSyncErrorKind, SyncResult};
use crate::domain::provider::ProviderKind;
use crate::service::sync::failure_log;

pub(crate) use failure_log::*;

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

pub(crate) fn log_local_feed_fetch_failure(
    host_class: &str,
    error: &AppError,
    reason: LocalFeedSyncErrorKind,
    diagnostic_id: &str,
    response_header_timeout: Option<Duration>,
) {
    failure_log::log_local_feed_fetch_failure(
        host_class,
        error,
        reason.diagnostic_label(),
        diagnostic_id,
        response_header_timeout,
    );
}

#[cfg(test)]
mod tests;
