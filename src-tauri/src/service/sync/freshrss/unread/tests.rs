use super::*;
use crate::domain::account::ConnectionVerificationStatus;
use crate::domain::article::{generate_entry_id, Article};
use crate::domain::provider::ProviderKind;
use crate::domain::types::{AccountId, ArticleId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_pending_mutation::SqlitePendingMutationRepository;
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::infra::provider::traits::{Credentials, FeedProvider};
use crate::infra::sanitizer;
use crate::repository::account::AccountRepository;
use crate::repository::article::{ArticleMutationRepository, ArticleReadRepository};
use crate::repository::pending_mutation::{
    PendingMutation, PendingMutationRepository, PendingMutationType,
};
use crate::repository::sync_state::{SyncState, SyncStateRepository, SyncStateScopeKey};
use chrono::Utc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

fn test_db() -> Mutex<DbManager> {
    Mutex::new(DbManager::new_in_memory().unwrap())
}

fn test_account() -> Account {
    Account {
        id: AccountId::new(),
        kind: ProviderKind::FreshRss,
        name: "FreshRSS".to_string(),
        server_url: Some("http://localhost".to_string()),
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

fn test_feed(account_id: &AccountId, remote_id: &str, url: &str) -> Feed {
    Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: None,
        remote_id: Some(remote_id.to_string()),
        title: "Feed".to_string(),
        url: url.to_string(),
        site_url: "https://example.com".to_string(),
        icon: None,
        icon_url: None,
        unread_count: 0,
        reader_mode: "inherit".to_string(),
        web_preview_mode: "inherit".to_string(),
        created_at: None,
    }
}

fn stream_items_response<I, S>(ids: I, continuation: Option<&str>) -> String
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let items = ids
        .into_iter()
        .map(|id| format!(r#"{{"id":"{}"}}"#, id.as_ref()))
        .collect::<Vec<_>>()
        .join(", ");
    let continuation = continuation
        .map(|value| format!(r#", "continuation": "{value}""#))
        .unwrap_or_default();
    format!(r#"{{"items":[{items}]{continuation}}}"#)
}

async fn authenticated_provider(server: &mut mockito::Server) -> GReaderProvider {
    server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_status(200)
        .with_body("Auth=tok\n")
        .create_async()
        .await;

    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("password".to_string()),
            token: Some("user".to_string()),
        })
        .await
        .unwrap();
    provider
}

fn test_article(feed_id: &FeedId, remote_id: &str, is_read: bool) -> Article {
    let now = Utc::now();
    Article {
        id: ArticleId(format!("{}-{remote_id}", feed_id.0)),
        feed_id: feed_id.clone(),
        remote_id: Some(remote_id.to_string()),
        title: "Article".to_string(),
        content_raw: "body".to_string(),
        content_sanitized: "body".to_string(),
        sanitizer_version: sanitizer::SANITIZER_VERSION,
        summary: None,
        url: None,
        author: None,
        published_at: now,
        thumbnail: None,
        is_read,
        is_starred: false,
        fetched_at: now,
    }
}

fn save_unread_fixture(db: &Mutex<DbManager>, account: &Account, feed: &Feed) -> Article {
    let article = test_article(&feed.id, "local-unread", false);
    let db_guard = db.lock().unwrap();
    let account_repo = SqliteAccountRepository::new(db_guard.writer());
    let feed_repo = SqliteFeedRepository::new(db_guard.writer());
    let article_repo = SqliteArticleRepository::new(db_guard.writer());
    account_repo.save(account).unwrap();
    feed_repo.save(feed).unwrap();
    article_repo.upsert(std::slice::from_ref(&article)).unwrap();
    article
}

fn assert_article_is_unread(db: &Mutex<DbManager>, feed: &Feed, article_id: &ArticleId) {
    let db_guard = db.lock().unwrap();
    let article_repo = SqliteArticleRepository::new(db_guard.reader());
    let article = article_repo
        .find_by_feed(&feed.id, &crate::repository::article::Pagination::default())
        .unwrap()
        .into_iter()
        .find(|article| article.id == *article_id)
        .expect("fixture article should be present");
    assert!(
        !article.is_read,
        "incomplete unread snapshots must not mark local articles read"
    );
}

mod pending;
mod reconciliation;
mod snapshot;
