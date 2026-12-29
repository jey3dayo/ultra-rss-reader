#[cfg(test)]
use std::collections::HashMap;

#[cfg(test)]
use rusqlite::params;
use tauri::{AppHandle, State};

use crate::browser_webview::set_browser_webview_diagnostics_enabled;
use crate::commands::dto::AppError;
use crate::commands::AppState;
#[cfg(test)]
pub(crate) use crate::domain::account::{Account, ConnectionVerificationStatus};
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
use crate::service::migration_bundle::{failed, MigrationBundle, MigrationBundleSummary};
use crate::service::settings_profile::export;
#[cfg(test)]
pub(crate) use crate::service::settings_profile::export::{
    export_settings_profile_from_db, export_settings_profile_to_file_from_db,
};
use crate::service::settings_profile::import;
#[cfg(test)]
pub(crate) use crate::service::settings_profile::import::{
    import_settings_profile_into_db, process_settings_profile, SettingsProfileImportMode,
};
use crate::service::settings_profile::import_parts::ImportedPreferenceSideEffects;
pub use crate::service::settings_profile::import_parts::SettingsProfileImportResult;
#[cfg(test)]
pub(crate) use crate::service::settings_profile::import_parts::SELECTED_ACCOUNT_ID_KEY;
#[cfg(test)]
pub(crate) use crate::service::settings_profile::types::{
    SettingsProfile, SettingsProfileAccount, SettingsProfileMuteKeyword, SettingsProfileTag,
    SETTINGS_PROFILE_CONTENT_TYPE, SETTINGS_PROFILE_IMPORT_MAX_BYTES, SETTINGS_PROFILE_VERSION,
};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub async fn export_migration_bundle(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<Option<MigrationBundleSummary>, AppError> {
    let database = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(folder) = app.dialog().file().blocking_pick_folder() else {
            return Ok(None);
        };
        let parent = folder.into_path().map_err(|_| failed())?;
        let bundle = {
            let db = crate::commands::try_lock_db(&database)?;
            MigrationBundle::collect(&db, account_id)?
        };
        bundle.save(&parent).map(Some)
    })
    .await
    .map_err(|_| failed())?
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
    import::process_settings_profile(
        &db,
        &profile_json,
        import::SettingsProfileImportMode::Preview,
    )
    .map(|(result, _)| result)
}

#[tauri::command]
pub fn import_settings_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_json: String,
) -> Result<SettingsProfileImportResult, AppError> {
    let db = crate::commands::lock_db(&state.db)?;
    let (result, side_effects) = import::import_settings_profile_into_db(&db, &profile_json)?;
    apply_imported_preference_runtime_side_effects(&app, side_effects)?;
    Ok(result)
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
