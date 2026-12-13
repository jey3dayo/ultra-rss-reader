use std::sync::Mutex;

use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::repository::sync_state::{SyncState, SyncStateRepository, SyncStateScopeKey};
use crate::service::app_error::{lock_db, AppError};

pub(crate) fn clear_scheduler_sync_status(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
) -> Result<(), AppError> {
    reset_scheduler_backoff(db, account_id, true)
}

#[cfg(any(target_os = "macos", test))]
pub(crate) fn clear_scheduler_backoff(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
) -> Result<(), AppError> {
    reset_scheduler_backoff(db, account_id, false)
}

fn reset_scheduler_backoff(
    db: &Mutex<DbManager>,
    account_id: &AccountId,
    record_success: bool,
) -> Result<(), AppError> {
    let db_guard = lock_db(db)?;
    let repo = SqliteSyncStateRepository::new(db_guard.writer());
    let scope_key = SyncStateScopeKey::scheduler().as_string();
    let mut state = repo
        .get(account_id, &scope_key)?
        .unwrap_or_else(|| SyncState {
            account_id: account_id.clone(),
            scope_key,
            timestamp_usec: None,
            continuation: None,
            etag: None,
            last_modified: None,
            last_success_at: None,
            last_error: None,
            error_count: 0,
            next_retry_at: None,
        });
    state.error_count = 0;
    state.last_error = None;
    state.next_retry_at = None;
    if record_success {
        state.last_success_at = Some(chrono::Utc::now().to_rfc3339());
    }
    repo.save(&state)?;
    Ok(())
}
