use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};

use crate::domain::error::DomainResult;
use crate::domain::local_account_sync::{
    normalize_feed_url, LocalAccountSyncProjection, LocalSyncAction, LocalSyncFeedState,
    LocalSyncFolderState,
};
use crate::domain::site_domain::{
    normalize_site_domain, PROVENANCE_UNKNOWN, PROVENANCE_USER_CONFIRMED, SOURCE_KIND_PUBLISHER,
    SOURCE_KIND_UNKNOWN,
};
use crate::domain::types::{AccountId, FeedId, FolderId};

use super::{
    file_wins, format_change_time, local_removal_time, parse_change_time,
    LocalAccountSyncApplyReport,
};

pub(super) fn upsert_subscriptions(
    conn: &Connection,
    account_id: &AccountId,
    projection: &LocalAccountSyncProjection,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<()> {
    let existing_feeds = load_existing_feeds(conn, account_id)?;
    let folder_ids = upsert_folders(conn, account_id, &projection.folders, report)?;
    upsert_feeds(
        conn,
        account_id,
        &projection.feeds,
        &folder_ids,
        existing_feeds,
        report,
    )
}

fn upsert_folders(
    conn: &Connection,
    account_id: &AccountId,
    folders: &BTreeMap<String, LocalSyncFolderState>,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<BTreeMap<String, FolderId>> {
    // (account_id, sort_order) is unique, so imported orders are written only after every row
    // is parked on a distinct temporary value.
    let mut requested_order: BTreeMap<String, (i32, String)> = BTreeMap::new();
    let mut local_folders = BTreeMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, name, sort_order, changed_at FROM folders WHERE account_id = ?1",
        )?;
        let rows = stmt.query_map(params![account_id.0], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i32>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })?;
        for row in rows {
            let (id, name, sort_order, changed_at) = row?;
            requested_order.insert(id.clone(), (sort_order, name.to_ascii_lowercase()));
            local_folders.insert(
                id,
                LocalSyncFolderState {
                    display_name: name,
                    sort_order,
                    updated_at: parse_change_time("folder changed_at", changed_at)?
                        .unwrap_or(DateTime::UNIX_EPOCH),
                },
            );
        }
    }
    park_folder_sort_orders(conn, account_id)?;

    let mut folder_ids = BTreeMap::new();
    for (normalized_name, folder) in folders {
        let existing_id = find_folder_id_by_normalized_name(conn, account_id, normalized_name)?;
        match &existing_id {
            Some(id) => {
                if local_folders.get(&id.0).is_some_and(|local| {
                    !file_wins(Some(local.updated_at), folder.updated_at, || {
                        folder.sync_action().wins_tie_against(&local.sync_action())
                    })
                }) {
                    folder_ids.insert(normalized_name.clone(), id.clone());
                    continue;
                }
            }
            None => {
                if local_removal_time(conn, "folder", &account_id.0, normalized_name, "")?
                    .is_some_and(|removed_at| removed_at > folder.updated_at)
                {
                    continue;
                }
            }
        }
        let folder_id = existing_id.unwrap_or_else(FolderId::new);
        let parked_sort_order = i32::MIN + i32::try_from(folder_ids.len()).unwrap_or(0);
        conn.execute(
            "INSERT INTO folders (id, account_id, name, sort_order, changed_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               changed_at = excluded.changed_at",
            params![
                folder_id.0,
                account_id.0,
                folder.display_name.trim(),
                parked_sort_order,
                format_change_time(folder.updated_at)
            ],
        )?;
        requested_order.insert(
            folder_id.0.clone(),
            (
                folder.sort_order,
                folder.display_name.trim().to_ascii_lowercase(),
            ),
        );
        folder_ids.insert(normalized_name.clone(), folder_id);
        report.folders_upserted += 1;
    }

    let mut final_order: Vec<_> = requested_order.into_iter().collect();
    final_order.sort_by(
        |(left_id, (left_order, left_name)), (right_id, (right_order, right_name))| {
            left_order
                .cmp(right_order)
                .then_with(|| left_name.cmp(right_name))
                .then_with(|| left_id.cmp(right_id))
        },
    );
    for (sort_order, (folder_id, _)) in final_order.iter().enumerate() {
        conn.execute(
            "UPDATE folders SET sort_order = ?1 WHERE id = ?2",
            params![sort_order as i32, folder_id],
        )?;
    }
    Ok(folder_ids)
}

fn park_folder_sort_orders(conn: &Connection, account_id: &AccountId) -> DomainResult<()> {
    let folder_ids = {
        let mut stmt = conn.prepare("SELECT id FROM folders WHERE account_id = ?1")?;
        let rows = stmt.query_map(params![account_id.0], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for (index, folder_id) in folder_ids.iter().enumerate() {
        conn.execute(
            "UPDATE folders SET sort_order = ?1 WHERE id = ?2",
            params![-1 - index as i32, folder_id],
        )?;
    }
    Ok(())
}

fn upsert_feeds(
    conn: &Connection,
    account_id: &AccountId,
    feeds: &BTreeMap<String, LocalSyncFeedState>,
    folder_ids: &BTreeMap<String, FolderId>,
    mut existing_feeds: BTreeMap<String, ExistingFeed>,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<()> {
    for (normalized_feed_url, feed) in feeds {
        let existing = existing_feeds.remove(normalized_feed_url);
        match &existing {
            Some(existing) => {
                if !file_wins(existing.changed_at, feed.updated_at, || {
                    feed.sync_action().wins_tie_against(&existing.action)
                }) {
                    continue;
                }
            }
            None => {
                if local_feed_removal_is_newer(
                    conn,
                    account_id,
                    normalized_feed_url,
                    feed.updated_at,
                )? {
                    continue;
                }
            }
        }
        let resolved_folder_id = feed
            .folder_name
            .as_deref()
            .map(|name| name.trim().to_ascii_lowercase())
            .and_then(|normalized_name| folder_ids.get(&normalized_name).cloned());
        let folder_id = match (&resolved_folder_id, &feed.folder_name, &existing) {
            (None, Some(_), Some(existing)) => existing.folder_id.clone(),
            _ => resolved_folder_id,
        };
        let incoming_candidate = normalize_site_domain(feed.site_url.trim());
        let preserved_domain = existing.as_ref().and_then(|existing| {
            (incoming_candidate.is_some()
                && existing.public_site_domain.as_deref() == incoming_candidate.as_deref())
            .then(|| existing.public_site_domain.clone())
            .flatten()
        });
        let (source_kind, source_provenance) = if preserved_domain.is_some() {
            (SOURCE_KIND_PUBLISHER, PROVENANCE_USER_CONFIRMED)
        } else {
            (SOURCE_KIND_UNKNOWN, PROVENANCE_UNKNOWN)
        };
        match existing {
            Some(existing) => {
                conn.execute(
                    "UPDATE feeds
                     SET folder_id = ?2,
                         title = ?3,
                         site_url = ?4,
                         icon_url = COALESCE(?5, icon_url),
                         changed_at = ?6,
                         source_kind = ?7,
                         source_provenance = ?8,
                         public_site_domain = ?9
                     WHERE id = ?1",
                    params![
                        existing.id.0,
                        folder_id.as_ref().map(|id| id.0.as_str()),
                        feed.title.trim(),
                        feed.site_url.trim(),
                        feed.icon_url.as_deref().map(str::trim),
                        format_change_time(feed.updated_at),
                        source_kind,
                        source_provenance,
                        preserved_domain,
                    ],
                )?;
            }
            None => {
                conn.execute(
                    "INSERT INTO feeds (
                        id, account_id, folder_id, title, url, site_url, icon_url, unread_count, reader_mode, web_preview_mode, changed_at
                     )
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 'inherit', 'inherit', ?8)",
                    params![
                        FeedId::new().0,
                        account_id.0,
                        folder_id.as_ref().map(|id| id.0.as_str()),
                        feed.title.trim(),
                        normalized_feed_url,
                        feed.site_url.trim(),
                        feed.icon_url.as_deref().map(str::trim),
                        format_change_time(feed.updated_at),
                    ],
                )?;
            }
        }
        report.feeds_upserted += 1;
    }
    Ok(())
}

struct ExistingFeed {
    id: FeedId,
    folder_id: Option<FolderId>,
    changed_at: Option<DateTime<Utc>>,
    action: LocalSyncAction,
    public_site_domain: Option<String>,
}

fn load_existing_feeds(
    conn: &Connection,
    account_id: &AccountId,
) -> DomainResult<BTreeMap<String, ExistingFeed>> {
    let mut stmt = conn.prepare(
        "SELECT f.id, f.folder_id, f.url, f.changed_at, f.title, f.site_url, f.icon_url, folders.name,
                f.public_site_domain
         FROM feeds f
         LEFT JOIN folders ON folders.id = f.folder_id
         WHERE f.account_id = ?1
         ORDER BY f.id ASC",
    )?;
    let rows = stmt
        .query_map(params![account_id.0], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                LocalSyncAction::UpsertFeed {
                    title: row.get(4)?,
                    site_url: row.get(5)?,
                    icon_url: row.get(6)?,
                    folder_name: row.get(7)?,
                },
                row.get::<_, Option<String>>(8)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut existing_feeds = BTreeMap::new();
    for (id, folder_id, url, changed_at, action, public_site_domain) in rows {
        let Ok(normalized_url) = normalize_feed_url(&url) else {
            continue;
        };
        existing_feeds
            .entry(normalized_url)
            .or_insert(ExistingFeed {
                id: FeedId(id),
                folder_id: folder_id.map(FolderId),
                changed_at: parse_change_time("feed changed_at", changed_at)?,
                action,
                public_site_domain,
            });
    }
    Ok(existing_feeds)
}

fn find_folder_id_by_normalized_name(
    conn: &Connection,
    account_id: &AccountId,
    normalized_name: &str,
) -> DomainResult<Option<FolderId>> {
    conn.query_row(
        "SELECT id
         FROM folders
         WHERE account_id = ?1
           AND lower(trim(name)) = ?2
         ORDER BY id ASC
         LIMIT 1",
        params![account_id.0, normalized_name],
        |row| row.get::<_, String>(0).map(FolderId),
    )
    .optional()
    .map_err(Into::into)
}

/// Feed tombstones keep the URL as stored, while sync identities drop the fragment and
/// normalize the URL, so tombstones are matched after normalizing them the same way.
fn local_feed_removal_is_newer(
    conn: &Connection,
    account_id: &AccountId,
    normalized_feed_url: &str,
    file_updated_at: DateTime<Utc>,
) -> DomainResult<bool> {
    let mut stmt = conn.prepare(
        "SELECT key, removed_at FROM local_sync_tombstones
         WHERE kind = 'feed' AND account_id = ?1",
    )?;
    let rows = stmt
        .query_map(params![account_id.0], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (key, removed_at) in rows {
        if normalize_feed_url(&key).ok().as_deref() != Some(normalized_feed_url) {
            continue;
        }
        let removed_at = parse_change_time("tombstone removed_at", Some(removed_at))?;
        if removed_at.is_some_and(|removed_at| removed_at > file_updated_at) {
            return Ok(true);
        }
    }
    Ok(false)
}
