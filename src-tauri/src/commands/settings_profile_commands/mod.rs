#[cfg(test)]
use std::collections::HashMap;

#[cfg(test)]
use rusqlite::params;
use rusqlite::TransactionBehavior;
use tauri::{AppHandle, State};

use crate::browser_webview::set_browser_webview_diagnostics_enabled;
use crate::commands::dto::AppError;
use crate::commands::AppState;
#[cfg(test)]
pub(crate) use crate::domain::account::{Account, ConnectionVerificationStatus};
use crate::domain::error::DomainError;
#[cfg(test)]
pub(crate) use crate::domain::mute_keyword::MuteKeywordScope;
#[cfg(test)]
pub(crate) use crate::domain::provider::ProviderKind;
#[cfg(test)]
pub(crate) use crate::domain::tag::Tag;
#[cfg(test)]
pub(crate) use crate::domain::types::{AccountId, TagId};
#[cfg(test)]
pub(crate) use crate::infra::db::sqlite_account::SqliteAccountRepository;
#[cfg(test)]
pub(crate) use crate::infra::db::sqlite_mute_keyword::SqliteMuteKeywordRepository;
#[cfg(test)]
pub(crate) use crate::infra::db::sqlite_preference::SqlitePreferenceRepository;
#[cfg(test)]
pub(crate) use crate::infra::db::sqlite_tag::SqliteTagRepository;
#[cfg(test)]
pub(crate) use crate::repository::account::AccountRepository;
#[cfg(test)]
pub(crate) use crate::repository::mute_keyword::MuteKeywordRepository;
#[cfg(test)]
pub(crate) use crate::repository::preference::PreferenceRepository;
#[cfg(test)]
pub(crate) use crate::repository::tag::TagRepository;
use crate::service::settings_profile::accounts::{import_profile_accounts, ProfileAccountImport};
use crate::service::settings_profile::export;
#[cfg(test)]
pub(crate) use crate::service::settings_profile::export::{
    export_settings_profile_from_db, export_settings_profile_to_file_from_db,
};
pub use crate::service::settings_profile::import_parts::SettingsProfileImportResult;
#[cfg(test)]
pub(crate) use crate::service::settings_profile::import_parts::SELECTED_ACCOUNT_ID_KEY;
use crate::service::settings_profile::import_parts::{
    import_profile_mute_keywords, import_profile_preferences, import_profile_tags,
    ImportedPreferenceSideEffects,
};
use crate::service::settings_profile::types::parse_settings_profile_json;
#[cfg(test)]
pub(crate) use crate::service::settings_profile::types::{
    SettingsProfile, SettingsProfileAccount, SettingsProfileMuteKeyword, SettingsProfileTag,
    SETTINGS_PROFILE_CONTENT_TYPE, SETTINGS_PROFILE_IMPORT_MAX_BYTES, SETTINGS_PROFILE_VERSION,
};

#[derive(Clone, Copy, PartialEq, Eq)]
enum SettingsProfileImportMode {
    Preview,
    Apply,
}

#[tauri::command]
pub fn export_settings_profile(state: State<'_, AppState>) -> Result<String, AppError> {
    let db = crate::commands::lock_db(&state.db)?;
    export::export_settings_profile_from_db(&db)
}

#[tauri::command]
pub fn export_settings_profile_to_file(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), AppError> {
    let path = export::validate_settings_profile_export_path(path)?;
    let db = crate::commands::lock_db(&state.db)?;
    export::export_settings_profile_to_file_from_db(&db, path)
}

#[tauri::command]
pub fn preview_settings_profile_import(
    state: State<'_, AppState>,
    profile_json: String,
) -> Result<SettingsProfileImportResult, AppError> {
    let db = crate::commands::lock_db(&state.db)?;
    process_settings_profile(&db, &profile_json, SettingsProfileImportMode::Preview)
        .map(|(result, _)| result)
}

#[tauri::command]
pub fn import_settings_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_json: String,
) -> Result<SettingsProfileImportResult, AppError> {
    let db = crate::commands::lock_db(&state.db)?;
    let (result, side_effects) = import_settings_profile_into_db(&db, &profile_json)?;
    apply_imported_preference_runtime_side_effects(&app, side_effects)?;
    Ok(result)
}

fn import_settings_profile_into_db(
    db: &crate::infra::db::connection::DbManager,
    profile_json: &str,
) -> Result<(SettingsProfileImportResult, ImportedPreferenceSideEffects), AppError> {
    process_settings_profile(db, profile_json, SettingsProfileImportMode::Apply)
}

fn process_settings_profile(
    db: &crate::infra::db::connection::DbManager,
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

fn apply_imported_preference_runtime_side_effects(
    app: &AppHandle,
    side_effects: ImportedPreferenceSideEffects,
) -> Result<(), AppError> {
    if let Some(prefs) = side_effects.menu_preferences {
        crate::menu::rebuild(app, &prefs).map_err(|error| AppError::UserVisible {
            message: format!(
                "Imported settings profile, but failed to update the application menu: {error}"
            ),
        })?;
    }
    if let Some(enabled) = side_effects.debug_browser_hud {
        set_browser_webview_diagnostics_enabled(enabled);
    }
    Ok(())
}

#[cfg(test)]
mod tests;
