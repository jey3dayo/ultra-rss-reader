use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};

use crate::domain::error::DomainResult;
use crate::domain::local_account_sync::{LocalAccountSyncProjection, LocalSyncAction};
use crate::domain::types::TagId;

use super::{
    file_wins, format_change_time, local_removal_time, parse_change_time,
    LocalAccountSyncApplyReport,
};

pub(super) fn upsert_tags(
    conn: &Connection,
    projection: &LocalAccountSyncProjection,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<()> {
    for (normalized_name, tag) in &projection.tags {
        if let Some(removed_at) = tag.removed_at {
            let incoming_link_added_at = projection
                .article_tag_added_at
                .iter()
                .filter(|((_, tag_name), _)| tag_name == normalized_name)
                .map(|(_, added_at)| *added_at)
                .max();
            remove_tag(
                conn,
                normalized_name,
                removed_at,
                incoming_link_added_at,
                report,
            )?;
            continue;
        }
        let existing = find_tag_by_normalized_name(conn, normalized_name)?;
        match &existing {
            Some(local) => {
                let exported_at = local
                    .changed_at
                    .max(latest_tag_link_change_time(conn, &local.id)?);
                // Export can give AddTag the timestamp of an article link.
                let local_updated_at = exported_at
                    .filter(|time| *time == tag.updated_at)
                    .or(local.changed_at);
                if !file_wins(local_updated_at, tag.updated_at, || {
                    LocalSyncAction::AddTag {
                        display_name: tag.display_name.clone(),
                    }
                    .wins_tie_against(&LocalSyncAction::AddTag {
                        display_name: local.name.clone(),
                    })
                }) {
                    continue;
                }
            }
            None => {
                if local_removal_time(conn, "tag", "", normalized_name, "")?
                    .is_some_and(|removed_at| removed_at >= tag.updated_at)
                {
                    continue;
                }
            }
        }
        let tag_id = existing.map(|tag| tag.id).unwrap_or_else(TagId::new);
        conn.execute(
            "INSERT INTO tags (id, name, changed_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               changed_at = excluded.changed_at",
            params![
                tag_id.0,
                tag.display_name.trim(),
                format_change_time(tag.updated_at)
            ],
        )?;
        report.tags_upserted += 1;
    }
    Ok(())
}

// Tag deletion cascades to article links. Newer local or incoming links prevent deletion.
fn remove_tag(
    conn: &Connection,
    normalized_name: &str,
    removed_at: DateTime<Utc>,
    incoming_link_added_at: Option<DateTime<Utc>>,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<()> {
    let Some(tag) = find_tag_by_normalized_name(conn, normalized_name)? else {
        return Ok(());
    };
    let latest_change = tag
        .changed_at
        .into_iter()
        .chain(latest_tag_link_change_time(conn, &tag.id)?)
        .chain(incoming_link_added_at)
        .max();
    if !file_wins(latest_change, removed_at, || true) {
        report.skipped_removed_tags += 1;
        return Ok(());
    }
    report.tags_removed += conn.execute("DELETE FROM tags WHERE id = ?1", params![tag.id.0])?;
    Ok(())
}

fn latest_tag_link_change_time(
    conn: &Connection,
    tag_id: &TagId,
) -> DomainResult<Option<DateTime<Utc>>> {
    let latest_change = conn.query_row(
        "SELECT MAX(changed_at) FROM article_tags WHERE tag_id = ?1",
        params![tag_id.0],
        |row| row.get(0),
    )?;
    parse_change_time("article tag changed_at", latest_change)
}

pub(super) struct ExistingTag {
    pub(super) id: TagId,
    name: String,
    changed_at: Option<DateTime<Utc>>,
}

pub(super) fn find_tag_by_normalized_name(
    conn: &Connection,
    normalized_name: &str,
) -> DomainResult<Option<ExistingTag>> {
    let row = conn
        .query_row(
            "SELECT id, name, changed_at
             FROM tags
             WHERE lower(trim(name)) = ?1
             ORDER BY id ASC
             LIMIT 1",
            params![normalized_name],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                ))
            },
        )
        .optional()?;
    row.map(|(id, name, changed_at)| {
        Ok(ExistingTag {
            id: TagId(id),
            name,
            changed_at: parse_change_time("tag changed_at", changed_at)?,
        })
    })
    .transpose()
}
