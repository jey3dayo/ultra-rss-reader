use std::path::PathBuf;

use chrono::Utc;

use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_mute_keyword::SqliteMuteKeywordRepository;
use crate::infra::db::sqlite_preference::SqlitePreferenceRepository;
use crate::infra::db::sqlite_tag::SqliteTagRepository;
use crate::repository::account::AccountRepository;
use crate::repository::mute_keyword::MuteKeywordRepository;
use crate::repository::preference::PreferenceRepository;
use crate::repository::tag::TagRepository;
use crate::service::app_error::AppError;

use super::types::{
    SettingsProfile, SettingsProfileAccount, SettingsProfileMuteKeyword, SettingsProfileTag,
    SETTINGS_PROFILE_CONTENT_TYPE, SETTINGS_PROFILE_VERSION,
};

pub(crate) fn validate_settings_profile_export_path(path: String) -> Result<PathBuf, AppError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::UserVisible {
            message: "Settings profile export path cannot be empty".to_string(),
        });
    }
    Ok(PathBuf::from(trimmed))
}

pub(crate) fn export_settings_profile_to_file_from_db(
    db: &DbManager,
    path: PathBuf,
) -> Result<(), AppError> {
    let profile_json = export_settings_profile_from_db(db)?;
    std::fs::write(&path, profile_json).map_err(|error| AppError::UserVisible {
        message: format!("Failed to write settings profile: {error}"),
    })
}

pub(crate) fn export_settings_profile_from_db(db: &DbManager) -> Result<String, AppError> {
    let preferences = SqlitePreferenceRepository::new(db.reader()).get_all()?;
    let accounts = SqliteAccountRepository::new(db.reader())
        .find_all()?
        .into_iter()
        .filter(|account| !matches!(account.kind, ProviderKind::Quarantined))
        .map(account_to_profile_account)
        .collect();
    let tags = SqliteTagRepository::new(db.reader())
        .find_all()?
        .into_iter()
        .map(|tag| SettingsProfileTag {
            name: tag.name,
            color: tag.color,
        })
        .collect();
    let mute_keywords = SqliteMuteKeywordRepository::new(db.reader())
        .find_all()?
        .into_iter()
        .map(|rule| SettingsProfileMuteKeyword {
            keyword: rule.keyword,
            scope: rule.scope,
        })
        .collect();

    let profile = SettingsProfile {
        version: SETTINGS_PROFILE_VERSION,
        exported_at: Utc::now().to_rfc3339(),
        content_type: SETTINGS_PROFILE_CONTENT_TYPE.to_string(),
        preferences,
        accounts,
        tags,
        mute_keywords,
    };

    serde_json::to_string_pretty(&profile).map_err(|error| AppError::UserVisible {
        message: format!("Failed to export settings profile: {error}"),
    })
}

fn account_to_profile_account(account: Account) -> SettingsProfileAccount {
    SettingsProfileAccount {
        source_id: account.id.0,
        kind: account.kind,
        name: account.name,
        server_url: account.server_url,
        username: account.username,
        sync_interval_secs: account.sync_interval_secs,
        sync_on_startup: account.sync_on_startup,
        sync_on_wake: account.sync_on_wake,
        sync_enabled: account.sync_enabled,
        keep_read_items_days: account.keep_read_items_days,
    }
}
