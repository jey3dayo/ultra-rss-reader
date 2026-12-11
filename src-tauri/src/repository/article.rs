use chrono::{DateTime, Utc};

use crate::domain::article::{
    Article, ArticleListHistoryItem, ArticleListItem, ArticleViewHistoryItem,
};
use crate::domain::error::DomainResult;
use crate::domain::types::{AccountId, ArticleId, FeedId, FolderId, TagId};

pub struct Pagination {
    pub offset: usize,
    pub limit: usize,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ArticleListMode {
    All,
    Unread,
    Starred,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum ArticleSearchMode {
    #[default]
    All,
    Unread,
    Starred,
    UnreadStarred,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ArticleSearchLocation {
    Account,
    Feed(FeedId),
    Folder(FolderId),
    Tag(TagId),
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ArticleSearchScope {
    pub location: ArticleSearchLocation,
    pub mode: ArticleSearchMode,
    pub retained_article_ids: Vec<ArticleId>,
}

pub const MAX_ARTICLE_SEARCH_RETAINED_ARTICLE_IDS: usize = 10_000;

impl ArticleListMode {
    pub fn from_optional_str(value: Option<&str>) -> Result<Self, String> {
        match value.unwrap_or("all") {
            "all" => Ok(Self::All),
            "unread" => Ok(Self::Unread),
            "starred" => Ok(Self::Starred),
            other => Err(format!("Invalid article list mode: {other}")),
        }
    }

    pub fn sql_filter(self, article_alias: &str) -> Option<String> {
        match self {
            Self::All => None,
            Self::Unread => Some(format!("{article_alias}.is_read = 0")),
            Self::Starred => Some(format!("{article_alias}.is_starred = 1")),
        }
    }
}

impl Default for Pagination {
    fn default() -> Self {
        Self {
            offset: 0,
            limit: 50,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FeedArticleSummary {
    pub feed_id: FeedId,
    pub latest_article_at: Option<String>,
    /// Newest recorded publication time, retained across article purges.
    pub last_seen_article_at: Option<String>,
    /// True once a provider confirmed the feed's remote stream has no dated entry.
    /// Only GReader provider-managed feeds are ever probed.
    pub last_seen_article_probe_completed: bool,
    pub starred_count: i32,
    /// Number of visible articles published within the recent activity window
    /// (last `RECENT_ARTICLE_ACTIVITY_WINDOW_DAYS` days, future-dated rows excluded).
    /// Raw count only; frequency-tier classification lives in the frontend
    /// (`src/lib/subscriptions/subscription-update-frequency.ts`).
    pub recent_article_count: i32,
}

pub trait ArticleReadRepository {
    fn find_by_id(&self, id: &ArticleId) -> DomainResult<Option<Article>>;
    fn find_by_feed(&self, feed_id: &FeedId, pagination: &Pagination)
        -> DomainResult<Vec<Article>>;
    fn find_unread_by_feed(
        &self,
        feed_id: &FeedId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn find_starred_by_feed(
        &self,
        feed_id: &FeedId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn find_by_account(
        &self,
        account_id: &AccountId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn find_unread_by_account(
        &self,
        account_id: &AccountId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn find_by_folder(
        &self,
        folder_id: &FolderId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn find_unread_by_folder(
        &self,
        folder_id: &FolderId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn find_starred_by_folder(
        &self,
        folder_id: &FolderId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn find_starred_by_account(
        &self,
        account_id: &AccountId,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
    fn search(
        &self,
        account_id: &AccountId,
        query: &str,
        pagination: &Pagination,
    ) -> DomainResult<Vec<Article>>;
}

pub trait ArticleListRepository {
    fn list_by_feed(
        &self,
        feed_id: &FeedId,
        pagination: &Pagination,
        mode: ArticleListMode,
    ) -> DomainResult<Vec<ArticleListItem>>;
    fn list_by_account(
        &self,
        account_id: &AccountId,
        pagination: &Pagination,
        mode: ArticleListMode,
    ) -> DomainResult<Vec<ArticleListItem>>;
    fn list_by_folder(
        &self,
        folder_id: &FolderId,
        pagination: &Pagination,
        mode: ArticleListMode,
    ) -> DomainResult<Vec<ArticleListItem>>;
    fn search_list(
        &self,
        account_id: &AccountId,
        query: &str,
        pagination: &Pagination,
    ) -> DomainResult<Vec<ArticleListItem>>;
    fn list_feed_article_summaries_by_account(
        &self,
        account_id: &AccountId,
    ) -> DomainResult<Vec<FeedArticleSummary>>;
    fn count_unread_by_account(&self, account_id: &AccountId) -> DomainResult<i32>;
    fn count_starred_by_account(&self, account_id: &AccountId) -> DomainResult<i32>;
    fn list_feed_starred_counts_by_account(
        &self,
        account_id: &AccountId,
    ) -> DomainResult<Vec<(FeedId, i32)>>;
}

pub trait ArticleHistoryRepository {
    fn find_recently_viewed_by_account(
        &self,
        account_id: &AccountId,
        pagination: &Pagination,
        mode: ArticleListMode,
    ) -> DomainResult<Vec<ArticleViewHistoryItem>>;
    fn list_recently_viewed_by_account(
        &self,
        account_id: &AccountId,
        pagination: &Pagination,
        mode: ArticleListMode,
    ) -> DomainResult<Vec<ArticleListHistoryItem>>;
    fn record_view(&self, account_id: &AccountId, article_id: &ArticleId) -> DomainResult<()>;
    fn clear_view_history(&self, account_id: &AccountId) -> DomainResult<u64>;
}

pub trait ArticleMutationRepository {
    fn upsert(&self, articles: &[Article]) -> DomainResult<()>;
    fn mark_as_read(&self, id: &ArticleId, read: bool) -> DomainResult<()>;
    fn mark_many_as_read(&self, ids: &[ArticleId]) -> DomainResult<()>;
    fn mark_muted_unread_as_read(
        &self,
        account_id: &AccountId,
        candidate_ids: Option<&[ArticleId]>,
    ) -> DomainResult<usize>;
    fn mark_feed_as_read(&self, feed_id: &FeedId) -> DomainResult<u64>;
    fn mark_folder_as_read(&self, folder_id: &FolderId) -> DomainResult<u64>;
    fn mark_as_starred(&self, id: &ArticleId, starred: bool) -> DomainResult<()>;
}

pub trait ArticleMaintenanceRepository {
    fn purge_old_read(&self, account_id: &AccountId, before: DateTime<Utc>) -> DomainResult<u64>;
    fn update_sanitized(&self, id: &ArticleId, sanitized: &str, version: u32) -> DomainResult<()>;
    fn find_by_sanitizer_version_below(
        &self,
        version: u32,
        limit: usize,
    ) -> DomainResult<Vec<Article>>;
}

pub trait ArticleRemoteStateRepository {
    fn apply_remote_state(
        &self,
        account_id: &AccountId,
        read_remote_ids: &[String],
        starred_remote_ids: &[String],
        pending_read_remote_ids: &[String],
        pending_starred_remote_ids: &[String],
    ) -> DomainResult<()>;
}
