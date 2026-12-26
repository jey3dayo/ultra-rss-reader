use std::collections::BTreeMap;

#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
use icu_properties::{props::GeneralCategory, CodePointMapData};
use rusqlite::{params, Connection, OptionalExtension};
#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::daily::feed_keys;
#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
use super::SqliteFeedTagRepository;
use crate::domain::error::DomainResult;
#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
use crate::domain::feed_tag::transfer::TagDefinition;

pub(crate) fn receiver(conn: &Connection, account: &str) -> DomainResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT receiver_id FROM feed_tag_inbox WHERE account_id=?1",
            [account],
            |row| row.get(0),
        )
        .optional()?)
}

#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
pub(crate) use crate::domain::site_domain::classify_source_kind;
#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
pub(crate) use crate::domain::site_domain::SourceKind;

#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
#[derive(Serialize)]
pub(crate) struct CatalogSnapshot {
    pub(crate) tags: Vec<TagDefinition>,
    pub(crate) subscriptions: Vec<Subscription>,
}

#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
#[derive(Serialize)]
pub(crate) struct Subscription {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) folder: Option<String>,
    pub(crate) tag_ids: Vec<String>,
    pub(crate) source_kind: SourceKind,
    pub(crate) site_domain: Option<String>,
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

#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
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

#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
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
        "SELECT feeds.id, feeds.title, folders.name, feeds.url, feeds.site_url,
                feeds.source_kind, feeds.source_provenance, feeds.public_site_domain
         FROM feeds LEFT JOIN folders
         ON folders.id=feeds.folder_id AND folders.account_id=feeds.account_id
         WHERE feeds.account_id=?1",
    )?;
    let subscriptions = stmt
        .query_map([account], |row| {
            let feed = row.get::<_, String>(0)?;
            let url = row.get::<_, String>(3)?;
            let site_url = row.get::<_, String>(4)?;
            let stored_kind = row.get::<_, String>(5)?;
            let provenance = row.get::<_, String>(6)?;
            let public_site_domain = row.get::<_, Option<String>>(7)?;
            let (source_kind, site_domain) =
                crate::domain::site_domain::effective_source_kind_and_domain(
                    &url,
                    &stored_kind,
                    &provenance,
                    public_site_domain.as_deref(),
                    &site_url,
                );
            Ok(Subscription {
                id: ids
                    .get(&feed)
                    .cloned()
                    .ok_or(rusqlite::Error::QueryReturnedNoRows)?,
                name: label(row.get(1)?),
                folder: row.get::<_, Option<String>>(2)?.map(label),
                tag_ids: assignments.remove(&feed).unwrap_or_default(),
                source_kind,
                site_domain,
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
    feature = "local-mcp-direct",
    test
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

#[cfg(any(feature = "local-mcp-preview", feature = "local-mcp-direct"))]
pub(crate) fn request_exists(
    conn: &Connection,
    account: &str,
    request_id: &str,
) -> DomainResult<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM feed_tag_inbox_requests WHERE account_id=?1 AND request_id=?2)",
        params![account, request_id],
        |row| row.get(0),
    )?)
}

#[cfg(test)]
pub(crate) struct StoredRequest {
    pub receiver: Option<String>,
    pub digest: Option<String>,
    pub receipt: Option<String>,
}

#[cfg(test)]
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

#[cfg(test)]
mod tests;
