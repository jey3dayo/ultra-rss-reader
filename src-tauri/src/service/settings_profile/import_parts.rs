use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::domain::mute_keyword::MuteKeywordScope;
use crate::domain::preference::preference_row_quarantine_reason;
use crate::domain::tag::Tag;
use crate::domain::types::{AccountId, TagId};
use crate::infra::db::sqlite_mute_keyword::SqliteMuteKeywordRepository;
use crate::infra::db::sqlite_preference::SqlitePreferenceRepository;
use crate::infra::db::sqlite_tag::SqliteTagRepository;
use crate::repository::mute_keyword::MuteKeywordRepository;
use crate::repository::preference::PreferenceRepository;
use crate::repository::tag::TagRepository;
use crate::service::app_error::AppError;

use super::types::{SettingsProfileMuteKeyword, SettingsProfileTag};

pub(crate) const SELECTED_ACCOUNT_ID_KEY: &str = "selected_account_id";

#[derive(Debug, Serialize, Clone, PartialEq, Eq, Default)]
pub struct SettingsProfileImportResult {
    pub accounts_created: usize,
    pub accounts_updated: usize,
    pub preferences_imported: usize,
    pub preferences_skipped: usize,
    pub tags_created: usize,
    pub tags_updated: usize,
    pub mute_keywords_created: usize,
    pub mute_keywords_skipped: usize,
}

#[derive(Debug, Default)]
pub(crate) struct ImportedPreferenceSideEffects {
    pub(crate) menu_preferences: Option<HashMap<String, String>>,
    pub(crate) debug_browser_hud: Option<bool>,
}

pub(crate) fn import_profile_preferences(
    conn: &rusqlite::Connection,
    preferences: &HashMap<String, String>,
    account_id_map: &HashMap<String, AccountId>,
    result: &mut SettingsProfileImportResult,
) -> Result<ImportedPreferenceSideEffects, AppError> {
    let repo = SqlitePreferenceRepository::new(conn);
    let mut side_effects = ImportedPreferenceSideEffects::default();
    for (key, value) in preferences {
        if key == "sync_on_startup" {
            result.preferences_skipped += 1;
            continue;
        }
        let value = if key == SELECTED_ACCOUNT_ID_KEY {
            let Some(mapped_id) = account_id_map.get(value) else {
                result.preferences_skipped += 1;
                continue;
            };
            mapped_id.as_ref().to_string()
        } else {
            value.clone()
        };
        validate_preference_for_profile_import(key, &value)?;
        repo.set(key, &value)?;
        if key == "language" {
            side_effects.menu_preferences = Some(repo.get_all()?);
        } else if key == "debug_browser_hud" {
            side_effects.debug_browser_hud = Some(value == "true");
        }
        result.preferences_imported += 1;
    }
    Ok(side_effects)
}

fn validate_preference_for_profile_import(key: &str, value: &str) -> Result<(), AppError> {
    if let Some(reason) = preference_row_quarantine_reason(key, value) {
        return Err(AppError::UserVisible {
            message: reason.message(key),
        });
    }
    Ok(())
}

pub(crate) fn import_profile_tags(
    conn: &rusqlite::Connection,
    tags: &[SettingsProfileTag],
    result: &mut SettingsProfileImportResult,
) -> Result<(), AppError> {
    let repo = SqliteTagRepository::new(conn);
    for tag in tags {
        let name = normalize_tag_name(&tag.name)?;
        let color = normalize_tag_color(tag.color.as_deref())?;
        if let Some(existing) = repo.find_by_name(&name)? {
            let updated = Tag {
                id: existing.id,
                name,
                color,
            };
            repo.save(&updated)?;
            result.tags_updated += 1;
        } else {
            repo.save(&Tag {
                id: TagId::new(),
                name,
                color,
            })?;
            result.tags_created += 1;
        }
    }
    Ok(())
}

fn normalize_tag_name(name: &str) -> Result<String, AppError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::UserVisible {
            message: "Tag name cannot be empty".to_string(),
        });
    }
    if name.chars().count() > 50 {
        return Err(AppError::UserVisible {
            message: "Tag name must be 50 characters or less".to_string(),
        });
    }
    Ok(name.to_string())
}

fn normalize_tag_color(color: Option<&str>) -> Result<Option<String>, AppError> {
    let Some(color) = color else {
        return Ok(None);
    };
    let color = color.trim();
    if color.is_empty() {
        return Ok(None);
    }
    let bytes = color.as_bytes();
    if color.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::UserVisible {
            message: "Color must be a valid hex color (e.g. #ff0000)".to_string(),
        });
    }
    Ok(Some(color.to_ascii_lowercase()))
}

pub(crate) fn import_profile_mute_keywords(
    conn: &rusqlite::Connection,
    mute_keywords: &[SettingsProfileMuteKeyword],
    result: &mut SettingsProfileImportResult,
) -> Result<(), AppError> {
    let repo = SqliteMuteKeywordRepository::new(conn);
    let mut existing_keys = repo
        .find_all()?
        .into_iter()
        .map(|rule| mute_keyword_identity(&rule.keyword, &rule.scope))
        .collect::<HashSet<_>>();

    for rule in mute_keywords {
        let keyword = rule.keyword.trim();
        let identity = mute_keyword_identity(keyword, &rule.scope);
        if existing_keys.contains(&identity) {
            result.mute_keywords_skipped += 1;
            continue;
        }
        repo.create(keyword, rule.scope.clone())?;
        existing_keys.insert(identity);
        result.mute_keywords_created += 1;
    }
    Ok(())
}

fn mute_keyword_identity(keyword: &str, scope: &MuteKeywordScope) -> (String, &'static str) {
    (keyword.trim().to_ascii_lowercase(), scope.as_str())
}
