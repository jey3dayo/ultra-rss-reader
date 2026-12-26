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

type HeldAction = (String, &'static str);

#[derive(Default)]
struct PausedState {
    names: BTreeMap<String, String>,
    shared: BTreeSet<String>,
    held: BTreeMap<(String, Option<String>), HeldAction>,
    deleted: BTreeSet<String>,
    creates: BTreeMap<String, String>,
}

impl PausedState {
    fn record_name(
        &mut self,
        state: &str,
        sequence: i64,
        tag: String,
        name: String,
    ) -> (String, Option<String>, &'static str) {
        self.names.insert(tag.clone(), name);
        match state {
            "outbox" | "shared" => {
                self.shared.insert(tag.clone());
            }
            "paused" | "private" => {
                self.creates.insert(tag.clone(), sequence.to_string());
            }
            _ => {}
        }
        (tag, None, "name")
    }

    fn record_delete(&mut self, tag: String) -> (String, Option<String>, &'static str) {
        self.deleted.insert(tag.clone());
        (tag, None, "delete")
    }

    fn record(&mut self, state: &str, sequence: i64, edit: Change) {
        let (tag, remote, action) = match edit {
            Change::Name { tag, name } => self.record_name(state, sequence, tag, name),
            Change::Delete { tag } => self.record_delete(tag),
            Change::Link {
                tag,
                remote,
                assigned,
            } => (tag, Some(remote), if assigned { "add" } else { "remove" }),
            Change::Merge { .. } => return,
        };
        if state == "paused" {
            self.held
                .insert((tag, remote), (sequence.to_string(), action));
        }
    }
}

fn load_titles(conn: &Connection, account: &str) -> DomainResult<BTreeMap<String, String>> {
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
    Ok(titles)
}

fn load_state(conn: &Connection, account: &str) -> DomainResult<PausedState> {
    let mut stmt = conn.prepare(
        "SELECT state,payload FROM feed_tag_sync_events
         WHERE account_id=?1 ORDER BY clock,device_id,sequence",
    )?;
    let mut state = PausedState::default();
    let mut rows = stmt.query([account])?;
    while let Some(row) = rows.next()? {
        let kind: String = row.get(0)?;
        let op = decode(row.get(1)?)?;
        for edit in op.changes {
            state.record(&kind, op.sequence, edit);
        }
    }
    Ok(state)
}

fn add_required_creates(state: &mut PausedState) {
    let prerequisites: BTreeSet<_> = state
        .held
        .keys()
        .filter(|(tag, remote)| {
            remote.is_some() && !state.shared.contains(tag) && !state.deleted.contains(tag)
        })
        .map(|(tag, _)| tag.clone())
        .collect();
    for tag in prerequisites {
        if let Some(id) = state.creates.get(&tag) {
            state
                .held
                .entry((tag, None))
                .or_insert_with(|| (id.clone(), "name"));
        }
    }
}

fn build_change(
    state: &PausedState,
    titles: &BTreeMap<String, String>,
    (tag, remote): (String, Option<String>),
    (id, action): HeldAction,
) -> DomainResult<Option<PausedChange>> {
    if state.deleted.contains(&tag) && (action != "delete" || !state.shared.contains(&tag)) {
        return Ok(None);
    }
    let requires = if remote.is_some() && !state.shared.contains(&tag) {
        let Some(required) = state.creates.get(&tag) else {
            return Ok(None);
        };
        Some(required.clone())
    } else {
        None
    };
    Ok(Some(PausedChange {
        id,
        name: state.names.get(&tag).cloned().ok_or_else(invalid)?,
        feed: remote.and_then(|key| titles.get(&key).cloned()),
        action,
        requires,
    }))
}

pub(crate) fn paused_changes(conn: &Connection, account: &str) -> DomainResult<Vec<PausedChange>> {
    let titles = load_titles(conn, account)?;
    let mut state = load_state(conn, account)?;
    add_required_creates(&mut state);
    let held = std::mem::take(&mut state.held);
    let mut result = Vec::new();
    for (key, action) in held {
        if let Some(change) = build_change(&state, &titles, key, action)? {
            result.push(change);
        }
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
