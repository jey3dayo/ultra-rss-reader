use super::*;

fn affected_tags(
    tx: &Transaction<'_>,
    account: &str,
    changes: &[Change],
) -> DomainResult<BTreeSet<String>> {
    let mut pending = changes
        .iter()
        .filter_map(|change| match change {
            Change::Name { tag, .. } | Change::Delete { tag } | Change::Link { tag, .. } => {
                Some(tag.clone())
            }
            Change::Merge { .. } => None,
        })
        .collect::<Vec<_>>();
    let mut neighbors = BTreeMap::<String, Vec<String>>::new();
    let mut merges = tx.prepare(
        "SELECT payload FROM feed_tag_sync_events
         WHERE account_id=?1 AND instr(payload, '\"kind\":\"merge\"')>0",
    )?;
    let rows = merges.query_map([account], |row| row.get(0))?;
    for row in rows {
        for change in decode(row?)?.changes {
            if let Change::Merge { keep, other } = change {
                neighbors
                    .entry(keep.clone())
                    .or_default()
                    .push(other.clone());
                neighbors.entry(other).or_default().push(keep);
            }
        }
    }
    let mut affected = BTreeSet::new();
    while let Some(id) = pending.pop() {
        if let Some(ids) = neighbors.remove(&id) {
            pending.extend(ids);
        }
        affected.insert(id);
    }
    Ok(affected)
}

pub(super) fn for_edits(
    tx: &Transaction<'_>,
    account: &str,
    changes: &[Change],
) -> DomainResult<BTreeSet<String>> {
    let affected = affected_tags(tx, account, changes)?;
    let ids = serde_json::to_string(&affected).map_err(|_| invalid())?;
    let mut stmt = tx.prepare(
        "SELECT clock, state IN ('shared', 'outbox'), edit.value
         FROM feed_tag_sync_events CROSS JOIN json_each(payload, '$.changes') AS edit
         WHERE account_id=?1
           AND (instr(payload, '\"kind\":\"name\"')>0 OR instr(payload, '\"kind\":\"delete\"')>0 OR instr(payload, '\"kind\":\"merge\"')>0)
           AND json_extract(edit.value, '$.kind') <> 'link'
           AND coalesce(json_extract(edit.value, '$.tag'),json_extract(edit.value, '$.keep'))
               IN (SELECT value FROM json_each(?2))
         ORDER BY clock,device_id,sequence,edit.key",
    )?;
    let mut rows = stmt.query(params![account, ids])?;
    let mut known = BTreeSet::new();
    let mut shared = Vec::new();
    while let Some(row) = rows.next()? {
        let change: Change =
            serde_json::from_str(&row.get::<_, String>(2)?).map_err(|_| invalid())?;
        match &change {
            Change::Name { tag, .. } | Change::Delete { tag } => {
                known.insert(tag.clone());
            }
            Change::Merge { other, .. } => {
                known.insert(other.clone());
            }
            Change::Link { .. } => continue,
        }
        if row.get::<_, bool>(1)? {
            shared.push((row.get(0)?, change));
        }
    }
    let mut published = Projection::replay(shared)
        .names
        .into_keys()
        .collect::<BTreeSet<_>>();
    for change in changes {
        if let Change::Name { tag, .. } = change {
            if !known.contains(tag) {
                published.insert(tag.clone());
            }
        }
    }
    Ok(published)
}
