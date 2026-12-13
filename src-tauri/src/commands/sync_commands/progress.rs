use crate::commands::dto::SyncResult;

use super::SYNC_WARNING_EVENT;
pub(crate) use crate::service::sync::progress::SyncGuard;
pub(crate) use crate::service::sync::progress::{
    emit_sync_event_log_only, SyncProgressReporter, SYNC_COMPLETED_EVENT, SYNC_SUCCEEDED_EVENT,
};
#[cfg(test)]
pub(crate) use crate::service::sync::progress::{
    next_sync_progress_completed, next_sync_progress_session_id, sync_event_emit_warning,
    LazySessionId,
};

pub(crate) fn emit_sync_warnings(app_handle: &tauri::AppHandle, result: &SyncResult) {
    emit_sync_event_log_only(app_handle, SYNC_WARNING_EVENT, result.warnings.clone());
}
