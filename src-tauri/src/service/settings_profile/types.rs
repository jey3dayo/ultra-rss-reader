use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::domain::mute_keyword::MuteKeywordScope;
use crate::domain::provider::ProviderKind;
use crate::service::app_error::AppError;

pub(crate) const SETTINGS_PROFILE_VERSION: u32 = 1;
pub(crate) const SETTINGS_PROFILE_CONTENT_TYPE: &str =
    "application/vnd.ultra-rss-reader.settings-profile+json";
// Must stay aligned with SETTINGS_PROFILE_IMPORT_MAX_BYTES in src/api/schemas/commands/settings-profile.ts.
pub(crate) const SETTINGS_PROFILE_IMPORT_MAX_BYTES: usize = 1024 * 1024;

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
pub(crate) struct SettingsProfile {
    pub(crate) version: u32,
    pub(crate) exported_at: String,
    pub(crate) content_type: String,
    pub(crate) preferences: HashMap<String, String>,
    pub(crate) accounts: Vec<SettingsProfileAccount>,
    pub(crate) tags: Vec<SettingsProfileTag>,
    pub(crate) mute_keywords: Vec<SettingsProfileMuteKeyword>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub(crate) struct SettingsProfileAccount {
    pub(crate) source_id: String,
    pub(crate) kind: ProviderKind,
    pub(crate) name: String,
    pub(crate) server_url: Option<String>,
    pub(crate) username: Option<String>,
    pub(crate) sync_interval_secs: i64,
    pub(crate) sync_on_startup: bool,
    pub(crate) sync_on_wake: bool,
    #[serde(default = "default_true")]
    pub(crate) sync_enabled: bool,
    pub(crate) keep_read_items_days: i64,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub(crate) struct SettingsProfileTag {
    pub(crate) name: String,
    pub(crate) color: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub(crate) struct SettingsProfileMuteKeyword {
    pub(crate) keyword: String,
    pub(crate) scope: MuteKeywordScope,
}

pub(crate) fn parse_settings_profile_json(profile_json: &str) -> Result<SettingsProfile, AppError> {
    if profile_json.len() > SETTINGS_PROFILE_IMPORT_MAX_BYTES {
        return Err(AppError::UserVisible {
            message: format!(
                "Settings profile import file must be {SETTINGS_PROFILE_IMPORT_MAX_BYTES} UTF-8 bytes or less"
            ),
        });
    }

    let profile: SettingsProfile =
        serde_json::from_str(profile_json).map_err(|error| AppError::UserVisible {
            message: format!("Failed to parse settings profile: {error}"),
        })?;
    if profile.version != SETTINGS_PROFILE_VERSION {
        return Err(AppError::UserVisible {
            message: format!("Unsupported settings profile version: {}", profile.version),
        });
    }
    if profile.content_type != SETTINGS_PROFILE_CONTENT_TYPE {
        return Err(AppError::UserVisible {
            message: "Unsupported settings profile content type".to_string(),
        });
    }

    Ok(profile)
}
