pub(crate) mod daily;
#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct",
    test
))]
pub(crate) mod inbox;
pub(crate) mod transfer;

use std::collections::{BTreeSet, HashSet};

use rusqlite::{params, Connection, Transaction, TransactionBehavior};

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed_tag::daily::Change;
use crate::domain::feed_tag::{validate_name, FeedTag, FeedTagChange};

const ADD_LINK: &str = "INSERT INTO feed_tag_links (account_id, tag_id, feed_id)
                        SELECT ?1, ?2, ?3 WHERE EXISTS (
                            SELECT 1 FROM feeds WHERE account_id = ?1 AND id = ?3
                        ) AND EXISTS (
                            SELECT 1 FROM feed_tags WHERE account_id = ?1 AND id = ?2
                        ) ON CONFLICT (account_id, feed_id, tag_id) DO NOTHING";

pub struct SqliteFeedTagRepository<'a> {
    conn: &'a Connection,
    account_id: &'a str,
}

impl<'a> SqliteFeedTagRepository<'a> {
    pub fn new(conn: &'a Connection, account_id: &'a str) -> DomainResult<Self> {
        validate_id(account_id)?;
        Ok(Self { conn, account_id })
    }

    pub fn list(&self) -> DomainResult<Vec<FeedTag>> {
        self.list_with_order("t.normalized_name, l.feed_id")
    }

    pub fn list_ordered(&self) -> DomainResult<Vec<FeedTag>> {
        self.list_with_order(
            "t.sort_order IS NULL, t.sort_order, t.normalized_name, t.id, l.feed_id",
        )
    }

    fn list_with_order(&self, order_by: &str) -> DomainResult<Vec<FeedTag>> {
        let sql = format!(
            "SELECT t.id, t.name, l.feed_id
             FROM feed_tags t
             LEFT JOIN feed_tag_links l ON l.account_id = t.account_id AND l.tag_id = t.id
             WHERE t.account_id = ?1 ORDER BY {order_by}"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let mut rows = stmt.query([self.account_id])?;
        let mut tags: Vec<FeedTag> = Vec::new();
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            if tags.last().is_none_or(|tag| tag.id != id) {
                tags.push(FeedTag {
                    id,
                    account_id: self.account_id.to_owned(),
                    name: row.get(1)?,
                    feed_ids: Vec::new(),
                });
            }
            if let (Some(tag), Some(feed_id)) = (tags.last_mut(), row.get::<_, Option<String>>(2)?)
            {
                tag.feed_ids.push(feed_id);
            }
        }
        Ok(tags)
    }

    pub fn reorder(&self, ordered_tag_ids: &[String]) -> DomainResult<Vec<FeedTag>> {
        let tx = Transaction::new_unchecked(self.conn, TransactionBehavior::Immediate)?;
        let account_exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ?1)",
            [self.account_id],
            |row| row.get(0),
        )?;
        if !account_exists {
            return Err(DomainError::Validation("Account not found".into()));
        }
        let existing_ids: HashSet<String> = tx
            .prepare("SELECT id FROM feed_tags WHERE account_id = ?1")?
            .query_map([self.account_id], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let mut seen_ids = HashSet::with_capacity(ordered_tag_ids.len());
        let is_exact_set = existing_ids.len() == ordered_tag_ids.len()
            && ordered_tag_ids
                .iter()
                .all(|tag_id| existing_ids.contains(tag_id) && seen_ids.insert(tag_id.as_str()));
        if !is_exact_set {
            return Err(DomainError::Validation(
                "Feed tag list is out of date. Try again.".into(),
            ));
        }
        {
            let mut stmt = tx.prepare(
                "UPDATE feed_tags SET sort_order = ?3 WHERE account_id = ?1 AND id = ?2",
            )?;
            for (index, tag_id) in ordered_tag_ids.iter().enumerate() {
                stmt.execute(params![self.account_id, tag_id, index as i64])?;
            }
        }
        tx.commit()?;
        self.list_ordered()
    }

    pub fn create(&self, name: &str) -> DomainResult<FeedTag> {
        let id = uuid::Uuid::new_v4().to_string();
        let tx = Transaction::new_unchecked(self.conn, TransactionBehavior::Immediate)?;
        let tag = Self::create_in_transaction(&tx, self.account_id, &id, name)?;
        tx.commit()?;
        Ok(tag)
    }

    pub(crate) fn create_in_transaction(
        tx: &Transaction<'_>,
        account: &str,
        id: &str,
        name: &str,
    ) -> DomainResult<FeedTag> {
        let name = validate_name(name)?;
        let inserted = tx
            .execute(
                "INSERT INTO feed_tags (account_id, id, name)
                 SELECT id, ?2, ?3 FROM accounts WHERE id = ?1",
                params![account, id, name],
            )
            .map_err(map_name_error)?;
        if inserted == 0 {
            return Err(DomainError::Validation("Account not found".into()));
        }
        daily::record_name(tx, account, id, name)?;
        Ok(FeedTag {
            id: id.to_owned(),
            account_id: account.to_owned(),
            name: name.to_owned(),
            feed_ids: Vec::new(),
        })
    }

    pub fn rename(&self, tag_id: &str, name: &str) -> DomainResult<FeedTag> {
        let tx = Transaction::new_unchecked(self.conn, TransactionBehavior::Immediate)?;
        let tag = Self::rename_in_transaction(&tx, self.account_id, tag_id, name)?;
        tx.commit()?;
        Ok(tag)
    }

    pub(crate) fn rename_in_transaction(
        tx: &Transaction<'_>,
        account: &str,
        tag_id: &str,
        name: &str,
    ) -> DomainResult<FeedTag> {
        validate_id(tag_id)?;
        let name = validate_name(name)?;
        let updated = tx
            .execute(
                "UPDATE feed_tags SET name = ?3 WHERE account_id = ?1 AND id = ?2",
                params![account, tag_id, name],
            )
            .map_err(map_name_error)?;
        if updated == 0 {
            return Err(DomainError::Validation("Feed tag not found".into()));
        }
        let feed_ids = tx
            .prepare(
                "SELECT feed_id FROM feed_tag_links
                 WHERE account_id = ?1 AND tag_id = ?2 ORDER BY feed_id",
            )?
            .query_map([account, tag_id], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        daily::record_name(tx, account, tag_id, name)?;
        Ok(FeedTag {
            id: tag_id.to_owned(),
            account_id: account.to_owned(),
            name: name.to_owned(),
            feed_ids,
        })
    }

    pub fn delete(&self, tag_id: &str) -> DomainResult<()> {
        let tx = Transaction::new_unchecked(self.conn, TransactionBehavior::Immediate)?;
        Self::delete_in_transaction(&tx, self.account_id, tag_id)?;
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn delete_in_transaction(
        tx: &Transaction<'_>,
        account: &str,
        tag_id: &str,
    ) -> DomainResult<()> {
        validate_id(tag_id)?;
        if tx.execute(
            "DELETE FROM feed_tags WHERE account_id = ?1 AND id = ?2",
            [account, tag_id],
        )? == 0
        {
            return Err(DomainError::Validation("Feed tag not found".into()));
        }
        daily::record(
            tx,
            account,
            vec![Change::Delete {
                tag: tag_id.to_owned(),
            }],
        )?;
        Ok(())
    }

    pub fn change_links(
        &self,
        change: FeedTagChange,
        tag_ids: &[String],
        feed_ids: &[String],
    ) -> DomainResult<()> {
        let tx = Transaction::new_unchecked(self.conn, TransactionBehavior::Immediate)?;
        Self::change_links_in_transaction(&tx, self.account_id, change, tag_ids, feed_ids)?;
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn change_links_in_transaction(
        tx: &Transaction<'_>,
        account: &str,
        change: FeedTagChange,
        tag_ids: &[String],
        feed_ids: &[String],
    ) -> DomainResult<usize> {
        let tags = checked_targets(
            tx,
            account,
            tag_ids,
            "SELECT 1 FROM feed_tags WHERE account_id = ?1 AND id = ?2",
        )?;
        let feeds = checked_targets(
            tx,
            account,
            feed_ids,
            "SELECT 1 FROM feeds WHERE account_id = ?1 AND id = ?2",
        )?;
        let sql = match change {
            FeedTagChange::Add => ADD_LINK,
            FeedTagChange::Remove => {
                "DELETE FROM feed_tag_links WHERE account_id = ?1 AND tag_id = ?2 AND feed_id = ?3"
            }
        };
        let mut affected = Vec::new();
        {
            let mut stmt = tx.prepare(sql)?;
            for tag in tags {
                for feed in &feeds {
                    if stmt.execute([account, tag, *feed])? != 0 {
                        affected.push((tag, *feed));
                    }
                }
            }
        }
        daily::record_links(tx, account, &affected, matches!(change, FeedTagChange::Add))?;
        Ok(affected.len())
    }
}

pub(super) fn validate_id(id: &str) -> DomainResult<()> {
    if id.is_empty() || id.trim() != id || id.chars().any(char::is_control) {
        return Err(DomainError::Validation("Invalid feed tag target ID".into()));
    }
    Ok(())
}

fn map_name_error(error: rusqlite::Error) -> DomainError {
    if matches!(&error, rusqlite::Error::SqliteFailure(err, _) if err.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE)
    {
        return DomainError::Validation("Feed tag name already exists".into());
    }
    error.into()
}

fn checked_targets<'a>(
    tx: &Transaction<'_>,
    account_id: &str,
    ids: &'a [String],
    sql: &str,
) -> DomainResult<BTreeSet<&'a str>> {
    if ids.is_empty() {
        return Err(DomainError::Validation(
            "Feed tag selection cannot be empty".into(),
        ));
    }
    let mut stmt = tx.prepare(sql)?;
    let targets = ids.iter().map(String::as_str).collect::<BTreeSet<_>>();
    for id in &targets {
        validate_id(id)?;
        if !stmt.exists([account_id, *id])? {
            return Err(DomainError::Validation(
                "Feed tag or feed not found in account".into(),
            ));
        }
    }
    Ok(targets)
}

#[cfg(test)]
mod tests;
