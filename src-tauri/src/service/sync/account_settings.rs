use std::sync::Mutex;

use crate::domain::account::{Account, FolderOrderMode};
use crate::domain::provider::ProviderKind;
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::repository::account::{AccountRepository, AccountSyncSettingsUpdate};
use crate::service::app_error::{lock_db, AppError};
use crate::service::sync_scheduler::SchedulerState;

pub(crate) fn update_sync_settings(
    db: &Mutex<DbManager>,
    scheduler: &SchedulerState,
    id: &AccountId,
    update: AccountSyncSettingsUpdate,
) -> Result<(Account, FolderOrderMode), AppError> {
    validate_account_sync_settings(update.sync_interval_secs, update.keep_read_items_days)?;
    let db = lock_db(db)?;
    let repo = SqliteAccountRepository::new(db.writer());
    let existing = repo.find_by_id(id)?.ok_or_else(|| AppError::UserVisible {
        message: "Account not found".into(),
    })?;
    validate_sync_enabled_for_kind(existing.kind, update.sync_enabled)?;
    repo.update_sync_settings(id, update)?;
    let account = repo.find_by_id(id)?.ok_or_else(|| AppError::UserVisible {
        message: "Account not found".into(),
    })?;
    if !existing.sync_enabled && account.sync_enabled {
        scheduler.enable_automatic_sync();
    }
    let folder_order_mode = repo.get_folder_order_mode(&account.id)?;
    Ok((account, folder_order_mode))
}

pub(crate) fn validate_sync_enabled_for_kind(
    kind: ProviderKind,
    sync_enabled: bool,
) -> Result<(), AppError> {
    if !sync_enabled && matches!(kind, ProviderKind::Local) {
        return Err(AppError::UserVisible {
            message: "Sync cannot be disabled for a local account".into(),
        });
    }
    Ok(())
}

pub(crate) fn validate_account_sync_settings(
    sync_interval_secs: i64,
    keep_read_items_days: i64,
) -> Result<(), AppError> {
    if !(60..=86_400).contains(&sync_interval_secs) {
        return Err(AppError::UserVisible {
            message: "Sync interval must be between 60 and 86400 seconds".into(),
        });
    }
    if !(0..=3650).contains(&keep_read_items_days) {
        return Err(AppError::UserVisible {
            message: "Keep read items days must be between 0 and 3650".into(),
        });
    }
    Ok(())
}
