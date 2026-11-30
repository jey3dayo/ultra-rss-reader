use std::collections::{BTreeMap, BTreeSet};

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::local_account_sync::{
    generate_local_sync_article_key, LocalAccountSyncProjection, LocalSyncAccountId,
    LocalSyncEntryIdentity,
};
use crate::domain::types::{AccountId, ArticleId, FeedId};

use super::tags::find_tag_by_normalized_name;
use super::{
    file_wins, format_change_time, local_removal_is_newer, parse_change_time,
    LocalAccountSyncApplyReport,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LocalSyncArticleTarget {
    article_id: ArticleId,
    feed_id: FeedId,
}

pub(super) fn resolve_article_sync_keys(
    conn: &Connection,
    account_id: &AccountId,
    sync_account_id: &LocalSyncAccountId,
) -> DomainResult<BTreeMap<String, LocalSyncArticleTarget>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, f.id, f.url, a.remote_id, a.url, a.title
         FROM articles a
         JOIN feeds f ON f.id = a.feed_id
         WHERE f.account_id = ?1
         ORDER BY a.id ASC",
    )?;
    let rows = stmt
        .query_map(params![account_id.0], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut article_ids = BTreeMap::new();
    for (article_id, feed_id, feed_url, remote_id, url, title) in rows {
        let key = generate_local_sync_article_key(
            sync_account_id,
            &feed_url,
            LocalSyncEntryIdentity {
                guid: remote_id,
                url,
                title,
            },
        )?;
        article_ids.insert(
            key.key.0,
            LocalSyncArticleTarget {
                article_id: ArticleId(article_id),
                feed_id: FeedId(feed_id),
            },
        );
    }
    Ok(article_ids)
}

pub(super) fn apply_article_states(
    conn: &Connection,
    article_ids: &BTreeMap<String, LocalSyncArticleTarget>,
    projection: &LocalAccountSyncProjection,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<BTreeSet<String>> {
    let mut feed_ids_to_recalculate = BTreeSet::new();
    for (article_key, state) in &projection.articles {
        let Some(target) = article_ids.get(&article_key.0) else {
            report.unmatched_article_keys += 1;
            continue;
        };
        if let (Some(is_read), Some(read_updated_at)) = (state.is_read, state.read_updated_at) {
            if is_newer_than_local_change(
                conn,
                &target.article_id,
                "read_changed_at",
                read_updated_at,
            )? {
                conn.execute(
                    "UPDATE articles SET is_read = ?1, read_changed_at = ?2 WHERE id = ?3",
                    params![
                        is_read,
                        format_change_time(read_updated_at),
                        target.article_id.0
                    ],
                )?;
                feed_ids_to_recalculate.insert(target.feed_id.0.clone());
                report.article_states_applied += 1;
            }
        }
        if let (Some(is_starred), Some(starred_updated_at)) =
            (state.is_starred, state.starred_updated_at)
        {
            if is_newer_than_local_change(
                conn,
                &target.article_id,
                "starred_changed_at",
                starred_updated_at,
            )? {
                conn.execute(
                    "UPDATE articles SET is_starred = ?1, starred_changed_at = ?2 WHERE id = ?3",
                    params![
                        is_starred,
                        format_change_time(starred_updated_at),
                        target.article_id.0
                    ],
                )?;
                report.article_states_applied += 1;
            }
        }
    }
    Ok(feed_ids_to_recalculate)
}

fn is_newer_than_local_change(
    conn: &Connection,
    article_id: &ArticleId,
    changed_at_column: &str,
    file_updated_at: DateTime<Utc>,
) -> DomainResult<bool> {
    let local_changed_at: Option<String> = conn.query_row(
        &format!("SELECT {changed_at_column} FROM articles WHERE id = ?1"),
        params![article_id.0],
        |row| row.get(0),
    )?;
    let Some(local_changed_at) = local_changed_at else {
        return Ok(true);
    };
    let local_changed_at = DateTime::parse_from_rfc3339(&local_changed_at).map_err(|error| {
        DomainError::Parse(format!(
            "invalid {changed_at_column} {local_changed_at:?}: {error}"
        ))
    })?;
    Ok(file_updated_at >= local_changed_at)
}

pub(super) fn apply_article_tags(
    conn: &Connection,
    article_ids: &BTreeMap<String, LocalSyncArticleTarget>,
    projection: &LocalAccountSyncProjection,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<()> {
    for (key, normalized_tag_name) in &projection.article_tags {
        let Some(article_id) = article_ids.get(&key.0) else {
            report.unmatched_article_keys += 1;
            continue;
        };
        let Some((tag_id, _)) = find_tag_by_normalized_name(conn, normalized_tag_name)? else {
            continue;
        };
        let added_at = projection
            .article_tag_added_at
            .get(&(key.clone(), normalized_tag_name.clone()))
            .copied()
            .unwrap_or(DateTime::UNIX_EPOCH);
        if local_removal_is_newer(
            conn,
            "article_tag",
            "",
            &article_id.article_id.0,
            normalized_tag_name,
            added_at,
        )? {
            continue;
        }
        let inserted = conn.execute(
            "INSERT OR IGNORE INTO article_tags (article_id, tag_id, changed_at)
             VALUES (?1, ?2, ?3)",
            params![
                article_id.article_id.0,
                tag_id.0,
                format_change_time(added_at)
            ],
        )?;
        report.article_tags_added += inserted;
        if inserted == 0 {
            refresh_article_tag_change_time(conn, &article_id.article_id.0, &tag_id.0, added_at)?;
        }
    }
    for ((key, normalized_tag_name), removed_at) in &projection.article_tag_tombstones {
        let Some(article_id) = article_ids.get(&key.0) else {
            report.unmatched_article_keys += 1;
            continue;
        };
        let Some((tag_id, _)) = find_tag_by_normalized_name(conn, normalized_tag_name)? else {
            continue;
        };
        if article_tag_changed_at(conn, &article_id.article_id.0, &tag_id.0)?
            .is_some_and(|added_at| added_at > *removed_at)
        {
            continue;
        }
        let deleted = conn.execute(
            "DELETE FROM article_tags
             WHERE article_id = ?1
               AND tag_id = ?2",
            params![article_id.article_id.0, tag_id.0],
        )?;
        report.article_tags_removed += deleted;
    }
    Ok(())
}

fn article_tag_changed_at(
    conn: &Connection,
    article_id: &str,
    tag_id: &str,
) -> DomainResult<Option<DateTime<Utc>>> {
    let changed_at: Option<String> = conn
        .query_row(
            "SELECT changed_at FROM article_tags WHERE article_id = ?1 AND tag_id = ?2",
            params![article_id, tag_id],
            |row| row.get(0),
        )
        .optional()?
        .flatten();
    parse_change_time("article tag changed_at", changed_at)
}

fn refresh_article_tag_change_time(
    conn: &Connection,
    article_id: &str,
    tag_id: &str,
    added_at: DateTime<Utc>,
) -> DomainResult<()> {
    if article_tag_changed_at(conn, article_id, tag_id)?.is_some_and(|local| local >= added_at) {
        return Ok(());
    }
    conn.execute(
        "UPDATE article_tags SET changed_at = ?3 WHERE article_id = ?1 AND tag_id = ?2",
        params![article_id, tag_id, format_change_time(added_at)],
    )?;
    Ok(())
}
