use std::collections::{HashMap, HashSet};

use crate::domain::error::DomainError;
use crate::domain::feed::{feed_url_identity, Feed};
use crate::domain::folder::Folder;
use crate::domain::types::{AccountId, FeedId, FolderId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_folder::SqliteFolderRepository;
use crate::infra::opml::OpmlFeed;
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::folder::FolderRepository;
use crate::service::app_error::AppError;

fn folder_cache_key(name: &str) -> String {
    name.trim().to_lowercase()
}

pub(crate) struct OpmlImport {
    pub feeds: Vec<Feed>,
    pub duplicate_count: usize,
}

pub(crate) fn import_opml_in_db(
    db: &DbManager,
    parsed_feeds: &[OpmlFeed],
    account_id: String,
) -> Result<OpmlImport, AppError> {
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

    let existing_folders = folder_repo
        .find_by_account(&account_id)
        .map_err(AppError::from)?;

    let mut created_feeds = Vec::new();
    let mut duplicate_count = 0;
    let mut folder_cache = HashMap::new();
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
            duplicate_count += 1;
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
        created_feeds.push(saved);
    }

    tx.commit().map_err(DomainError::from)?;
    if !created_feeds.is_empty() {
        refresh_import_query_statistics(db);
    }
    Ok(OpmlImport {
        feeds: created_feeds,
        duplicate_count,
    })
}

fn refresh_import_query_statistics(db: &DbManager) {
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

#[cfg(test)]
thread_local! {
    pub(crate) static FORCE_IMPORT_QUERY_STATISTICS_REFRESH_FAILURE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn next_import_folder_sort_order(existing_folders: &[Folder]) -> i32 {
    existing_folders
        .iter()
        .map(|folder| folder.sort_order)
        .max()
        .map_or(0, |sort_order| sort_order.saturating_add(1))
}
