use rusqlite::TransactionBehavior;

use crate::domain::error::DomainError;
use crate::infra::db::connection::DbManager;
use crate::service::app_error::AppError;

use super::accounts::{import_profile_accounts, ProfileAccountImport};
use super::import_parts::{
    import_profile_mute_keywords, import_profile_preferences, import_profile_tags,
    ImportedPreferenceSideEffects, SettingsProfileImportResult,
};
use super::types::parse_settings_profile_json;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum SettingsProfileImportMode {
    Preview,
    Apply,
}

pub(crate) fn import_settings_profile_into_db(
    db: &DbManager,
    profile_json: &str,
) -> Result<(SettingsProfileImportResult, ImportedPreferenceSideEffects), AppError> {
    process_settings_profile(db, profile_json, SettingsProfileImportMode::Apply)
}

pub(crate) fn process_settings_profile(
    db: &DbManager,
    profile_json: &str,
    mode: SettingsProfileImportMode,
) -> Result<(SettingsProfileImportResult, ImportedPreferenceSideEffects), AppError> {
    let profile = parse_settings_profile_json(profile_json)?;

    let tx = rusqlite::Transaction::new_unchecked(db.writer(), TransactionBehavior::Immediate)
        .map_err(DomainError::from)?;
    let mut result = SettingsProfileImportResult::default();

    let accounts = profile
        .accounts
        .into_iter()
        .map(|account| ProfileAccountImport {
            source_id: account.source_id,
            kind: account.kind,
            name: account.name,
            server_url: account.server_url,
            username: account.username,
            sync_interval_secs: account.sync_interval_secs,
            sync_on_startup: account.sync_on_startup,
            sync_on_wake: account.sync_on_wake,
            sync_enabled: account.sync_enabled,
            keep_read_items_days: account.keep_read_items_days,
        });
    let account_import =
        import_profile_accounts(&tx, accounts, mode == SettingsProfileImportMode::Apply)?;
    result.accounts_created = account_import.created;
    result.accounts_updated = account_import.updated;
    let side_effects = import_profile_preferences(
        &tx,
        &profile.preferences,
        &account_import.id_map,
        &mut result,
    )?;
    import_profile_tags(&tx, &profile.tags, &mut result)?;
    import_profile_mute_keywords(&tx, &profile.mute_keywords, &mut result)?;

    match mode {
        SettingsProfileImportMode::Preview => tx.rollback(),
        SettingsProfileImportMode::Apply => tx.commit(),
    }
    .map_err(DomainError::from)?;

    Ok((result, side_effects))
}
