use std::sync::Mutex;

use crate::domain::account::{Account, ConnectionVerificationStatus};
use crate::domain::feed::Feed;
use crate::domain::provider::ProviderKind;
use crate::domain::types::{AccountId, FeedId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::provider::greader::GReaderProvider;
use crate::infra::provider::traits::{Credentials, FeedProvider};
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;

pub(crate) const FEED_REMOTE_ID: &str = "feed/https://example.com/rss";

pub(crate) fn test_db() -> Mutex<DbManager> {
    Mutex::new(DbManager::new_in_memory().unwrap())
}

pub(crate) fn test_account(server_url: &str) -> Account {
    Account {
        id: AccountId::new(),
        kind: ProviderKind::FreshRss,
        name: "FreshRSS".to_string(),
        server_url: Some(server_url.to_string()),
        username: Some("u".to_string()),
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    }
}

fn test_feed(account_id: &AccountId) -> Feed {
    Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: None,
        remote_id: Some(FEED_REMOTE_ID.to_string()),
        title: "Example Feed".to_string(),
        url: "https://example.com/rss".to_string(),
        site_url: "https://example.com".to_string(),
        icon: None,
        icon_url: None,
        unread_count: 0,
        reader_mode: "inherit".to_string(),
        web_preview_mode: "inherit".to_string(),
        created_at: None,
    }
}

pub(crate) fn insert_account_and_feed(db: &Mutex<DbManager>, server_url: &str) -> (Account, Feed) {
    let account = test_account(server_url);
    let feed = test_feed(&account.id);

    let db_guard = db.lock().unwrap();
    let account_repo = SqliteAccountRepository::new(db_guard.writer());
    let feed_repo = SqliteFeedRepository::new(db_guard.writer());
    account_repo.save(&account).unwrap();
    feed_repo.save(&feed).unwrap();

    (account, feed)
}

pub(crate) async fn authenticated_provider(server_url: &str) -> GReaderProvider {
    let mut provider = GReaderProvider::for_freshrss(server_url);
    provider
        .authenticate(&Credentials {
            token: Some("u".to_string()),
            password: Some("p".to_string()),
        })
        .await
        .unwrap();
    provider
}
