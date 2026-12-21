use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde_json::{json, Value};

use super::{metadata::safe_text, protocol::Failure};
use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::domain::types::{AccountId, FeedId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_feed_tag::inbox;
use crate::repository::account::AccountRepository;
use crate::repository::feed::FeedRepository;

mod remote;

pub(super) use remote::prepare_remote_unsubscribe;
#[cfg(test)]
pub(super) use remote::unsubscribe_with_session;

#[derive(Clone)]
pub(super) struct UnsubscribePlan {
    id: String,
    feed_id: FeedId,
    account: Account,
    title: String,
    url: String,
    remote_id: Option<String>,
    folder: Option<String>,
    articles: usize,
    unread: usize,
    starred: usize,
}

impl PartialEq for UnsubscribePlan {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
            && self.feed_id == other.feed_id
            && self.title == other.title
            && self.url == other.url
            && self.remote_id == other.remote_id
            && self.folder == other.folder
            && self.articles == other.articles
            && self.unread == other.unread
            && self.starred == other.starred
            && self.account.id == other.account.id
            && self.account.kind == other.account.kind
            && self.account.server_url == other.account.server_url
            && self.account.username == other.account.username
    }
}
impl Eq for UnsubscribePlan {}

fn subscription_feed_id(
    conn: &Connection,
    account: &str,
    subscription_id: &str,
) -> Result<String, Failure> {
    inbox::local_subscription_ids(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .into_iter()
        .find_map(|(feed, opaque)| (opaque == subscription_id).then_some(feed))
        .ok_or(Failure::InvalidInput)
}

pub(super) fn plan(
    conn: &Connection,
    account: &str,
    subscription_id: &str,
) -> Result<UnsubscribePlan, Failure> {
    let account_row = SqliteAccountRepository::new(conn)
        .find_by_id(&AccountId(account.to_owned()))
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    if matches!(account_row.kind, ProviderKind::Quarantined) {
        return Err(Failure::AccessDenied);
    }
    let feed_id = subscription_feed_id(conn, account, subscription_id)?;
    let (title, url, remote_id, folder) = conn
        .query_row(
            "SELECT f.title, f.url, f.remote_id, fo.name
             FROM feeds f
             LEFT JOIN folders fo ON fo.id=f.folder_id AND fo.account_id=f.account_id
             WHERE f.id=?1 AND f.account_id=?2",
            params![feed_id, account],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            },
        )
        .optional()
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::InvalidInput)?;
    let (articles, unread, starred): (i64, i64, i64) = conn
        .query_row(
            "SELECT COUNT(*),
                    COALESCE(SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN is_starred = 1 THEN 1 ELSE 0 END), 0)
             FROM articles
             WHERE feed_id=?1",
            [&feed_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(|_| Failure::Unavailable)?;
    Ok(UnsubscribePlan {
        id: subscription_id.to_owned(),
        feed_id: FeedId(feed_id),
        account: account_row,
        title,
        url,
        remote_id,
        folder,
        articles: usize::try_from(articles).map_err(|_| Failure::Unavailable)?,
        unread: usize::try_from(unread).map_err(|_| Failure::Unavailable)?,
        starred: usize::try_from(starred).map_err(|_| Failure::Unavailable)?,
    })
}

impl UnsubscribePlan {
    pub(super) fn fresh_rss(&self) -> bool {
        matches!(self.account.kind, ProviderKind::FreshRss)
    }

    pub(super) fn same_target(&self, other: &Self) -> bool {
        self.id == other.id
            && self.feed_id == other.feed_id
            && self.url == other.url
            && self.remote_id == other.remote_id
            && self.account.id == other.account.id
            && self.account.kind == other.account.kind
            && self.account.server_url == other.account.server_url
            && self.account.username == other.account.username
    }

    pub(super) fn account(&self) -> &Account {
        &self.account
    }

    pub(super) fn url(&self) -> &str {
        &self.url
    }

    pub(super) fn remote_id(&self) -> Option<&str> {
        self.remote_id.as_deref()
    }

    pub(super) fn summary(&self) -> Value {
        json!({
            "subscription_id": self.id,
            "subscription_name": safe_text(self.title.clone()),
            "folder": self.folder.clone().map(safe_text),
            "articles_to_delete": self.articles,
            "unread_articles_to_delete": self.unread,
            "starred_articles_to_delete": self.starred,
            "warnings": if self.starred > 0 { vec!["starred_articles_will_be_deleted"] } else { Vec::<&str>::new() },
            "subscriptions_to_unsubscribe": 1,
        })
    }

    pub(super) fn apply(&self, tx: &Transaction<'_>, account: &str) -> Result<Value, Failure> {
        let current = plan(tx, account, &self.id).map_err(|error| {
            if error == Failure::InvalidInput {
                Failure::PreviewChanged
            } else {
                error
            }
        })?;
        if current != *self {
            return Err(Failure::PreviewChanged);
        }
        SqliteFeedRepository::new(tx)
            .delete(&self.feed_id)
            .map_err(|_| Failure::Unavailable)?;
        Ok(json!({
            "subscription_id": self.id,
            "subscription_name": safe_text(self.title.clone()),
            "articles_deleted": self.articles,
            "subscriptions_unsubscribed": 1,
        }))
    }

    pub(super) fn apply_after_remote(
        &self,
        tx: &Transaction<'_>,
        account: &str,
    ) -> Result<Value, Failure> {
        let feed_id = subscription_feed_id(tx, account, &self.id).map_err(|error| {
            if error == Failure::InvalidInput {
                Failure::PreviewChanged
            } else {
                error
            }
        })?;
        if feed_id != self.feed_id.0 {
            return Err(Failure::PreviewChanged);
        }
        let (title, articles): (String, i64) = tx
            .query_row(
                "SELECT f.title, (SELECT COUNT(*) FROM articles WHERE feed_id=f.id)
                 FROM feeds f
                 WHERE f.id=?1 AND f.account_id=?2",
                params![&self.feed_id.0, account],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| Failure::Unavailable)?
            .ok_or(Failure::PreviewChanged)?;
        SqliteFeedRepository::new(tx)
            .delete(&self.feed_id)
            .map_err(|_| Failure::Unavailable)?;
        Ok(json!({
            "subscription_id": self.id,
            "subscription_name": safe_text(title),
            "articles_deleted": usize::try_from(articles).map_err(|_| Failure::Unavailable)?,
            "subscriptions_unsubscribed": 1,
        }))
    }
}
