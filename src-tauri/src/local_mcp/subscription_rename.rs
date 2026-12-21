use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde_json::{json, Value};

use super::{metadata::safe_text, protocol::Failure};
use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::domain::types::AccountId;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed_tag::inbox;
use crate::repository::account::AccountRepository;

mod remote;

pub(super) use remote::prepare_remote_rename;
#[cfg(test)]
pub(super) use remote::rename_with_session;

#[derive(Clone)]
pub(super) struct RenamePlan {
    id: String,
    feed_id: String,
    from: String,
    to: String,
    remote_id: Option<String>,
    account: Account,
}

impl PartialEq for RenamePlan {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
            && self.feed_id == other.feed_id
            && self.from == other.from
            && self.to == other.to
            && self.remote_id == other.remote_id
            && self.account.id == other.account.id
            && self.account.kind == other.account.kind
            && self.account.server_url == other.account.server_url
            && self.account.username == other.account.username
    }
}
impl Eq for RenamePlan {}

pub(super) fn plan(
    conn: &Connection,
    account: &str,
    subscription_id: &str,
    name: &str,
) -> Result<RenamePlan, Failure> {
    let account_row = SqliteAccountRepository::new(conn)
        .find_by_id(&AccountId(account.to_owned()))
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    if matches!(account_row.kind, ProviderKind::Quarantined) {
        return Err(Failure::AccessDenied);
    }
    let feed_id = inbox::local_subscription_ids(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .into_iter()
        .find_map(|(feed, opaque)| (opaque == subscription_id).then_some(feed))
        .ok_or(Failure::InvalidInput)?;
    let (from, remote_id): (String, Option<String>) = conn
        .query_row(
            "SELECT title, remote_id FROM feeds WHERE id=?1 AND account_id=?2",
            params![feed_id, account],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::InvalidInput)?;
    Ok(RenamePlan {
        id: subscription_id.to_owned(),
        feed_id,
        from,
        to: name.to_owned(),
        remote_id,
        account: account_row,
    })
}

impl RenamePlan {
    pub(super) fn changed(&self) -> bool {
        self.from != self.to
    }

    pub(super) fn fresh_rss(&self) -> bool {
        matches!(self.account.kind, ProviderKind::FreshRss)
    }

    pub(super) fn account(&self) -> &Account {
        &self.account
    }

    pub(super) fn remote_id(&self) -> Option<&str> {
        self.remote_id.as_deref()
    }

    pub(super) fn new_name(&self) -> &str {
        &self.to
    }

    pub(super) fn settles(&self, current: &Self) -> bool {
        self.changed()
            && current.id == self.id
            && current.feed_id == self.feed_id
            && current.remote_id == self.remote_id
            && current.account.id == self.account.id
            && current.account.kind == self.account.kind
            && current.account.server_url == self.account.server_url
            && current.account.username == self.account.username
            && current.from == self.to
            && current.to == self.to
            && !current.changed()
    }

    pub(super) fn summary(&self) -> Value {
        json!({
            "subscription_id": self.id,
            "subscription_name": safe_text(self.from.clone()),
            "new_name": safe_text(self.to.clone()),
            "subscriptions_to_rename": usize::from(self.changed()),
        })
    }

    pub(super) fn apply(&self, tx: &Transaction<'_>, account: &str) -> Result<Value, Failure> {
        let current = plan(tx, account, &self.id, &self.to).map_err(|error| {
            if error == Failure::InvalidInput {
                Failure::PreviewChanged
            } else {
                error
            }
        })?;
        let settled = self.settles(&current);
        if current != *self && !settled {
            return Err(Failure::PreviewChanged);
        }
        if current == *self && self.changed() {
            let updated = tx
                .execute(
                    "UPDATE feeds SET title=?1 WHERE id=?2 AND account_id=?3",
                    params![&self.to, &self.feed_id, account],
                )
                .map_err(|_| Failure::Unavailable)?;
            if updated != 1 {
                return Err(Failure::PreviewChanged);
            }
        }
        Ok(json!({
            "subscription_id": self.id,
            "subscription_name": safe_text(self.to.clone()),
            "subscriptions_renamed": usize::from(self.changed()),
        }))
    }
}
