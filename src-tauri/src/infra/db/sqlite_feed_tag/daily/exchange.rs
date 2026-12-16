use super::*;

pub(crate) fn disconnect(tx: &Transaction<'_>, account: &str) -> DomainResult<()> {
    tx.execute("DELETE FROM feed_tag_sync WHERE account_id=?1", [account])?;
    Ok(())
}

pub(crate) fn change_folder(tx: &Transaction<'_>, account: &str, folder: &str) -> DomainResult<()> {
    let ch = channel(tx, account)?.ok_or_else(invalid)?;
    ch.check(tx)?;
    if tx.execute(
        "UPDATE feed_tag_sync SET folder=?2 WHERE account_id=?1 AND folder<>?2",
        params![account, folder],
    )? != 0
    {
        tx.execute(
            "UPDATE feed_tag_sync_events SET state='outbox' WHERE account_id=?1 AND state='shared'",
            [account],
        )?;
    }
    Ok(())
}

fn seed_shared(tx: &Transaction<'_>, ch: &Channel) -> DomainResult<()> {
    let view = shared_projection(tx, &ch.account)?;
    let names = view
        .names
        .into_iter()
        .map(|(tag, name)| Change::Name { tag, name });
    let links = view
        .links
        .into_iter()
        .filter_map(|((tag, remote), assigned)| {
            assigned.then_some(Change::Link {
                tag,
                remote,
                assigned,
            })
        });
    enqueue(tx, ch, names.chain(links).collect(), true, false)
}

pub(crate) fn unseen(
    conn: &Connection,
    ch: &Channel,
    ops: Vec<Operation>,
) -> DomainResult<Vec<Operation>> {
    ch.check(conn)?;
    let mut stmt = conn.prepare(
        "SELECT payload FROM feed_tag_sync_events
         WHERE account_id=?1 AND device_id=?2 AND sequence=?3 AND state IN ('shared','outbox')",
    )?;
    let mut incoming = Vec::new();
    for op in ops {
        let known: Option<String> = stmt
            .query_row(params![ch.account, op.device, op.sequence], |row| {
                row.get(0)
            })
            .optional()?;
        if known.as_deref() != Some(encode(&op)?.as_str()) {
            incoming.push(op);
        }
    }
    Ok(incoming)
}

fn rotate(tx: &Transaction<'_>, ch: &Channel, collisions: &BTreeSet<i64>) -> DomainResult<Channel> {
    let next = Channel {
        device: Uuid::new_v4().to_string(),
        ..ch.clone()
    };
    tx.execute(
        "UPDATE feed_tag_sync SET device_id=?2 WHERE account_id=?1",
        params![ch.account, next.device],
    )?;
    let mut stmt = tx.prepare(
        "SELECT sequence,payload,state FROM feed_tag_sync_events WHERE account_id=?1 AND device_id=?2")?;
    let mut rows = stmt.query(params![ch.account, ch.device])?;
    let mut moved = Vec::new();
    while let Some(row) = rows.next()? {
        let state: String = row.get(2)?;
        if state != "shared" || collisions.contains(&row.get::<_, i64>(0)?) {
            moved.push((decode(row.get(1)?)?, state));
        }
    }
    drop(rows);
    for (mut op, state) in moved {
        op.device.clone_from(&next.device);
        let state = if state == "shared" {
            "outbox"
        } else {
            state.as_str()
        };
        tx.execute(
            "UPDATE feed_tag_sync_events SET device_id=?4,payload=?5,state=?6
             WHERE account_id=?1 AND device_id=?2 AND sequence=?3",
            params![
                ch.account,
                ch.device,
                op.sequence,
                next.device,
                encode(&op)?,
                state
            ],
        )?;
    }
    Ok(next)
}

pub(crate) fn receive_batch(
    tx: &Transaction<'_>,
    ch: &Channel,
    incoming: &[Operation],
) -> DomainResult<(Channel, bool)> {
    ch.check(tx)?;
    let collisions = incoming
        .iter()
        .filter(|op| op.device == ch.device)
        .map(|op| op.sequence)
        .collect::<BTreeSet<_>>();
    let active = if collisions.is_empty() {
        ch.clone()
    } else {
        rotate(tx, ch, &collisions)?
    };
    let changed = reconcile(tx, &active, incoming, &[])?.changed;
    if active.device != ch.device {
        seed_shared(tx, &active)?;
    }
    Ok((active, changed))
}
