use std::cmp::Ordering;
use std::collections::HashMap;

use crate::domain::feed::Feed;
use crate::domain::folder::Folder;
use crate::domain::types::{AccountId, FolderId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_folder::SqliteFolderRepository;
use crate::infra::opml;
use crate::infra::opml::OpmlFeed;
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::folder::FolderRepository;
use crate::service::app_error::AppError;

const OPML_GENERATE_ERROR_MESSAGE: &str = "Failed to generate OPML export";
const OPML_GENERATE_LOG_ERROR: &str = "redacted";

pub(crate) fn generate_export_opml_in_db(
    db: &DbManager,
    account_id: String,
) -> Result<String, AppError> {
    let account_id = AccountId(account_id);

    let account_repo = SqliteAccountRepository::new(db.reader());
    let accounts = account_repo.find_all().map_err(AppError::from)?;
    let account = accounts
        .iter()
        .find(|a| a.id == account_id)
        .ok_or_else(|| AppError::UserVisible {
            message: "Account not found".to_string(),
        })?;
    let title = account.name.clone();

    let folder_repo = SqliteFolderRepository::new(db.reader());
    let folders = folder_repo
        .find_by_account(&account_id)
        .map_err(AppError::from)?;
    let feed_repo = SqliteFeedRepository::new(db.reader());
    let feeds = feed_repo
        .find_by_account(&account_id)
        .map_err(AppError::from)?;

    let opml_feeds = build_export_opml_feeds(feeds, folders);

    opml::generate_opml(&title, &opml_feeds).map_err(|_message| {
        tracing::error!(
            error = OPML_GENERATE_LOG_ERROR,
            "failed to generate OPML export"
        );
        AppError::UserVisible {
            message: OPML_GENERATE_ERROR_MESSAGE.to_string(),
        }
    })
}

pub(crate) fn build_export_opml_feeds(feeds: Vec<Feed>, folders: Vec<Folder>) -> Vec<OpmlFeed> {
    let mut folders = folders;
    folders.sort_by(|a, b| {
        a.sort_order
            .cmp(&b.sort_order)
            .then_with(|| a.id.0.cmp(&b.id.0))
    });
    let folder_map: HashMap<FolderId, String> = folders
        .iter()
        .map(|f| (f.id.clone(), f.name.clone()))
        .collect();
    let feed_count = feeds.len();
    let mut foldered_feeds: HashMap<FolderId, Vec<Feed>> = HashMap::new();
    let mut remaining_feeds = Vec::new();

    for feed in feeds {
        if let Some(folder_id) = feed
            .folder_id
            .as_ref()
            .filter(|folder_id| folder_map.contains_key(*folder_id))
            .cloned()
        {
            foldered_feeds.entry(folder_id).or_default().push(feed);
        } else {
            remaining_feeds.push(feed);
        }
    }

    let mut opml_feeds = Vec::with_capacity(feed_count);

    for folder in folders {
        if let Some(mut feeds) = foldered_feeds.remove(&folder.id) {
            feeds.sort_by(compare_export_feeds);
            opml_feeds.extend(
                feeds
                    .into_iter()
                    .map(|feed| feed_to_opml_feed(feed, Some(folder.name.clone()))),
            );
        }
    }

    remaining_feeds.sort_by(compare_export_feeds);
    opml_feeds.extend(remaining_feeds.into_iter().map(|feed| {
        let folder_name = feed
            .folder_id
            .as_ref()
            .and_then(|folder_id| folder_map.get(folder_id).cloned());
        feed_to_opml_feed(feed, folder_name)
    }));
    opml_feeds
}

fn feed_to_opml_feed(feed: Feed, folder: Option<String>) -> OpmlFeed {
    OpmlFeed {
        title: feed.title,
        xml_url: feed.url,
        html_url: if feed.site_url.is_empty() {
            None
        } else {
            Some(feed.site_url)
        },
        folder,
    }
}

fn compare_export_feeds(a: &Feed, b: &Feed) -> Ordering {
    a.title
        .as_bytes()
        .cmp(b.title.as_bytes())
        .then_with(|| a.id.0.cmp(&b.id.0))
}

#[cfg(test)]
pub(crate) fn opml_generate_log_error_for_test() -> &'static str {
    OPML_GENERATE_LOG_ERROR
}
