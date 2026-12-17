use std::collections::{BTreeMap, BTreeSet};

use icu_properties::{props::GeneralCategory, CodePointMapData};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use super::{
    daily::{feed_keys, projection, retired_ids, shared_projection, Channel},
    transfer::apply_additions,
    SqliteFeedTagRepository,
};
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed_tag::{
    inbox::{Decision, Mode, Receipt, Request, VERSION},
    transfer::{TagAssignment, TagDefinition},
};

#[cfg(test)]
mod tests;

fn invalid() -> DomainError {
    DomainError::Validation("Invalid subscription tag inbox".into())
}

pub(crate) fn receiver(conn: &Connection, account: &str) -> DomainResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT receiver_id FROM feed_tag_inbox WHERE account_id=?1",
            [account],
            |row| row.get(0),
        )
        .optional()?)
}

pub(crate) fn configure(
    tx: &Transaction<'_>,
    channel: &Channel,
    enabled: bool,
) -> DomainResult<()> {
    if enabled {
        channel.check(tx)?;
        if channel.folder.is_none() {
            return Err(invalid());
        }
        tx.execute(
            "INSERT INTO feed_tag_inbox(account_id,receiver_id) VALUES(?1,?2)
             ON CONFLICT(account_id) DO NOTHING",
            params![channel.account, Uuid::new_v4().to_string()],
        )?;
    } else {
        tx.execute(
            "DELETE FROM feed_tag_inbox WHERE account_id=?1",
            [&channel.account],
        )?;
    }
    Ok(())
}

pub(crate) fn held_for_private(conn: &Connection, account: &str) -> DomainResult<bool> {
    let has_private = conn.query_row(
        "SELECT EXISTS(
             SELECT 1 FROM feed_tag_sync_events WHERE account_id=?1 AND state IN ('paused','private')
         )",
        [account],
        |row| row.get::<_, bool>(0),
    )?;
    if !has_private {
        return Ok(false);
    }
    let local = projection(conn, account)?;
    let shared = shared_projection(conn, account)?;
    Ok(local.names != shared.names
        || local.links != shared.links
        || local.removed != shared.removed
        || local.aliases != shared.aliases)
}

#[derive(Serialize)]
pub(crate) struct Catalog {
    version: u8,
    receiver_id: String,
    #[serde(flatten)]
    snapshot: CatalogSnapshot,
}

#[derive(Serialize)]
pub(crate) struct CatalogSnapshot {
    pub(crate) tags: Vec<TagDefinition>,
    pub(crate) subscriptions: Vec<Subscription>,
}

#[derive(Serialize)]
pub(crate) struct Subscription {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) folder: Option<String>,
    pub(crate) tag_ids: Vec<String>,
}

fn subscription_id(group: &str, remote: &str) -> String {
    hex::encode(Sha256::digest(format!(
        "urr:feed-tag-inbox:v1:{group}\0{remote}"
    )))
}

fn subscription_index<'a>(
    keys: &'a BTreeMap<String, String>,
    group: &str,
) -> BTreeMap<String, Option<(&'a String, &'a String)>> {
    let mut by_key: BTreeMap<String, Option<(&String, &String)>> = BTreeMap::new();
    for (local, opaque) in keys {
        by_key
            .entry(subscription_id(group, opaque))
            .and_modify(|id| *id = None)
            .or_insert(Some((local, opaque)));
    }
    by_key
}

fn label(mut text: String) -> String {
    let categories = CodePointMapData::<GeneralCategory>::new();
    text.retain(|ch| {
        !matches!(
            categories.get(ch),
            GeneralCategory::Control | GeneralCategory::Format
        )
    });
    if text.contains("://") {
        return String::new();
    }
    text.chars().take(512).collect()
}

pub(crate) fn catalog(
    conn: &Connection,
    channel: &Channel,
    receiver: &str,
) -> DomainResult<Catalog> {
    Ok(Catalog {
        version: VERSION,
        receiver_id: receiver.to_owned(),
        snapshot: catalog_snapshot(conn, channel)?,
    })
}

pub(crate) fn catalog_snapshot(
    conn: &Connection,
    channel: &Channel,
) -> DomainResult<CatalogSnapshot> {
    let keys = feed_keys(conn, &channel.account)?;
    let index = subscription_index(&keys, &channel.group);
    let view = shared_projection(conn, &channel.account)?;
    let mut feed_tags = BTreeMap::<&str, Vec<String>>::new();
    for ((tag, remote), assigned) in &view.links {
        if *assigned && view.names.contains_key(tag) {
            feed_tags.entry(remote).or_default().push(tag.clone());
        }
    }
    let mut stmt = conn.prepare(
        "SELECT feeds.id, feeds.title, folders.name
         FROM feeds LEFT JOIN folders
         ON folders.id=feeds.folder_id AND folders.account_id=feeds.account_id
         WHERE feeds.account_id=?1 ORDER BY feeds.id",
    )?;
    let mut rows = stmt.query([&channel.account])?;
    let mut subscriptions = Vec::new();
    while let Some(row) = rows.next()? {
        let local: String = row.get(0)?;
        if let Some(id) = keys.get(&local) {
            let key = subscription_id(&channel.group, id);
            if !matches!(index.get(&key), Some(Some(_))) {
                continue;
            }
            subscriptions.push(Subscription {
                id: key,
                name: label(row.get(1)?),
                folder: row.get::<_, Option<String>>(2)?.map(label),
                tag_ids: feed_tags.remove(id.as_str()).unwrap_or_default(),
            });
        }
    }
    Ok(CatalogSnapshot {
        tags: view
            .names
            .into_iter()
            .map(|(id, name)| TagDefinition { id, name })
            .collect(),
        subscriptions,
    })
}

pub(crate) struct Processed {
    pub receipt: String,
    pub changed: bool,
}

fn encode(receipt: &Receipt) -> DomainResult<String> {
    if receipt.status == Decision::Unavailable {
        return serde_json::to_string(&serde_json::json!({
            "version": VERSION,
            "receiver_id": receipt.receiver_id,
            "request_id": receipt.request_id,
            "status": Decision::Unavailable,
        }))
        .map_err(|_| invalid());
    }
    serde_json::to_string(receipt).map_err(|_| invalid())
}

pub(crate) fn process(
    tx: &Transaction<'_>,
    channel: &Channel,
    receiver_id: &str,
    request_id: &str,
    bytes: &[u8],
) -> DomainResult<Option<Processed>> {
    channel.check(tx)?;
    if channel.folder.is_none() || receiver(tx, &channel.account)?.as_deref() != Some(receiver_id) {
        return Err(invalid());
    }
    let digest = hex::encode(Sha256::digest(bytes));
    let previous = tx
        .query_row(
            "SELECT receiver_id, request_digest, receipt FROM feed_tag_inbox_requests
             WHERE account_id=?1 AND request_id=?2",
            params![channel.account, request_id],
            |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                ))
            },
        )
        .optional()?;
    if let Some((destination, recorded, receipt)) = previous {
        let receipt = if destination.as_deref() != Some(receiver_id) {
            encode(&Receipt::new(request_id, receiver_id, Decision::Invalid))?
        } else if recorded.as_deref() != Some(digest.as_str()) {
            return Ok(None);
        } else {
            receipt.ok_or_else(invalid)?
        };
        return Ok(Some(Processed {
            receipt,
            changed: false,
        }));
    }

    let mut receipt = Receipt::new(request_id, receiver_id, Decision::Invalid);
    if held_for_private(tx, &channel.account)? {
        receipt.status = Decision::Unavailable;
    } else if let Some(request) = Request::parse(bytes, request_id, receiver_id) {
        apply_request(tx, channel, request, &mut receipt)?;
    }
    let changed = receipt.status == Decision::Applied
        && (receipt.tags_added > 0 || receipt.assignments_added > 0);
    let receipt = encode(&receipt)?;
    tx.execute(
        "INSERT INTO feed_tag_inbox_requests(account_id,receiver_id,request_id,request_digest,receipt)
         VALUES(?1,?2,?3,?4,?5)",
        params![channel.account, receiver_id, request_id, digest, receipt],
    )?;
    Ok(Some(Processed { receipt, changed }))
}

fn unavailable_tag_targets(
    tx: &Transaction<'_>,
    account: &str,
    shared: &BTreeMap<String, String>,
    request: &Request,
) -> DomainResult<bool> {
    let retired = retired_ids(tx, account)?;
    let local = SqliteFeedTagRepository::new(tx, account)?.list()?;
    let by_id: BTreeMap<_, _> = local
        .iter()
        .map(|tag| (tag.id.as_str(), tag.name.as_str()))
        .collect();
    let targets = request.tags.iter().map(|tag| &tag.id).chain(
        request
            .assignments
            .iter()
            .map(|assignment| &assignment.tag_id),
    );
    for id in targets {
        if retired.contains(id)
            || shared.get(id).map(String::as_str) != by_id.get(id.as_str()).copied()
        {
            return Ok(true);
        }
    }
    let local_labels: BTreeSet<_> = local
        .iter()
        .filter(|tag| shared.get(&tag.id) != Some(&tag.name))
        .map(|tag| tag.name.to_ascii_lowercase())
        .collect();
    Ok(request
        .tags
        .iter()
        .any(|tag| local_labels.contains(&tag.name.to_ascii_lowercase())))
}

fn apply_request(
    tx: &Transaction<'_>,
    channel: &Channel,
    request: Request,
    receipt: &mut Receipt,
) -> DomainResult<()> {
    let account = &channel.account;
    let view = shared_projection(tx, account)?;
    if unavailable_tag_targets(tx, account, &view.names, &request)? {
        receipt.status = Decision::Unavailable;
        return Ok(());
    }
    let mut tags = view.names;
    let names: BTreeSet<_> = tags
        .values()
        .map(|name| name.to_ascii_lowercase())
        .collect();

    let mut added_tags = Vec::new();
    for tag in &request.tags {
        if let Some(current) = tags.get(tag.id.as_str()) {
            if current != &tag.name {
                receipt.conflicting_tag_ids.insert(tag.id.clone());
            }
        } else if names.contains(&tag.name.to_ascii_lowercase()) {
            receipt.conflicting_tag_ids.insert(tag.id.clone());
        } else {
            tags.insert(tag.id.clone(), tag.name.clone());
            added_tags.push(tag.clone());
        }
    }

    let feeds = feed_keys(tx, account)?;
    let by_key = subscription_index(&feeds, &channel.group);
    let mut linked = tx
        .prepare("SELECT 1 FROM feed_tag_links WHERE account_id=?1 AND feed_id=?2 AND tag_id=?3")?;
    let mut added_links = Vec::new();
    for item in request.assignments {
        let local = by_key.get(item.subscription_id.as_str()).copied().flatten();
        if local.is_none() {
            receipt
                .unknown_subscription_ids
                .insert(item.subscription_id);
        }
        let known_tag = tags.contains_key(item.tag_id.as_str());
        if !known_tag && !receipt.conflicting_tag_ids.contains(&item.tag_id) {
            receipt.unknown_tag_ids.insert(item.tag_id.clone());
        }
        if let (Some((feed_id, remote)), true) = (local, known_tag) {
            let assigned = view.links.get(&(item.tag_id.clone(), remote.clone())) == Some(&true);
            if assigned != linked.exists(params![account, feed_id, item.tag_id])? {
                receipt.status = Decision::Unavailable;
                return Ok(());
            }
            if !assigned {
                added_links.push(TagAssignment {
                    tag_id: item.tag_id,
                    feed_id: feed_id.clone(),
                });
            }
        }
    }

    if !receipt.conflicting_tag_ids.is_empty()
        || !receipt.unknown_subscription_ids.is_empty()
        || !receipt.unknown_tag_ids.is_empty()
    {
        receipt.status = Decision::Blocked;
    } else if request.mode == Mode::Apply {
        let saved = apply_additions(tx, account, &added_tags, &added_links)?;
        receipt.tags_added = saved.tags.len();
        receipt.assignments_added = saved.links.len();
        receipt.status = Decision::Applied;
    } else {
        receipt.tags_added = added_tags.len();
        receipt.assignments_added = added_links.len();
        receipt.status = Decision::Preview;
    }
    Ok(())
}
