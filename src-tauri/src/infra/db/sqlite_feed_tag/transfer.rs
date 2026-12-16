use std::collections::BTreeMap;

use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};

use super::{map_name_error, validate_id, SqliteFeedTagRepository};
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed_tag::transfer::plan::Snapshot;
use crate::domain::feed_tag::transfer::{
    feed_digest, group_digest, remote_digest, validate_definition, Additions, FeedReference,
    TagAssignment, TagDefinition, TagFile,
};

fn account_group(conn: &Connection, account_id: &str) -> DomainResult<Option<String>> {
    validate_id(account_id).map_err(|_| invalid_target())?;
    let (kind, server, user): (String, Option<String>, Option<String>) = conn
        .query_row(
            "SELECT kind, server_url, username FROM accounts WHERE id = ?1",
            [account_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?
        .ok_or_else(invalid_target)?;
    match (kind.as_str(), server, user) {
        ("Local", _, _) => Ok(None),
        ("FreshRss", Some(url), Some(name)) => group_digest(&url, &name)
            .map(Some)
            .ok_or_else(invalid_target),
        _ => Err(invalid_target()),
    }
}

pub(crate) const INVALID_TARGET: &str = "Invalid subscription tag transfer target";

fn invalid_target() -> DomainError {
    DomainError::Validation(INVALID_TARGET.into())
}

fn stale_selection() -> DomainError {
    DomainError::Validation("Subscription tag selection changed".into())
}

pub(crate) fn snapshot(conn: &Connection, account_id: &str) -> DomainResult<Snapshot> {
    let group = account_group(conn, account_id)?;
    let tags = SqliteFeedTagRepository::new(conn, account_id)?.list()?;
    let mut stmt = conn.prepare("SELECT id, remote_id, url FROM feeds WHERE account_id = ?1")?;
    let mut rows = stmt.query([account_id])?;
    let mut feeds = BTreeMap::new();
    while let Some(row) = rows.next()? {
        let remote: Option<String> = row.get(1)?;
        let url: String = row.get(2)?;
        let key = FeedReference {
            remote_digest: group
                .as_ref()
                .and(remote.as_deref())
                .and_then(remote_digest),
            url_digest: feed_digest(&url),
        };
        feeds.insert(row.get(0)?, key);
    }
    let retired = super::daily::retired_ids(conn, account_id)?;
    Ok(Snapshot {
        group,
        tags,
        feeds,
        retired,
    })
}

pub(crate) fn import(
    conn: &Connection,
    account_id: &str,
    file: &TagFile,
    revision: &str,
) -> DomainResult<bool> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    let (preview, additions) = snapshot(&tx, account_id)?.plan(account_id, file)?;
    if preview.revision != revision {
        return Ok(false);
    }
    apply_additions(&tx, account_id, &additions.tags, &additions.links)?;
    tx.commit()?;
    Ok(true)
}

pub(crate) fn apply_additions(
    tx: &Transaction<'_>,
    account_id: &str,
    tags: &[TagDefinition],
    links: &[TagAssignment],
) -> DomainResult<Additions> {
    account_group(tx, account_id)?;
    let retired = super::daily::retired_ids(tx, account_id)?;
    if tags.iter().any(|tag| retired.contains(&tag.id))
        || links.iter().any(|link| retired.contains(&link.tag_id))
    {
        return Err(stale_selection());
    }
    let mut added = Additions::default();
    let mut create = tx.prepare(
        "INSERT INTO feed_tags (account_id, id, name) VALUES (?1, ?2, ?3)
         ON CONFLICT (account_id, id) DO NOTHING",
    )?;
    let mut identical =
        tx.prepare("SELECT 1 FROM feed_tags WHERE account_id = ?1 AND id = ?2 AND name = ?3")?;
    for tag in tags {
        validate_definition(tag)?;
        let values = params![account_id, tag.id, tag.name];
        if create.execute(values).map_err(map_name_error)? != 0 {
            added.tags.push(tag.clone());
        } else if !identical.exists(values)? {
            return Err(stale_selection());
        }
    }
    let mut attach = tx.prepare(
        "INSERT INTO feed_tag_links (account_id, tag_id, feed_id)
         SELECT ?1, ?2, ?3 WHERE EXISTS (
             SELECT 1 FROM feeds WHERE account_id = ?1 AND id = ?3
         ) AND EXISTS (
             SELECT 1 FROM feed_tags WHERE account_id = ?1 AND id = ?2
         ) ON CONFLICT (account_id, feed_id, tag_id) DO NOTHING",
    )?;
    let mut linked = tx.prepare(
        "SELECT 1 FROM feed_tag_links WHERE account_id = ?1 AND tag_id = ?2 AND feed_id = ?3",
    )?;
    for link in links {
        validate_id(&link.tag_id)?;
        validate_id(&link.feed_id)?;
        let values = params![account_id, link.tag_id, link.feed_id];
        if attach.execute(values)? != 0 {
            added.links.push(link.clone());
        } else if !linked.exists(values)? {
            return Err(stale_selection());
        }
    }
    super::daily::record_additions(tx, account_id, &added)?;
    Ok(added)
}
