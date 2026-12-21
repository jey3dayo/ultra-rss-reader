use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use uuid::Uuid;

use super::SqliteFeedTagRepository;
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed_tag::daily::{Change, Operation, Projection};
use crate::domain::feed_tag::transfer::{group_digest, remote_digest, Additions};

mod apply;
mod exchange;
mod paused;
mod publication;
#[cfg(test)]
mod tests;

pub(crate) use apply::{
    acknowledge, confirm_merge, inspect, needs_apply, reconcile, split_conflicts, Conflict, Report,
};
pub(crate) use exchange::{change_folder, compare_folder, disconnect, receive_batch};
pub(crate) use paused::{paused_changes, resume, PausedChange};

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Channel {
    pub account: String,
    pub group: String,
    pub device: String,
    pub folder: Option<String>,
}

fn invalid() -> DomainError {
    DomainError::Validation("Feed tag sync settings or history changed".into())
}

pub(crate) fn account_group(conn: &Connection, account: &str) -> DomainResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT server_url, username FROM accounts
             WHERE id=?1 AND kind='FreshRss' AND server_url IS NOT NULL AND username IS NOT NULL",
            [account],
            |row| {
                Ok(group_digest(
                    &row.get::<_, String>(0)?,
                    &row.get::<_, String>(1)?,
                ))
            },
        )
        .optional()?
        .flatten())
}

pub(crate) fn channel(conn: &Connection, account: &str) -> DomainResult<Option<Channel>> {
    Ok(conn
        .query_row(
            "SELECT group_digest, device_id, CASE WHEN enabled=1 THEN folder END
             FROM feed_tag_sync WHERE account_id=?1",
            [account],
            |row| {
                Ok(Channel {
                    account: account.to_string(),
                    group: row.get(0)?,
                    device: row.get(1)?,
                    folder: row.get(2)?,
                })
            },
        )
        .optional()?)
}

pub(crate) fn saved_folder(conn: &Connection, account: &str) -> DomainResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT folder FROM feed_tag_sync WHERE account_id=?1",
            [account],
            |row| row.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten())
}

pub(crate) fn last_sync_at(conn: &Connection, account: &str) -> DomainResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT last_sync_at FROM feed_tag_sync WHERE account_id=?1",
            [account],
            |row| row.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten())
}

pub(crate) fn outbox_count(conn: &Connection, account: &str) -> DomainResult<usize> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM feed_tag_sync_events WHERE account_id=?1 AND state='outbox'",
        [account],
        |row| row.get(0),
    )?;
    usize::try_from(count).map_err(|_| invalid())
}

pub(crate) fn mark_synced(tx: &Transaction<'_>, account: &str) -> DomainResult<()> {
    tx.execute(
        "UPDATE feed_tag_sync SET last_sync_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE account_id=?1",
        [account],
    )?;
    Ok(())
}

impl Channel {
    pub(crate) fn matches_account(&self, conn: &Connection) -> DomainResult<bool> {
        Ok(account_group(conn, &self.account)?.as_ref() == Some(&self.group))
    }

    pub(crate) fn check(&self, conn: &Connection) -> DomainResult<()> {
        if channel(conn, &self.account)?.as_ref() != Some(self) || !self.matches_account(conn)? {
            return Err(invalid());
        }
        Ok(())
    }
}

pub(crate) fn active_accounts(conn: &Connection) -> DomainResult<Vec<String>> {
    let mut stmt = conn.prepare("SELECT account_id FROM feed_tag_sync WHERE enabled=1")?;
    let rows = stmt.query_map([], |row| row.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub(crate) fn pause(tx: &Transaction<'_>, account: &str) -> DomainResult<()> {
    tx.execute(
        "UPDATE feed_tag_sync SET enabled=0 WHERE account_id=?1",
        [account],
    )?;
    Ok(())
}

fn encode(op: &Operation) -> DomainResult<String> {
    serde_json::to_string(op).map_err(|_| invalid())
}

fn decode(json: String) -> DomainResult<Operation> {
    serde_json::from_str(&json).map_err(|_| invalid())
}

fn store(tx: &Transaction<'_>, channel: &Channel, op: &Operation, state: &str) -> DomainResult<()> {
    op.validate(&channel.group)?;
    let json = encode(op)?;
    let inserted = tx.execute(
        "INSERT INTO feed_tag_sync_events (account_id,device_id,sequence,clock,payload,state)
         VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT (account_id,device_id,sequence) DO NOTHING",
        params![
            channel.account,
            op.device,
            op.sequence,
            op.clock,
            json,
            state
        ],
    )?;
    if inserted == 0 {
        let previous: String = tx.query_row(
            "SELECT payload FROM feed_tag_sync_events
             WHERE account_id=?1 AND device_id=?2 AND sequence=?3",
            params![channel.account, op.device, op.sequence],
            |row| row.get(0),
        )?;
        if previous != json {
            return Err(invalid());
        }
    } else if state == "shared" && channel.device == op.device {
        return Err(invalid());
    }
    Ok(())
}

fn enqueue(
    tx: &Transaction<'_>,
    channel: &Channel,
    changes: Vec<Change>,
    initial: bool,
    paused: bool,
) -> DomainResult<()> {
    if changes.is_empty() {
        return Ok(());
    }
    let (sequence, clock): (i64, i64) = tx.query_row(
        "SELECT
         (SELECT coalesce(max(sequence),0) FROM feed_tag_sync_events WHERE account_id=?1 AND device_id=?2),
         (SELECT coalesce(max(clock),0) FROM feed_tag_sync_events WHERE account_id=?1)",
        params![channel.account, channel.device],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let chunk_size = if paused { 1 } else { 4096 };
    for (index, batch) in changes.chunks(chunk_size).enumerate() {
        let op = Operation {
            version: 1,
            group: channel.group.clone(),
            device: channel.device.clone(),
            sequence: sequence.checked_add(index as i64 + 1).ok_or_else(invalid)?,
            clock: if initial {
                0
            } else {
                clock.checked_add(1).ok_or_else(invalid)?
            },
            changes: batch.to_vec(),
        };
        store(tx, channel, &op, if paused { "paused" } else { "outbox" })?;
    }
    Ok(())
}

pub(crate) fn record(
    tx: &Transaction<'_>,
    account: &str,
    changes: Vec<Change>,
) -> DomainResult<()> {
    if let Some(ch) = channel(tx, account)? {
        if account_group(tx, account)?.as_ref() != Some(&ch.group) || changes.is_empty() {
            return Ok(());
        }
        if ch.folder.is_none() {
            return enqueue(tx, &ch, changes, false, true);
        }
        let published = publication::for_edits(tx, account, &changes)?;
        let (outbox, held) = changes.into_iter().partition(|change| match change {
            Change::Name { tag, .. } | Change::Delete { tag } | Change::Link { tag, .. } => {
                published.contains(tag)
            }
            Change::Merge { .. } => false,
        });
        enqueue(tx, &ch, outbox, false, false)?;
        enqueue(tx, &ch, held, false, true)?;
    }
    Ok(())
}

pub(crate) fn feed_keys(
    conn: &Connection,
    account: &str,
) -> DomainResult<BTreeMap<String, String>> {
    let mut stmt = conn
        .prepare("SELECT id,remote_id FROM feeds WHERE account_id=?1 AND remote_id IS NOT NULL")?;
    let rows = stmt.query_map([account], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut keys = BTreeMap::new();
    for row in rows {
        let (id, remote) = row?;
        if let Some(key) = remote_digest(&remote) {
            keys.insert(id, key);
        }
    }
    Ok(keys)
}

pub(crate) fn record_name(
    tx: &Transaction<'_>,
    account: &str,
    id: &str,
    name: &str,
) -> DomainResult<()> {
    record(
        tx,
        account,
        vec![Change::Name {
            tag: id.to_string(),
            name: name.to_string(),
        }],
    )
}

pub(crate) fn record_links(
    tx: &Transaction<'_>,
    account: &str,
    affected: &[(&str, &str)],
    assigned: bool,
) -> DomainResult<()> {
    if affected.is_empty() || channel(tx, account)?.is_none() {
        return Ok(());
    }
    let keys = feed_keys(tx, account)?;
    let edits = affected
        .iter()
        .filter_map(|(tag, feed)| {
            Some(Change::Link {
                tag: (*tag).to_owned(),
                remote: keys.get(*feed)?.clone(),
                assigned,
            })
        })
        .collect();
    record(tx, account, edits)
}

pub(crate) fn record_additions(
    tx: &Transaction<'_>,
    account: &str,
    added: &Additions,
) -> DomainResult<()> {
    if channel(tx, account)?.is_none() {
        return Ok(());
    }
    let keys = feed_keys(tx, account)?;
    let names = added.tags.iter().map(|tag| Change::Name {
        tag: tag.id.clone(),
        name: tag.name.clone(),
    });
    let links = added.links.iter().filter_map(|link| {
        Some(Change::Link {
            tag: link.tag_id.clone(),
            remote: keys.get(&link.feed_id)?.clone(),
            assigned: true,
        })
    });
    record(tx, account, names.chain(links).collect())
}

pub(crate) fn join(tx: &Transaction<'_>, account: &str, folder: &str) -> DomainResult<()> {
    let group = account_group(tx, account)?.ok_or_else(invalid)?;
    let ch = Channel {
        account: account.to_string(),
        group,
        device: Uuid::new_v4().to_string(),
        folder: Some(folder.to_string()),
    };
    tx.execute(
        "INSERT INTO feed_tag_sync (account_id,group_digest,device_id,folder) VALUES (?1,?2,?3,?4)",
        params![account, ch.group, ch.device, folder],
    )?;
    let keys = feed_keys(tx, account)?;
    let mut seed = Vec::new();
    for tag in SqliteFeedTagRepository::new(tx, account)?.list()? {
        seed.push(Change::Name {
            tag: tag.id.clone(),
            name: tag.name,
        });
        for feed in tag.feed_ids {
            if let Some(remote) = keys.get(&feed) {
                seed.push(Change::Link {
                    tag: tag.id.clone(),
                    remote: remote.clone(),
                    assigned: true,
                });
            }
        }
    }
    enqueue(tx, &ch, seed, true, false)
}

pub(crate) fn outbox(conn: &Connection, ch: &Channel) -> DomainResult<Vec<Operation>> {
    ch.check(conn)?;
    if ch.folder.is_none() {
        return Err(invalid());
    }
    let mut stmt = conn.prepare(
        "SELECT payload FROM feed_tag_sync_events WHERE account_id=?1 AND state='outbox' ORDER BY device_id,sequence",
    )?;
    let rows = stmt.query_map([&ch.account], |row| row.get(0))?;
    rows.map(|row| decode(row?)).collect()
}

fn ordered(conn: &Connection, account: &str, shared_only: bool) -> DomainResult<Vec<Operation>> {
    let mut stmt = conn.prepare(
        "SELECT payload FROM feed_tag_sync_events
         WHERE account_id=?1 AND (NOT ?2 OR state IN ('shared','outbox'))
         ORDER BY clock, device_id, sequence",
    )?;
    let rows = stmt.query_map(params![account, shared_only], |row| row.get(0))?;
    rows.map(|row| decode(row?)).collect()
}

fn project(conn: &Connection, account: &str, shared_only: bool) -> DomainResult<Projection> {
    Ok(Projection::replay(
        ordered(conn, account, shared_only)?
            .into_iter()
            .flat_map(|op| op.changes.into_iter().map(move |change| (op.clock, change))),
    ))
}

pub(crate) fn projection(conn: &Connection, account: &str) -> DomainResult<Projection> {
    project(conn, account, false)
}

pub(crate) fn shared_projection(conn: &Connection, account: &str) -> DomainResult<Projection> {
    project(conn, account, true)
}

pub(crate) fn retired_ids(conn: &Connection, account: &str) -> DomainResult<BTreeSet<String>> {
    let view = projection(conn, account)?;
    Ok(view
        .removed
        .into_iter()
        .chain(view.aliases.into_keys())
        .collect())
}
