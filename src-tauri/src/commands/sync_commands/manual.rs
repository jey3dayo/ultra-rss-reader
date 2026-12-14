// User-initiated sync commands live here; scheduler-originated entrypoints
// remain in scheduler.rs.
use std::sync::atomic::Ordering;

use tauri::State;

use crate::commands::dto::{AccountSyncStatus, AppError, SyncResult};
use crate::commands::lock_db;
use crate::commands::AppState;
use crate::domain::types::{AccountId, FeedId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::repository::account::AccountRepository;
use crate::repository::sync_state::{SyncStateRepository, SyncStateScopeKey};

use crate::service::sync::all_accounts::run_manual_full_sync;
use crate::service::sync::manual::{run_manual_account_sync, SyncCredentialAccess};
use crate::service::sync::single_feed::run_manual_feed_sync;

use super::scheduler::map_account_sync_status;

#[tauri::command]
pub async fn trigger_sync(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncResult, AppError> {
    run_manual_full_sync(&app_handle, &state.db, &state.syncing, &state.scheduler).await
}

#[tauri::command]
pub fn get_sync_state(state: State<'_, AppState>) -> Result<bool, AppError> {
    Ok(state.syncing.load(Ordering::SeqCst))
}

#[tauri::command]
pub fn get_account_sync_status(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountSyncStatus, AppError> {
    let account_id = AccountId(account_id);
    let mut status = {
        let db_guard = lock_db(&state.db)?;
        let repo = SqliteSyncStateRepository::new(db_guard.reader());
        let scope_key = SyncStateScopeKey::scheduler().as_string();
        map_account_sync_status(repo.get(&account_id, &scope_key)?)
    };
    let account = {
        let db_guard = lock_db(&state.db)?;
        let repo = SqliteAccountRepository::new(db_guard.reader());
        repo.find_by_id(&account_id)?
    };
    if let Some(account) = account {
        status.waiting_for_credential_access =
            crate::service::sync_scheduler::waiting_for_credential_access(&state.db, &account);
        if !account.sync_enabled {
            status.next_retry_at = None;
        }
    }
    Ok(status)
}

#[tauri::command]
pub async fn trigger_sync_account(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    account_id: String,
    credential_access: Option<SyncCredentialAccess>,
) -> Result<SyncResult, AppError> {
    run_manual_account_sync(
        &app_handle,
        &state.db,
        &state.syncing,
        &state.scheduler,
        AccountId(account_id),
        credential_access,
    )
    .await
}

#[tauri::command]
pub async fn trigger_sync_feed(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    feed_id: String,
) -> Result<SyncResult, AppError> {
    run_manual_feed_sync(&app_handle, &state.db, &state.syncing, FeedId(feed_id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credential_access_is_a_lowercase_wire_value() {
        let access: SyncCredentialAccess = serde_json::from_str(r#""interactive""#).unwrap();
        assert_eq!(access, SyncCredentialAccess::Interactive);
        assert!(serde_json::from_str::<SyncCredentialAccess>(r#""true""#).is_err());
    }
}
