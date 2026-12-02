use std::cmp::Ordering;

use chrono::{DateTime, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::local_account_sync::{LocalAccountSyncProjection, LocalSyncAccountId};
use crate::domain::types::{AccountId, FeedId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed::recalculate_unread_count_with_conn;

mod articles;
mod mute_keywords;
mod subscriptions;
mod tags;

use articles::{apply_article_states, apply_article_tags, resolve_article_sync_keys};
use mute_keywords::{apply_mute_keywords, remove_mute_keywords};
use subscriptions::upsert_subscriptions;
use tags::upsert_tags;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LocalAccountSyncApplyReport {
    pub folders_upserted: usize,
    pub feeds_upserted: usize,
    pub article_states_applied: usize,
    pub tags_upserted: usize,
    pub tags_removed: usize,
    pub article_tags_added: usize,
    pub article_tags_removed: usize,
    pub mute_keywords_upserted: usize,
    pub mute_keywords_removed: usize,
    pub unmatched_article_keys: usize,
    pub skipped_removed_tags: usize,
    pub conflict_count: usize,
}

pub fn apply_local_account_sync_projection(
    db: &DbManager,
    account_id: &AccountId,
    sync_account_id: &LocalSyncAccountId,
    projection: &LocalAccountSyncProjection,
) -> DomainResult<LocalAccountSyncApplyReport> {
    let conn = db.writer();
    let tx = rusqlite::Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    let mut report = LocalAccountSyncApplyReport {
        conflict_count: projection.feed_folder_conflicts.len(),
        ..LocalAccountSyncApplyReport::default()
    };

    set_apply_guard(&tx, true)?;
    upsert_subscriptions(&tx, account_id, projection, &mut report)?;
    upsert_tags(&tx, projection, &mut report)?;
    apply_mute_keywords(&tx, &projection.mute_keywords, &mut report)?;
    remove_mute_keywords(&tx, &projection.mute_keyword_tombstones, &mut report)?;

    let article_ids = resolve_article_sync_keys(&tx, account_id, sync_account_id)?;
    let feed_ids_to_recalculate = apply_article_states(&tx, &article_ids, projection, &mut report)?;
    apply_article_tags(&tx, &article_ids, projection, &mut report)?;
    for feed_id in feed_ids_to_recalculate {
        recalculate_unread_count_with_conn(&tx, &FeedId(feed_id))?;
    }

    set_apply_guard(&tx, false)?;
    tx.commit()?;
    Ok(report)
}

// The V29+ triggers honor this guard. A transaction rollback also clears it.
fn set_apply_guard(conn: &Connection, active: bool) -> DomainResult<()> {
    conn.execute(
        "UPDATE local_sync_apply_guard SET active = ?1 WHERE id = 1",
        params![active],
    )?;
    Ok(())
}

fn parse_change_time(
    label: &str,
    changed_at: Option<String>,
) -> DomainResult<Option<DateTime<Utc>>> {
    changed_at
        .map(|value| {
            DateTime::parse_from_rfc3339(&value)
                .map(|parsed| parsed.with_timezone(&Utc))
                .map_err(|error| DomainError::Parse(format!("invalid {label} {value:?}: {error}")))
        })
        .transpose()
}

fn file_wins(
    local_changed_at: Option<DateTime<Utc>>,
    file_updated_at: DateTime<Utc>,
    file_wins_tie: impl FnOnce() -> bool,
) -> bool {
    match file_updated_at.cmp(&local_changed_at.unwrap_or(DateTime::UNIX_EPOCH)) {
        Ordering::Less => false,
        Ordering::Equal => file_wins_tie(),
        Ordering::Greater => true,
    }
}

fn local_removal_time(
    conn: &Connection,
    kind: &str,
    account_id: &str,
    key: &str,
    key2: &str,
) -> DomainResult<Option<DateTime<Utc>>> {
    let removed_at: Option<String> = conn
        .query_row(
            "SELECT removed_at FROM local_sync_tombstones
             WHERE kind = ?1 AND account_id = ?2 AND key = ?3 AND key2 = ?4",
            params![kind, account_id, key, key2],
            |row| row.get(0),
        )
        .optional()?;
    parse_change_time("tombstone removed_at", removed_at)
}

fn format_change_time(time: DateTime<Utc>) -> String {
    time.to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[cfg(test)]
mod tests;
