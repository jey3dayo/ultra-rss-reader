use crate::commands::dto::SyncResult;
use crate::service::sync::finish_plan::FinishInput;

pub(super) fn finish_input_from_result(result: &SyncResult) -> FinishInput {
    FinishInput {
        synced: result.synced,
        succeeded: result.succeeded,
        has_failures: !result.failed.is_empty(),
        has_warnings: !result.warnings.is_empty(),
        all_succeeded: result.failed.is_empty(),
        has_startup_targets: false,
    }
}
