use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};

use crate::domain::error::DomainResult;
use crate::domain::local_account_sync::LocalSyncMuteKeywordState;

use super::{local_removal_time, parse_change_time, LocalAccountSyncApplyReport};

pub(super) fn apply_mute_keywords(
    conn: &Connection,
    mute_keywords: &BTreeMap<(String, String), LocalSyncMuteKeywordState>,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<()> {
    for ((normalized_keyword, scope), rule) in mute_keywords {
        let existing = find_mute_keyword(conn, normalized_keyword, scope)?;
        match &existing {
            Some((_, local_updated_at)) => {
                if *local_updated_at > rule.updated_at {
                    continue;
                }
            }
            None => {
                if local_removal_time(conn, "mute_keyword", "", normalized_keyword, scope)?
                    .is_some_and(|removed_at| removed_at > rule.updated_at)
                {
                    continue;
                }
            }
        }
        let id = existing
            .map(|(id, _)| id)
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        conn.execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)
             ON CONFLICT(id) DO UPDATE SET
               keyword = excluded.keyword,
               scope = excluded.scope,
               updated_at = excluded.updated_at",
            params![id, rule.keyword, rule.scope, rule.updated_at.to_rfc3339()],
        )?;
        report.mute_keywords_upserted += 1;
    }
    Ok(())
}

pub(super) fn remove_mute_keywords(
    conn: &Connection,
    tombstones: &BTreeMap<(String, String), DateTime<Utc>>,
    report: &mut LocalAccountSyncApplyReport,
) -> DomainResult<()> {
    for ((normalized_keyword, scope), removed_at) in tombstones {
        let Some((id, local_updated_at)) = find_mute_keyword(conn, normalized_keyword, scope)?
        else {
            continue;
        };
        // In serialized action order, upsert_mute_keyword sorts after remove_mute_keyword.
        if local_updated_at >= *removed_at {
            continue;
        }
        report.mute_keywords_removed +=
            conn.execute("DELETE FROM mute_keywords WHERE id = ?1", params![id])?;
    }
    Ok(())
}

fn find_mute_keyword(
    conn: &Connection,
    normalized_keyword: &str,
    scope: &str,
) -> DomainResult<Option<(String, DateTime<Utc>)>> {
    let row = conn
        .query_row(
            "SELECT id, updated_at
             FROM mute_keywords
             WHERE lower(trim(keyword)) = ?1
               AND scope = ?2
             ORDER BY id ASC
             LIMIT 1",
            params![normalized_keyword, scope],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?;
    row.map(|(id, updated_at)| {
        let updated_at = parse_change_time("mute keyword updated_at", Some(updated_at))?
            .unwrap_or(DateTime::UNIX_EPOCH);
        Ok((id, updated_at))
    })
    .transpose()
}
