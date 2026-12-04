use rusqlite::{params, Connection};

use super::operations::{change_time, operation};
use crate::domain::error::DomainResult;
use crate::domain::local_account_sync::{
    generate_local_sync_article_key, normalize_mute_keyword, normalize_tag_name,
    LocalAccountSyncOperation, LocalSyncAccountId, LocalSyncAction, LocalSyncDeviceId,
    LocalSyncEntityKey, LocalSyncEntryIdentity,
};
use crate::domain::types::AccountId;

/// Tombstones whose name exists again are skipped: the triggers normally clear them, and the
/// live value must not be exported as removed.
pub(super) fn tag_removal_operations(
    conn: &Connection,
    sync_account_id: &LocalSyncAccountId,
    device_id: &LocalSyncDeviceId,
) -> DomainResult<Vec<LocalAccountSyncOperation>> {
    let mut stmt = conn.prepare(
        "SELECT ts.key, ts.removed_at
         FROM local_sync_tombstones ts
         WHERE ts.kind = 'tag'
           AND NOT EXISTS (SELECT 1 FROM tags t WHERE lower(trim(t.name)) = ts.key)
         ORDER BY ts.key ASC",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter()
        .map(|(key, removed_at)| {
            Ok(operation(
                sync_account_id,
                device_id,
                change_time(Some(removed_at))?,
                LocalSyncEntityKey::Tag {
                    normalized_name: normalize_tag_name(&key)?,
                },
                LocalSyncAction::RemoveTag,
            ))
        })
        .collect()
}

/// Tombstones of articles that are gone (or belong to another account) are not exported:
/// there is no article key to address them by.
pub(super) fn article_tag_removal_operations(
    conn: &Connection,
    account_id: &AccountId,
    sync_account_id: &LocalSyncAccountId,
    device_id: &LocalSyncDeviceId,
) -> DomainResult<Vec<LocalAccountSyncOperation>> {
    let mut stmt = conn.prepare(
        "SELECT f.url, a.remote_id, a.url, a.title, ts.key2, ts.removed_at
         FROM local_sync_tombstones ts
         JOIN articles a ON a.id = ts.key
         JOIN feeds f ON f.id = a.feed_id
         WHERE ts.kind = 'article_tag'
           AND f.account_id = ?1
           AND NOT EXISTS (
               SELECT 1 FROM article_tags at
               JOIN tags t ON t.id = at.tag_id
               WHERE at.article_id = a.id AND lower(trim(t.name)) = ts.key2
           )
         ORDER BY f.url ASC, a.id ASC, ts.key2 ASC",
    )?;
    let rows = stmt
        .query_map(params![account_id.0], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter()
        .map(|(feed_url, guid, url, title, tag_name, removed_at)| {
            let article_key = generate_local_sync_article_key(
                sync_account_id,
                &feed_url,
                LocalSyncEntryIdentity { guid, url, title },
            )?
            .key;
            Ok(operation(
                sync_account_id,
                device_id,
                change_time(Some(removed_at))?,
                LocalSyncEntityKey::ArticleTag {
                    article_key,
                    normalized_tag_name: normalize_tag_name(&tag_name)?,
                },
                LocalSyncAction::RemoveArticleTag,
            ))
        })
        .collect()
}

pub(super) fn mute_keyword_removal_operations(
    conn: &Connection,
    sync_account_id: &LocalSyncAccountId,
    device_id: &LocalSyncDeviceId,
) -> DomainResult<Vec<LocalAccountSyncOperation>> {
    let mut stmt = conn.prepare(
        "SELECT ts.key, ts.key2, ts.removed_at
         FROM local_sync_tombstones ts
         WHERE ts.kind = 'mute_keyword'
           AND NOT EXISTS (
               SELECT 1 FROM mute_keywords m
               WHERE lower(trim(m.keyword)) = ts.key AND m.scope = ts.key2
           )
         ORDER BY ts.key ASC, ts.key2 ASC",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter()
        .map(|(keyword, scope, removed_at)| {
            Ok(operation(
                sync_account_id,
                device_id,
                change_time(Some(removed_at))?,
                LocalSyncEntityKey::MuteKeyword {
                    normalized_keyword: normalize_mute_keyword(&keyword)?,
                    scope,
                },
                LocalSyncAction::RemoveMuteKeyword,
            ))
        })
        .collect()
}
