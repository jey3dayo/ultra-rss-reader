use chrono::{DateTime, Utc};
use rusqlite::params;

use super::removals::{
    article_tag_removal_operations, mute_keyword_removal_operations, tag_removal_operations,
};
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::local_account_sync::{
    generate_local_sync_article_key, normalize_feed_url, normalize_mute_keyword,
    normalize_tag_name, LocalAccountSyncOperation, LocalSyncAccountId, LocalSyncAction,
    LocalSyncDeviceId, LocalSyncEntityKey, LocalSyncEntryIdentity, LocalSyncOperationId,
};
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;

pub(super) fn build_current_state_operations(
    db: &DbManager,
    account_id: &AccountId,
    sync_account_id: &LocalSyncAccountId,
    device_id: &LocalSyncDeviceId,
) -> DomainResult<Vec<LocalAccountSyncOperation>> {
    let mut operations = Vec::new();
    let conn = db.reader();

    let mut folder_stmt = conn.prepare(
        "SELECT name, sort_order, changed_at
         FROM folders
         WHERE account_id = ?1
         ORDER BY sort_order ASC, name COLLATE NOCASE ASC, id ASC",
    )?;
    let folders = folder_stmt
        .query_map(params![account_id.0], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i32>(1)?,
                row.get::<_, Option<String>>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (name, sort_order, changed_at) in folders {
        operations.push(operation(
            sync_account_id,
            device_id,
            change_time(changed_at)?,
            LocalSyncEntityKey::Folder {
                normalized_name: normalize_tag_name(&name)?,
            },
            LocalSyncAction::UpsertFolder {
                display_name: name,
                sort_order,
            },
        ));
    }

    let mut feed_stmt = conn.prepare(
        "SELECT f.url, f.title, f.site_url, f.icon_url, folders.name, f.changed_at
         FROM feeds f
         LEFT JOIN folders ON folders.id = f.folder_id
         WHERE f.account_id = ?1
         ORDER BY f.url ASC, f.id ASC",
    )?;
    let feeds = feed_stmt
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
    for (url, title, site_url, icon_url, folder_name, changed_at) in feeds {
        operations.push(operation(
            sync_account_id,
            device_id,
            change_time(changed_at)?,
            LocalSyncEntityKey::Feed {
                normalized_feed_url: normalize_feed_url(&url)?,
            },
            LocalSyncAction::UpsertFeed {
                title,
                site_url,
                icon_url,
                folder_name,
            },
        ));
    }

    let mut article_stmt = conn.prepare(
        "SELECT f.url, a.remote_id, a.url, a.title, a.is_read, a.is_starred,
                a.read_changed_at, a.starred_changed_at
         FROM articles a
         JOIN feeds f ON f.id = a.feed_id
         WHERE f.account_id = ?1
         ORDER BY f.url ASC, a.id ASC",
    )?;
    let articles = article_stmt
        .query_map(params![account_id.0], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, bool>(4)?,
                row.get::<_, bool>(5)?,
                row.get::<_, Option<String>>(6)?,
                row.get::<_, Option<String>>(7)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (feed_url, guid, url, title, is_read, is_starred, read_changed_at, starred_changed_at) in
        articles
    {
        let article_key = generate_local_sync_article_key(
            sync_account_id,
            &feed_url,
            LocalSyncEntryIdentity { guid, url, title },
        )?
        .key;
        operations.push(operation(
            sync_account_id,
            device_id,
            change_time(read_changed_at)?,
            LocalSyncEntityKey::Article {
                article_key: article_key.clone(),
            },
            LocalSyncAction::SetRead { is_read },
        ));
        operations.push(operation(
            sync_account_id,
            device_id,
            change_time(starred_changed_at)?,
            LocalSyncEntityKey::Article { article_key },
            LocalSyncAction::SetStarred { is_starred },
        ));
    }

    // Tagging an article only stamps article_tags, so the tag's own time alone would lose
    // to an older removal on import.
    let mut tag_stmt = conn.prepare(
        "SELECT t.name, t.changed_at,
                (SELECT MAX(at.changed_at) FROM article_tags at WHERE at.tag_id = t.id)
         FROM tags t
         ORDER BY t.name COLLATE NOCASE ASC, t.id ASC",
    )?;
    let tags = tag_stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (name, changed_at, latest_link_changed_at) in tags {
        let occurred_at = change_time(changed_at)?.max(change_time(latest_link_changed_at)?);
        operations.push(operation(
            sync_account_id,
            device_id,
            occurred_at,
            LocalSyncEntityKey::Tag {
                normalized_name: normalize_tag_name(&name)?,
            },
            LocalSyncAction::AddTag { display_name: name },
        ));
    }
    operations.extend(tag_removal_operations(conn, sync_account_id, device_id)?);

    let mut article_tag_stmt = conn.prepare(
        "SELECT f.url, a.remote_id, a.url, a.title, t.name, at.changed_at
         FROM article_tags at
         JOIN articles a ON a.id = at.article_id
         JOIN feeds f ON f.id = a.feed_id
         JOIN tags t ON t.id = at.tag_id
         WHERE f.account_id = ?1
         ORDER BY f.url ASC, a.id ASC, t.name COLLATE NOCASE ASC",
    )?;
    let article_tags = article_tag_stmt
        .query_map(params![account_id.0], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, Option<String>>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (feed_url, guid, url, title, tag_name, changed_at) in article_tags {
        let article_key = generate_local_sync_article_key(
            sync_account_id,
            &feed_url,
            LocalSyncEntryIdentity { guid, url, title },
        )?
        .key;
        operations.push(operation(
            sync_account_id,
            device_id,
            change_time(changed_at)?,
            LocalSyncEntityKey::ArticleTag {
                article_key,
                normalized_tag_name: normalize_tag_name(&tag_name)?,
            },
            LocalSyncAction::AddArticleTag,
        ));
    }

    operations.extend(article_tag_removal_operations(
        conn,
        account_id,
        sync_account_id,
        device_id,
    )?);

    let mut mute_stmt = conn.prepare(
        "SELECT keyword, scope, updated_at
         FROM mute_keywords
         ORDER BY lower(trim(keyword)) ASC, scope ASC, id ASC",
    )?;
    let mute_keywords = mute_stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (keyword, scope, updated_at) in mute_keywords {
        operations.push(operation(
            sync_account_id,
            device_id,
            change_time(Some(updated_at))?,
            LocalSyncEntityKey::MuteKeyword {
                normalized_keyword: normalize_mute_keyword(&keyword)?,
                scope,
            },
            LocalSyncAction::UpsertMuteKeyword,
        ));
    }

    operations.extend(mute_keyword_removal_operations(
        conn,
        sync_account_id,
        device_id,
    )?);

    Ok(operations)
}

/// Legacy or untouched state without a recorded change time exports at the epoch.
pub(super) fn change_time(changed_at: Option<String>) -> DomainResult<DateTime<Utc>> {
    let Some(changed_at) = changed_at else {
        return Ok(DateTime::UNIX_EPOCH);
    };
    DateTime::parse_from_rfc3339(&changed_at)
        .map(|parsed| parsed.with_timezone(&Utc))
        .map_err(|error| DomainError::Parse(format!("invalid change time {changed_at:?}: {error}")))
}

pub(super) fn operation(
    sync_account_id: &LocalSyncAccountId,
    device_id: &LocalSyncDeviceId,
    occurred_at: chrono::DateTime<Utc>,
    entity_key: LocalSyncEntityKey,
    action: LocalSyncAction,
) -> LocalAccountSyncOperation {
    LocalAccountSyncOperation {
        sync_account_id: sync_account_id.clone(),
        device_id: device_id.clone(),
        operation_id: LocalSyncOperationId::new(),
        occurred_at,
        entity_key,
        action,
    }
}
