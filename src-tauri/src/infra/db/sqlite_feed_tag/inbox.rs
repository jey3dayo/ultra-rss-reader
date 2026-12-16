use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use super::{
    daily::{feed_keys, Channel},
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

#[derive(Serialize)]
pub(crate) struct Catalog {
    version: u8,
    receiver_id: String,
    tags: Vec<TagDefinition>,
    subscriptions: Vec<Subscription>,
}

#[derive(Serialize)]
struct Subscription {
    id: String,
    name: String,
    folder: Option<String>,
    tag_ids: Vec<String>,
}

fn subscription_id(group: &str, remote: &str) -> String {
    hex::encode(Sha256::digest(format!(
        "urr:feed-tag-inbox:v1:{group}\0{remote}"
    )))
}

fn label(text: String) -> String {
    if text.contains("://") {
        return String::new();
    }
    text.chars()
        .filter(|ch| !ch.is_control())
        .take(512)
        .collect()
}

pub(crate) fn catalog(
    conn: &Connection,
    channel: &Channel,
    receiver: &str,
) -> DomainResult<Catalog> {
    let keys = feed_keys(conn, &channel.account)?;
    let tags = SqliteFeedTagRepository::new(conn, &channel.account)?.list()?;
    let mut feed_tags = BTreeMap::<&str, Vec<String>>::new();
    for tag in &tags {
        for feed_id in &tag.feed_ids {
            feed_tags.entry(feed_id).or_default().push(tag.id.clone());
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
            subscriptions.push(Subscription {
                id: subscription_id(&channel.group, id),
                name: label(row.get(1)?),
                folder: row.get::<_, Option<String>>(2)?.map(label),
                tag_ids: feed_tags.remove(local.as_str()).unwrap_or_default(),
            });
        }
    }
    Ok(Catalog {
        version: VERSION,
        receiver_id: receiver.to_owned(),
        tags: tags
            .into_iter()
            .map(|tag| TagDefinition {
                id: tag.id,
                name: tag.name,
            })
            .collect(),
        subscriptions,
    })
}

pub(crate) struct Processed {
    pub receipt: String,
    pub changed: bool,
}

fn encode(receipt: &Receipt) -> DomainResult<String> {
    serde_json::to_string(receipt).map_err(|_| invalid())
}

pub(crate) fn process(
    tx: &Transaction<'_>,
    channel: &Channel,
    receiver_id: &str,
    request_id: &str,
    bytes: &[u8],
) -> DomainResult<Processed> {
    channel.check(tx)?;
    if channel.folder.is_none() || receiver(tx, &channel.account)?.as_deref() != Some(receiver_id) {
        return Err(invalid());
    }
    let digest = hex::encode(Sha256::digest(bytes));
    let previous = tx
        .query_row(
            "SELECT request_digest, receipt FROM feed_tag_inbox_requests
         WHERE account_id=?1 AND request_id=?2",
            params![channel.account, request_id],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?;
    if let Some((recorded, receipt)) = previous {
        if recorded != digest {
            return Err(invalid());
        }
        return Ok(Processed {
            receipt,
            changed: false,
        });
    }

    let mut receipt = Receipt::new(request_id, receiver_id, Decision::Invalid);
    if let Some(request) = Request::parse(bytes, request_id, receiver_id) {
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
    Ok(Processed { receipt, changed })
}

fn apply_request(
    tx: &Transaction<'_>,
    channel: &Channel,
    request: Request,
    receipt: &mut Receipt,
) -> DomainResult<()> {
    let account = &channel.account;
    let local_tags = SqliteFeedTagRepository::new(tx, account)?.list()?;
    let mut tags = BTreeMap::new();
    let mut names = BTreeMap::new();
    let mut links = BTreeSet::new();
    for tag in &local_tags {
        tags.insert(tag.id.as_str(), tag.name.as_str());
        names.insert(tag.name.to_ascii_lowercase(), tag.id.as_str());
        links.extend(tag.feed_ids.iter().map(|id| (tag.id.as_str(), id.as_str())));
    }

    let mut added_tags = Vec::new();
    for tag in &request.tags {
        if let Some(current) = tags.get(tag.id.as_str()) {
            if *current != tag.name.as_str() {
                receipt.conflicting_tag_ids.insert(tag.id.clone());
            }
        } else if names.contains_key(&tag.name.to_ascii_lowercase()) {
            receipt.conflicting_tag_ids.insert(tag.id.clone());
        } else {
            tags.insert(&tag.id, &tag.name);
            added_tags.push(tag.clone());
        }
    }

    let feeds = feed_keys(tx, account)?;
    let mut by_key: BTreeMap<String, Option<&String>> = BTreeMap::new();
    for (local, opaque) in &feeds {
        by_key
            .entry(subscription_id(&channel.group, opaque))
            .and_modify(|id| *id = None)
            .or_insert(Some(local));
    }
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
        if let (Some(feed_id), true) = (local, known_tag) {
            if !links.contains(&(item.tag_id.as_str(), feed_id.as_str())) {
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
