use std::collections::HashSet;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use tauri::State;

use crate::commands::dto::{AppError, FeedDto};
use crate::commands::feed_commands::{normalize_folder_name, validate_feed_title};
use crate::commands::start_database_maintenance;
use crate::commands::try_lock_db;
use crate::commands::AppState;
use crate::domain::error::DomainError;
use crate::domain::feed::{feed_url_identity, preprocess_feed_url, Feed};
use crate::domain::folder::Folder;
use crate::domain::types::{AccountId, FeedId, FolderId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_folder::SqliteFolderRepository;
use crate::infra::feed_discovery::validate_discovery_request_url;
use crate::infra::opml;
use crate::infra::opml::OpmlFeed;
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::folder::FolderRepository;

const UNSUPPORTED_URL_VALIDATION_MESSAGE: &str = "Only http:// and https:// URLs are supported";
pub(crate) const OPML_IMPORT_CONTENT_TOO_LARGE_MESSAGE: &str = "OPML import file is too large";

#[tauri::command]
pub fn import_opml(
    state: State<'_, AppState>,
    opml_content: String,
    account_id: String,
) -> Result<Vec<FeedDto>, AppError> {
    import_opml_inner(&state.db, &state.syncing, &opml_content, account_id)
}

pub(crate) fn import_opml_inner(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    opml_content: &str,
    account_id: String,
) -> Result<Vec<FeedDto>, AppError> {
    let _maintenance_guard = start_database_maintenance(syncing)?;
    let parsed_feeds = parse_import_opml(opml_content)?;

    let db = try_lock_db(db)?;

    import_opml_in_db(&db, &parsed_feeds, account_id)
}

pub(crate) fn folder_cache_key(name: &str) -> String {
    name.trim().to_lowercase()
}

pub(crate) fn import_opml_in_db(
    db: &DbManager,
    parsed_feeds: &[OpmlFeed],
    account_id: String,
) -> Result<Vec<FeedDto>, AppError> {
    let account_id = AccountId(account_id);
    let account_repo = SqliteAccountRepository::new(db.reader());
    if account_repo.find_by_id(&account_id)?.is_none() {
        return Err(AppError::UserVisible {
            message: "Account not found".to_string(),
        });
    }

    let tx = db
        .writer()
        .unchecked_transaction()
        .map_err(DomainError::from)?;
    let feed_repo = SqliteFeedRepository::new(&tx);
    let folder_repo = SqliteFolderRepository::new(&tx);

    // Load existing folders to avoid duplicates
    let existing_folders = folder_repo
        .find_by_account(&account_id)
        .map_err(AppError::from)?;

    let mut created_feeds = Vec::new();
    let mut folder_cache: std::collections::HashMap<String, FolderId> =
        std::collections::HashMap::new();
    let existing_feeds = feed_repo
        .find_by_account(&account_id)
        .map_err(AppError::from)?;
    let mut imported_feed_url_keys: HashSet<String> = existing_feeds
        .iter()
        .filter_map(|feed| feed_url_identity(&feed.url))
        .collect();

    for f in &existing_folders {
        folder_cache.insert(folder_cache_key(&f.name), f.id.clone());
    }

    let mut sort_order = next_import_folder_sort_order(&existing_folders);

    for opml_feed in parsed_feeds {
        let Some(feed_url_key) = feed_url_identity(&opml_feed.xml_url) else {
            continue;
        };

        if !imported_feed_url_keys.insert(feed_url_key) {
            continue;
        }

        let folder_id = if let Some(ref folder_name) = opml_feed.folder {
            let cache_key = folder_cache_key(folder_name);
            if let Some(id) = folder_cache.get(&cache_key) {
                Some(id.clone())
            } else {
                let folder = Folder {
                    id: FolderId::new(),
                    account_id: account_id.clone(),
                    remote_id: None,
                    name: folder_name.clone(),
                    sort_order,
                };
                sort_order += 1;
                folder_repo.save(&folder).map_err(AppError::from)?;
                folder_cache.insert(cache_key, folder.id.clone());
                Some(folder.id)
            }
        } else {
            None
        };

        let feed = Feed {
            id: FeedId::new(),
            account_id: account_id.clone(),
            folder_id,
            remote_id: None,
            title: opml_feed.title.clone(),
            url: opml_feed.xml_url.clone(),
            site_url: opml_feed.html_url.clone().unwrap_or_default(),
            icon: None,
            icon_url: None,
            unread_count: 0,
            reader_mode: "inherit".to_string(),
            web_preview_mode: "inherit".to_string(),
            created_at: None,
        };

        feed_repo.save(&feed).map_err(AppError::from)?;
        let saved = feed_repo
            .find_by_id(&feed.id)
            .map_err(AppError::from)?
            .unwrap_or(feed);
        created_feeds.push(FeedDto::from(saved));
    }

    tx.commit().map_err(DomainError::from)?;
    if !created_feeds.is_empty() {
        refresh_import_query_statistics(db);
    }
    Ok(created_feeds)
}

pub(crate) fn refresh_import_query_statistics(db: &DbManager) {
    if let Err(error) = refresh_import_query_statistics_inner(db) {
        tracing::warn!(
            error = %error,
            "OPML import committed, but query statistics refresh failed"
        );
    }
}

#[cfg(not(test))]
fn refresh_import_query_statistics_inner(db: &DbManager) -> crate::domain::error::DomainResult<()> {
    db.refresh_query_statistics()
}

#[cfg(test)]
fn refresh_import_query_statistics_inner(db: &DbManager) -> crate::domain::error::DomainResult<()> {
    if FORCE_IMPORT_QUERY_STATISTICS_REFRESH_FAILURE.with(std::cell::Cell::get) {
        return Err(DomainError::Persistence(
            "forced OPML import query statistics refresh failure".to_string(),
        ));
    }

    db.refresh_query_statistics()
}

pub(crate) fn parse_import_opml(opml_content: &str) -> Result<Vec<OpmlFeed>, AppError> {
    if opml_content.len() > super::OPML_IMPORT_CONTENT_MAX_BYTES {
        return Err(AppError::UserVisible {
            message: OPML_IMPORT_CONTENT_TOO_LARGE_MESSAGE.to_string(),
        });
    }

    let feeds =
        opml::parse_opml(opml_content).map_err(|message| AppError::UserVisible { message })?;
    normalize_import_opml_feeds(feeds)
}

pub(crate) fn normalize_import_opml_feeds(feeds: Vec<OpmlFeed>) -> Result<Vec<OpmlFeed>, AppError> {
    feeds
        .into_iter()
        .map(|feed| {
            let title = validate_feed_title(&feed.title)?;
            let xml_url = validate_opml_feed_url(&feed.xml_url)?;
            let html_url = feed
                .html_url
                .as_deref()
                .map(validate_opml_feed_url)
                .transpose()?;
            let folder = feed
                .folder
                .as_deref()
                .map(normalize_folder_name)
                .transpose()?;
            Ok(OpmlFeed {
                title,
                xml_url,
                html_url,
                folder,
            })
        })
        .collect()
}

pub(crate) fn validate_opml_feed_url(url: &str) -> Result<String, AppError> {
    let url = preprocess_feed_url(url);
    let parsed = reqwest::Url::parse(&url).map_err(|_| AppError::UserVisible {
        message: UNSUPPORTED_URL_VALIDATION_MESSAGE.to_string(),
    })?;

    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(AppError::UserVisible {
            message: UNSUPPORTED_URL_VALIDATION_MESSAGE.to_string(),
        });
    }

    validate_discovery_request_url(&parsed).map_err(|error| match error {
        DomainError::Validation(message) => AppError::UserVisible { message },
        other => AppError::from(other),
    })?;

    Ok(url.into_owned())
}

#[cfg(test)]
thread_local! {
    pub(crate) static FORCE_IMPORT_QUERY_STATISTICS_REFRESH_FAILURE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

pub(crate) fn next_import_folder_sort_order(existing_folders: &[Folder]) -> i32 {
    existing_folders
        .iter()
        .map(|folder| folder.sort_order)
        .max()
        .map_or(0, |sort_order| sort_order.saturating_add(1))
}
