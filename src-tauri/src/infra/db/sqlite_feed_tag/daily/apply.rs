use std::collections::BTreeSet;

use serde::Serialize;

use super::*;

#[derive(Debug, Default, Serialize)]
pub(crate) struct Report {
    #[serde(skip)]
    pub changed: bool,
    pub conflicts: Vec<Conflict>,
    pub local_conflicts: Vec<String>,
    pub unmatched: usize,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Conflict {
    pub name: String,
    pub first: String,
    pub second: String,
}

fn conflicts(view: &Projection) -> Vec<Conflict> {
    let mut ids = BTreeMap::new();
    let mut pending = Vec::new();
    for (id, name) in &view.names {
        let first = ids.entry(name.to_ascii_lowercase()).or_insert(id);
        if *first != id {
            pending.push(Conflict {
                name: name.clone(),
                first: (*first).clone(),
                second: id.clone(),
            });
        }
    }
    pending
}

pub(crate) fn split_conflicts(
    conn: &Connection,
    account: &str,
    visible: &[Conflict],
) -> DomainResult<(Vec<Conflict>, Vec<String>)> {
    if visible.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    let shared = conflicts(&shared_projection(conn, account)?);
    let mut mergeable = Vec::new();
    let mut local = BTreeSet::new();
    for pair in visible {
        if shared.contains(pair) {
            mergeable.push(pair.clone());
        } else {
            let name = pair
                .name
                .trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
            if !name.is_empty() {
                local.insert(name.to_string());
            }
        }
    }
    Ok((mergeable, local.into_iter().collect()))
}

pub(crate) fn inspect(conn: &Connection, account: &str) -> DomainResult<Report> {
    let view = projection(conn, account)?;
    let (conflicts, local_conflicts) = split_conflicts(conn, account, &conflicts(&view))?;
    let keys: BTreeSet<_> = feed_keys(conn, account)?.into_values().collect();
    Ok(Report {
        changed: false,
        conflicts,
        local_conflicts,
        unmatched: view
            .links
            .iter()
            .filter(|((_, remote), assigned)| **assigned && !keys.contains(remote))
            .count(),
    })
}

pub(crate) fn confirm_merge(
    tx: &Transaction<'_>,
    account: &str,
    first: String,
    second: String,
    name: String,
) -> DomainResult<Report> {
    let ch = channel(tx, account)?.ok_or_else(invalid)?;
    ch.check(tx)?;
    let selected = Conflict {
        name,
        first,
        second,
    };
    if ch.folder.is_none()
        || !conflicts(&projection(tx, account)?).contains(&selected)
        || !conflicts(&shared_projection(tx, account)?).contains(&selected)
    {
        return Err(invalid());
    }
    let change = Change::Merge {
        keep: selected.first,
        other: selected.second,
    };
    enqueue(tx, &ch, vec![change], false, false)?;
    apply(tx, account, projection(tx, account)?)
}

pub(crate) fn reconcile(
    tx: &Transaction<'_>,
    ch: &Channel,
    received: &[Operation],
    written: &[Operation],
) -> DomainResult<Report> {
    ch.check(tx)?;
    if ch.folder.is_none() {
        return Err(invalid());
    }
    for op in received {
        store(tx, ch, op, "shared")?;
    }
    acknowledge(tx, ch, written)?;
    apply(tx, &ch.account, projection(tx, &ch.account)?)
}

pub(crate) fn acknowledge(
    tx: &Transaction<'_>,
    ch: &Channel,
    written: &[Operation],
) -> DomainResult<()> {
    ch.check(tx)?;
    for op in written {
        tx.execute(
            "UPDATE feed_tag_sync_events SET state='shared'
             WHERE account_id=?1 AND device_id=?2 AND sequence=?3 AND state='outbox' AND payload=?4",
            params![ch.account, op.device, op.sequence, encode(op)?],
        )?;
    }
    Ok(())
}

fn held_tags(
    tx: &Connection,
    account: &str,
    view: &Projection,
    visible_conflicts: &[Conflict],
) -> DomainResult<BTreeSet<String>> {
    let mut pending: BTreeSet<_> = visible_conflicts
        .iter()
        .flat_map(|pair| [pair.first.clone(), pair.second.clone()])
        .collect();
    let mut stmt = tx.prepare("SELECT id,normalized_name FROM feed_tags WHERE account_id=?1")?;
    let current = stmt
        .query_map([account], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    loop {
        let reserved: BTreeSet<_> = current
            .iter()
            .filter(|(id, _)| {
                !view.removed.contains(id)
                    && (pending.contains(id)
                        || view.aliases.get(id).map_or_else(
                            || !view.names.contains_key(id),
                            |target| pending.contains(target),
                        ))
            })
            .map(|(_, name)| name.as_str())
            .collect();
        let count = pending.len();
        pending.extend(
            view.names
                .iter()
                .filter(|(_, name)| reserved.contains(name.to_ascii_lowercase().as_str()))
                .map(|(id, _)| id.clone()),
        );
        if pending.len() == count {
            return Ok(pending);
        }
    }
}

pub(crate) fn needs_apply(conn: &Connection, account: &str) -> DomainResult<bool> {
    let view = projection(conn, account)?;
    let pending = held_tags(conn, account, &view, &conflicts(&view))?;
    let current: BTreeMap<_, _> = SqliteFeedTagRepository::new(conn, account)?
        .list()?
        .into_iter()
        .map(|tag| (tag.id.clone(), tag))
        .collect();
    if view.removed.iter().any(|id| current.contains_key(id))
        || view
            .aliases
            .iter()
            .any(|(old, keep)| !pending.contains(keep) && current.contains_key(old))
        || view.names.iter().any(|(id, name)| {
            !pending.contains(id) && current.get(id).is_none_or(|tag| &tag.name != name)
        })
    {
        return Ok(true);
    }
    let by_remote: BTreeMap<_, _> = feed_keys(conn, account)?
        .into_iter()
        .map(|(local, remote)| (remote, local))
        .collect();
    Ok(view.links.iter().any(|((id, remote), assigned)| {
        !pending.contains(id)
            && by_remote.get(remote).is_some_and(|feed| {
                current
                    .get(id)
                    .is_some_and(|tag| tag.feed_ids.binary_search(feed).is_ok())
                    != *assigned
            })
    }))
}

fn apply(tx: &Transaction<'_>, account: &str, view: Projection) -> DomainResult<Report> {
    let before = tx.total_changes();
    let visible_conflicts = conflicts(&view);
    let (conflicts, local_conflicts) = split_conflicts(tx, account, &visible_conflicts)?;
    let mut report = Report {
        changed: false,
        conflicts,
        local_conflicts,
        unmatched: 0,
    };
    let pending = held_tags(tx, account, &view, &visible_conflicts)?;
    let retained = retire_aliases(tx, account, &view, &pending)?;
    remove_tags(tx, account, &view.removed)?;
    write_names(tx, account, &view.names, &pending)?;
    restore_retained(tx, account, &view.names, retained)?;
    apply_links(tx, account, view.links, &pending, &mut report)?;
    report.changed = tx.total_changes() != before;
    Ok(report)
}

fn retire_aliases(
    tx: &Transaction<'_>,
    account: &str,
    view: &Projection,
    pending: &BTreeSet<String>,
) -> DomainResult<Vec<(String, String)>> {
    let mut retained: Vec<(String, String)> = Vec::new();
    for (old, keep) in &view.aliases {
        if !pending.contains(keep) {
            let mut stmt =
                tx.prepare("SELECT feed_id FROM feed_tag_links WHERE account_id=?1 AND tag_id=?2")?;
            for row in stmt.query_map(params![account, old], |row| row.get(0))? {
                retained.push((keep.clone(), row?));
            }
            tx.execute(
                "DELETE FROM feed_tags WHERE account_id=?1 AND id=?2",
                params![account, old],
            )?;
        }
    }
    Ok(retained)
}

fn remove_tags(
    tx: &Transaction<'_>,
    account: &str,
    removed: &BTreeSet<String>,
) -> DomainResult<()> {
    for id in removed {
        tx.execute(
            "DELETE FROM feed_tags WHERE account_id=?1 AND id=?2",
            params![account, id],
        )?;
    }
    Ok(())
}

fn write_names(
    tx: &Transaction<'_>,
    account: &str,
    names: &BTreeMap<String, String>,
    pending: &BTreeSet<String>,
) -> DomainResult<()> {
    for (id, name) in names {
        if !pending.contains(id) {
            tx.execute(
                "UPDATE feed_tags SET name=?4 WHERE account_id=?1 AND id=?2 AND name<>?3",
                params![account, id, name, Uuid::new_v4().to_string()],
            )?;
        }
    }
    for (id, name) in names {
        if !pending.contains(id) {
            tx.execute(
                "INSERT INTO feed_tags (account_id,id,name) VALUES (?1,?2,?3)
                 ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name WHERE name<>excluded.name",
                params![account, id, name],
            )?;
        }
    }
    Ok(())
}

fn restore_retained(
    tx: &Transaction<'_>,
    account: &str,
    names: &BTreeMap<String, String>,
    retained: Vec<(String, String)>,
) -> DomainResult<()> {
    for (keep, feed) in retained {
        if names.contains_key(&keep) {
            assign(tx, account, &keep, &feed, true)?;
        }
    }
    Ok(())
}

fn apply_links(
    tx: &Transaction<'_>,
    account: &str,
    links: BTreeMap<(String, String), bool>,
    pending: &BTreeSet<String>,
    report: &mut Report,
) -> DomainResult<()> {
    let by_remote: BTreeMap<_, _> = feed_keys(tx, account)?
        .into_iter()
        .map(|(local, remote)| (remote, local))
        .collect();
    for ((id, remote), assigned) in links {
        if pending.contains(&id) {
            continue;
        }
        if let Some(feed) = by_remote.get(&remote) {
            assign(tx, account, &id, feed, assigned)?;
        } else if assigned {
            report.unmatched += 1;
        }
    }
    Ok(())
}

fn assign(
    tx: &Transaction<'_>,
    account: &str,
    tag: &str,
    feed: &str,
    assigned: bool,
) -> DomainResult<()> {
    let sql = if assigned {
        "INSERT INTO feed_tag_links (account_id,tag_id,feed_id) VALUES (?1,?2,?3)
         ON CONFLICT(account_id,feed_id,tag_id) DO NOTHING"
    } else {
        "DELETE FROM feed_tag_links WHERE account_id=?1 AND tag_id=?2 AND feed_id=?3"
    };
    tx.execute(sql, params![account, tag, feed])?;
    Ok(())
}
