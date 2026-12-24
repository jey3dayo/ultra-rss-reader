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
    inbox::{Assignment, Decision, Mode, Receipt, Request, VERSION},
    transfer::{Additions, TagAssignment, TagDefinition},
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
    pub(crate) site_domain: Option<String>,
}

/// Host extracted from `feeds.site_url` only; never derived from the feed URL,
/// so conversion-service hosts stay out. A stored `site_url` equal to the
/// `feeds.url` (normalized) is the `select_feed_site_url` fallback and yields
/// `None`; a distinct homepage on the same host is kept. Returns `None` for IP, localhost,
/// single-label, and internal/reserved suffix hosts. The last-label check
/// covers IANA special-use suffixes (`.alt`, `.example`, `.invalid`, `.local`,
/// `.localhost`, `.onion`, `.test`, `.home.arpa`) and, conservatively,
/// common internal suffixes (`.localdomain`, `.i2p`, `.svc`, `.consul`,
/// `.corp`, `.lan`, `.intranet`, `.internal`, `.private`, `.home`).
/// Syntax alone cannot distinguish split-horizon/private DNS under a normal
/// TLD, so this is a best-effort filter, not a public-host guarantee.
fn site_domain(site_url: Option<String>, feed_url: Option<String>) -> Option<String> {
    let url = reqwest::Url::parse(&site_url?).ok()?;
    // Suppress the `select_feed_site_url` fallback, where the stored site_url
    // is exactly the feed URL. Compare normalized URLs, not hosts: a distinct
    // homepage on the same host is legitimate publisher metadata.
    if let Some(feed) = feed_url.and_then(|f| reqwest::Url::parse(&f).ok()) {
        if url == feed {
            return None;
        }
    }
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.host_str()?;
    let host = host.trim_end_matches('.');
    if host.parse::<std::net::IpAddr>().is_ok() {
        return None;
    }
    let labels: Vec<&str> = host.split('.').collect();
    // IANA special-use names and their subdomains, e.g. `example.com`,
    // `www.example.com`, `example.net`, `example.org`.
    if labels.len() >= 2
        && matches!(
            (&labels[..labels.len() - 2], &labels[labels.len() - 2..]),
            (_, ["example", "com" | "net" | "org"])
        )
    {
        return None;
    }
    if labels.len() < 2
        || host == "home.arpa"
        || host.ends_with(".home.arpa")
        || matches!(
            labels.last(),
            Some(
                &"alt"
                    | &"example"
                    | &"invalid"
                    | &"local"
                    | &"localhost"
                    | &"onion"
                    | &"test"
                    | &"localdomain"
                    | &"i2p"
                    | &"svc"
                    | &"consul"
                    | &"corp"
                    | &"lan"
                    | &"intranet"
                    | &"internal"
                    | &"private"
                    | &"home"
            )
        )
    {
        return None;
    }
    Some(host.to_owned())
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
        "SELECT feeds.id, feeds.title, folders.name, feeds.site_url, feeds.url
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
                site_domain: site_domain(
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                ),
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

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
pub(crate) fn local_catalog_snapshot(
    conn: &Connection,
    account: &str,
) -> DomainResult<CatalogSnapshot> {
    let mut assignments = BTreeMap::<String, Vec<String>>::new();
    let tags = SqliteFeedTagRepository::new(conn, account)?
        .list()?
        .into_iter()
        .map(|tag| {
            for feed in tag.feed_ids {
                assignments.entry(feed).or_default().push(tag.id.clone());
            }
            TagDefinition {
                id: tag.id,
                name: tag.name,
            }
        })
        .collect();
    let ids = local_subscription_ids(conn, account)?;
    let mut stmt = conn.prepare(
        "SELECT feeds.id, feeds.title, folders.name, feeds.site_url, feeds.url
         FROM feeds LEFT JOIN folders
         ON folders.id=feeds.folder_id AND folders.account_id=feeds.account_id
         WHERE feeds.account_id=?1",
    )?;
    let subscriptions = stmt
        .query_map([account], |row| {
            let feed = row.get::<_, String>(0)?;
            Ok(Subscription {
                id: ids
                    .get(&feed)
                    .cloned()
                    .ok_or(rusqlite::Error::QueryReturnedNoRows)?,
                name: label(row.get(1)?),
                folder: row.get::<_, Option<String>>(2)?.map(label),
                tag_ids: assignments.remove(&feed).unwrap_or_default(),
                site_domain: site_domain(
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                ),
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(CatalogSnapshot {
        tags,
        subscriptions,
    })
}

#[cfg(any(
    all(debug_assertions, feature = "local-mcp-preview"),
    feature = "local-mcp-direct"
))]
pub(crate) fn local_subscription_ids(
    conn: &Connection,
    account: &str,
) -> DomainResult<BTreeMap<String, String>> {
    let group = super::daily::account_group(conn, account)?;
    let keys = match &group {
        Some(_) => feed_keys(conn, account)?,
        None => BTreeMap::new(),
    };
    let shared = group
        .as_ref()
        .map(|group| subscription_index(&keys, group))
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(id, entry)| entry.map(|(feed, _)| (feed, id)))
        .collect::<BTreeMap<_, _>>();
    let mut stmt = conn.prepare("SELECT id FROM feeds WHERE account_id=?1")?;
    let ids = stmt
        .query_map([account], |row| {
            let feed: String = row.get(0)?;
            let id = shared
                .get(&feed)
                .cloned()
                .unwrap_or_else(|| subscription_id(account, &feed));
            Ok((feed, id))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(ids)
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

pub(crate) struct StoredRequest {
    pub receiver: Option<String>,
    pub digest: Option<String>,
    pub receipt: Option<String>,
}

pub(crate) fn find_request(
    conn: &Connection,
    account: &str,
    request_id: &str,
) -> DomainResult<Option<StoredRequest>> {
    Ok(conn
        .query_row(
            "SELECT receiver_id, request_digest, receipt FROM feed_tag_inbox_requests
             WHERE account_id=?1 AND request_id=?2",
            params![account, request_id],
            |row| {
                Ok(StoredRequest {
                    receiver: row.get(0)?,
                    digest: row.get(1)?,
                    receipt: row.get(2)?,
                })
            },
        )
        .optional()?)
}

pub(crate) fn record_request(
    tx: &Transaction<'_>,
    account: &str,
    receiver_id: &str,
    request_id: &str,
    digest: &str,
    receipt: &str,
) -> DomainResult<()> {
    tx.execute(
        "INSERT INTO feed_tag_inbox_requests(account_id,receiver_id,request_id,request_digest,receipt)
         VALUES(?1,?2,?3,?4,?5)",
        params![account, receiver_id, request_id, digest, receipt],
    )?;
    Ok(())
}

pub(crate) fn process(
    tx: &Transaction<'_>,
    channel: &Channel,
    receiver_id: &str,
    request_id: &str,
    bytes: &[u8],
) -> DomainResult<Option<Processed>> {
    channel.check(tx)?;
    if request_id.starts_with("mcp:")
        || channel.folder.is_none()
        || receiver(tx, &channel.account)?.as_deref() != Some(receiver_id)
    {
        return Err(invalid());
    }
    let digest = hex::encode(Sha256::digest(bytes));
    if let Some(previous) = find_request(tx, &channel.account, request_id)? {
        let receipt = if previous.receiver.as_deref() != Some(receiver_id) {
            encode(&Receipt::new(request_id, receiver_id, Decision::Invalid))?
        } else if previous.digest.as_deref() != Some(digest.as_str()) {
            return Ok(None);
        } else {
            previous.receipt.ok_or_else(invalid)?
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
    record_request(
        tx,
        &channel.account,
        receiver_id,
        request_id,
        &digest,
        &receipt,
    )?;
    Ok(Some(Processed { receipt, changed }))
}

fn unavailable_tag_targets(
    conn: &Connection,
    account: &str,
    shared: &BTreeMap<String, String>,
    tags: &[TagDefinition],
    assignments: &[Assignment],
) -> DomainResult<bool> {
    let retired = retired_ids(conn, account)?;
    let local = SqliteFeedTagRepository::new(conn, account)?.list()?;
    let by_id: BTreeMap<_, _> = local
        .iter()
        .map(|tag| (tag.id.as_str(), tag.name.as_str()))
        .collect();
    let targets = tags
        .iter()
        .map(|tag| &tag.id)
        .chain(assignments.iter().map(|assignment| &assignment.tag_id));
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
    Ok(tags
        .iter()
        .any(|tag| local_labels.contains(&tag.name.to_ascii_lowercase())))
}

fn apply_request(
    tx: &Transaction<'_>,
    channel: &Channel,
    request: Request,
    receipt: &mut Receipt,
) -> DomainResult<()> {
    let Some(plan) = plan_additions(tx, channel, &request.tags, &request.assignments, receipt)?
    else {
        return Ok(());
    };
    let saved = if request.mode == Mode::Apply {
        receipt.status = Decision::Applied;
        apply_additions(tx, &channel.account, &plan.tags, &plan.links)?
    } else {
        receipt.status = Decision::Preview;
        plan
    };
    receipt.tags_added = saved.tags.len();
    receipt.assignments_added = saved.links.len();
    Ok(())
}

pub(crate) fn plan_additions(
    conn: &Connection,
    channel: &Channel,
    definitions: &[TagDefinition],
    assignments: &[Assignment],
    receipt: &mut Receipt,
) -> DomainResult<Option<Additions>> {
    let account = &channel.account;
    let view = shared_projection(conn, account)?;
    if unavailable_tag_targets(conn, account, &view.names, definitions, assignments)? {
        receipt.status = Decision::Unavailable;
        return Ok(None);
    }
    let mut tags = view.names;
    let names: BTreeSet<_> = tags
        .values()
        .map(|name| name.to_ascii_lowercase())
        .collect();

    let mut added_tags = Vec::new();
    for tag in definitions {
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

    let feeds = feed_keys(conn, account)?;
    let by_key = subscription_index(&feeds, &channel.group);
    let mut linked = conn
        .prepare("SELECT 1 FROM feed_tag_links WHERE account_id=?1 AND feed_id=?2 AND tag_id=?3")?;
    let mut added_links = Vec::new();
    for item in assignments {
        let local = by_key.get(item.subscription_id.as_str()).copied().flatten();
        if local.is_none() {
            receipt
                .unknown_subscription_ids
                .insert(item.subscription_id.clone());
        }
        let known_tag = tags.contains_key(item.tag_id.as_str());
        if !known_tag && !receipt.conflicting_tag_ids.contains(&item.tag_id) {
            receipt.unknown_tag_ids.insert(item.tag_id.clone());
        }
        if let (Some((feed_id, remote)), true) = (local, known_tag) {
            let assigned = view.links.get(&(item.tag_id.clone(), remote.clone())) == Some(&true);
            if assigned != linked.exists(params![account, feed_id, item.tag_id])? {
                receipt.status = Decision::Unavailable;
                return Ok(None);
            }
            if !assigned {
                added_links.push(TagAssignment {
                    tag_id: item.tag_id.clone(),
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
        return Ok(None);
    }
    Ok(Some(Additions {
        tags: added_tags,
        links: added_links,
    }))
}
