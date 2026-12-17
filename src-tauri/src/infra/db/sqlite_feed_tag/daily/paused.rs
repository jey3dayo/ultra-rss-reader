use std::collections::BTreeSet;

use serde::Serialize;

use super::*;

#[derive(Debug, Serialize)]
pub(crate) struct PausedChange {
    pub id: String,
    pub name: String,
    pub feed: Option<String>,
    pub action: &'static str,
    pub requires: Option<String>,
}

pub(crate) fn paused_changes(conn: &Connection, account: &str) -> DomainResult<Vec<PausedChange>> {
    let mut titles = BTreeMap::new();
    let mut stmt = conn.prepare(
        "SELECT remote_id,title FROM feeds WHERE account_id=?1 AND remote_id IS NOT NULL",
    )?;
    let rows = stmt.query_map([account], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    for row in rows {
        let (remote, title) = row?;
        if let Some(key) = remote_digest(&remote) {
            titles.insert(key, title);
        }
    }
    let mut stmt = conn.prepare(
        "SELECT state,payload FROM feed_tag_sync_events
         WHERE account_id=?1 ORDER BY clock,device_id,sequence",
    )?;
    let mut names = BTreeMap::new();
    let mut shared = BTreeSet::new();
    let mut held = BTreeMap::new();
    let mut deleted = BTreeSet::new();
    let mut creates = BTreeMap::new();
    let mut rows = stmt.query([account])?;
    while let Some(row) = rows.next()? {
        let state: String = row.get(0)?;
        let op = decode(row.get(1)?)?;
        for edit in op.changes {
            let (tag, remote, action) = match edit {
                Change::Name { tag, name } => {
                    names.insert(tag.clone(), name);
                    if state == "outbox" || state == "shared" {
                        shared.insert(tag.clone());
                    } else if state == "paused" || state == "private" {
                        creates.insert(tag.clone(), op.sequence.to_string());
                    }
                    (tag, None, "name")
                }
                Change::Delete { tag } => {
                    deleted.insert(tag.clone());
                    (tag, None, "delete")
                }
                Change::Link {
                    tag,
                    remote,
                    assigned,
                } => (tag, Some(remote), if assigned { "add" } else { "remove" }),
                Change::Merge { .. } => continue,
            };
            if state == "paused" {
                held.insert((tag, remote), (op.sequence.to_string(), action));
            }
        }
    }
    let prerequisites: BTreeSet<_> = held
        .keys()
        .filter(|(tag, remote)| remote.is_some() && !shared.contains(tag) && !deleted.contains(tag))
        .map(|(tag, _)| tag.clone())
        .collect();
    for tag in prerequisites {
        if let Some(id) = creates.get(&tag) {
            held.entry((tag, None))
                .or_insert_with(|| (id.clone(), "name"));
        }
    }
    let mut result = Vec::new();
    for ((tag, remote), (id, action)) in held {
        if deleted.contains(&tag) && (action != "delete" || !shared.contains(&tag)) {
            continue;
        }
        let requires = if remote.is_some() && !shared.contains(&tag) {
            let Some(required) = creates.get(&tag) else {
                continue;
            };
            Some(required.clone())
        } else {
            None
        };
        result.push(PausedChange {
            id,
            name: names.get(&tag).cloned().ok_or_else(invalid)?,
            feed: remote.and_then(|key| titles.get(&key).cloned()),
            action,
            requires,
        });
    }
    Ok(result)
}

pub(crate) fn resume(
    tx: &Transaction<'_>,
    account: &str,
    reviewed: &[String],
    selected: &[String],
) -> DomainResult<()> {
    let ch = channel(tx, account)?.ok_or_else(invalid)?;
    ch.check(tx)?;
    let pending = paused_changes(tx, account)?;
    let known: BTreeSet<_> = pending.iter().map(|change| &change.id).collect();
    if ch.folder.is_some()
        || known != reviewed.iter().collect()
        || selected.iter().any(|id| !known.contains(id))
        || pending.iter().any(|item| {
            selected.contains(&item.id)
                && item
                    .requires
                    .as_ref()
                    .is_some_and(|id| !selected.contains(id))
        })
    {
        return Err(invalid());
    }
    for id in selected {
        tx.execute(
            "UPDATE feed_tag_sync_events SET state='outbox'
             WHERE account_id=?1 AND device_id=?2 AND sequence=?3 AND state IN ('paused','private')",
            params![account, ch.device, id],
        )?;
    }
    tx.execute(
        "UPDATE feed_tag_sync_events SET state='private' WHERE account_id=?1 AND state='paused'",
        [account],
    )?;
    tx.execute(
        "UPDATE feed_tag_sync SET enabled=1 WHERE account_id=?1",
        [account],
    )?;
    Ok(())
}
