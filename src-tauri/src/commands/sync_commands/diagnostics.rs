use crate::commands::dto::SyncResult;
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

#[cfg(test)]
mod tests;
