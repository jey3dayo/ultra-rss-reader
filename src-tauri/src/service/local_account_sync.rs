use std::collections::HashSet;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::local_account_sync::{
    generate_local_sync_article_key, merge_local_account_sync_operations, normalize_feed_url,
    normalize_mute_keyword, normalize_tag_name, LocalAccountSyncOperation, LocalSyncAccountId,
    LocalSyncAction, LocalSyncDeviceId, LocalSyncEntityKey, LocalSyncEntryIdentity,
    LocalSyncOperationId,
};
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
use crate::infra::local_account_sync_files::{
    has_local_sync_operation_files, load_local_sync_operation_dir,
    next_local_sync_operation_sequence, write_local_sync_operation_file,
};
use crate::repository::local_account_sync_settings::{
    LocalAccountSyncSettings, LocalAccountSyncSettingsRepository,
};
use crate::service::local_account_sync_apply::{
    apply_local_account_sync_projection, LocalAccountSyncApplyReport,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalAccountSyncImportReport {
    pub loaded_operations: usize,
    pub foreign_operations_skipped: usize,
    pub applied_operations: usize,
    pub rejected_operations: usize,
    pub rejected_files: usize,
    pub conflicted_candidates: usize,
    pub applied: bool,
    pub apply_report: LocalAccountSyncApplyReport,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalAccountSyncExportReport {
    pub operations_written: usize,
}

pub fn import_local_account_sync_folder(
    db: &DbManager,
    account_id: &AccountId,
    sync_account_id: &LocalSyncAccountId,
    account_root: &Path,
) -> DomainResult<LocalAccountSyncImportReport> {
    let load_report = load_local_sync_operation_dir(account_root)?;
    let loaded_operations = load_report.operations.len();
    let operations = load_report
        .operations
        .into_iter()
        .filter(|operation| operation.sync_account_id == *sync_account_id)
        .collect::<Vec<_>>();
    let foreign_operations_skipped = loaded_operations - operations.len();
    let merge_result = merge_local_account_sync_operations(operations);
    let should_apply =
        load_report.rejected_files.is_empty() && load_report.conflicted_candidates.is_empty();
    let apply_report = if should_apply {
        apply_local_account_sync_projection(
            db,
            account_id,
            sync_account_id,
            &merge_result.projection,
        )?
    } else {
        LocalAccountSyncApplyReport::default()
    };

    Ok(LocalAccountSyncImportReport {
        loaded_operations,
        foreign_operations_skipped,
        applied_operations: merge_result.applied_operations,
        rejected_operations: merge_result.rejected_operations.len(),
        rejected_files: load_report.rejected_files.len(),
        conflicted_candidates: load_report.conflicted_candidates.len(),
        applied: should_apply,
        apply_report,
    })
}

/// Manual exports always write, even when the state is unchanged.
pub fn export_local_account_sync_folder(
    db: &DbManager,
    account_id: &AccountId,
    settings: &LocalAccountSyncSettings,
) -> DomainResult<LocalAccountSyncExportReport> {
    load_usable_export_snapshot(db, account_id, settings)?;
    let operations = build_current_state_operations(
        db,
        account_id,
        &settings.sync_account_id,
        &settings.device_id,
    )?;
    let entries = snapshot_entries(&operations);
    write_export_snapshot(
        db,
        account_id,
        settings,
        &encode_snapshot(&entries),
        &operations,
        write_local_sync_operation_file,
    )
}

pub fn export_local_account_sync_folder_if_changed(
    db: &DbManager,
    account_id: &AccountId,
    settings: &LocalAccountSyncSettings,
) -> DomainResult<Option<LocalAccountSyncExportReport>> {
    export_changed_operations(db, account_id, settings, write_local_sync_operation_file)
}

fn export_changed_operations(
    db: &DbManager,
    account_id: &AccountId,
    settings: &LocalAccountSyncSettings,
    write_operation: impl FnMut(&Path, &LocalAccountSyncOperation, u64) -> DomainResult<PathBuf>,
) -> DomainResult<Option<LocalAccountSyncExportReport>> {
    let operations = build_current_state_operations(
        db,
        account_id,
        &settings.sync_account_id,
        &settings.device_id,
    )?;
    let entries = snapshot_entries(&operations);
    let snapshot = encode_snapshot(&entries);
    let previous = load_usable_export_snapshot(db, account_id, settings)?;
    if previous.as_deref() == Some(snapshot.as_str()) {
        return Ok(None);
    }

    let exported: HashSet<&str> = previous.iter().flat_map(|text| text.lines()).collect();
    let changed = operations
        .iter()
        .zip(&entries)
        .filter_map(|(operation, entry)| (!exported.contains(entry.as_str())).then_some(operation));
    let report = write_export_snapshot(
        db,
        account_id,
        settings,
        &snapshot,
        changed,
        write_operation,
    )?;
    Ok((previous.is_none() || report.operations_written > 0).then_some(report))
}

fn load_usable_export_snapshot(
    db: &DbManager,
    account_id: &AccountId,
    settings: &LocalAccountSyncSettings,
) -> DomainResult<Option<String>> {
    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(db.writer());
    let previous = settings_repo.load_export_snapshot(account_id, settings)?;
    if previous
        .as_ref()
        .is_some_and(|snapshot| !snapshot.is_empty())
        && !has_local_sync_operation_files(
            Path::new(&settings.sync_folder_path),
            &settings.device_id,
        )?
    {
        // A retry must rebuild the history even if the failed attempt wrote some files.
        settings_repo.invalidate_export_snapshot(account_id, settings)?;
        return Ok(None);
    }
    Ok(previous)
}

fn write_export_snapshot<'a>(
    db: &DbManager,
    account_id: &AccountId,
    settings: &LocalAccountSyncSettings,
    snapshot: &str,
    operations: impl IntoIterator<Item = &'a LocalAccountSyncOperation>,
    mut write_operation: impl FnMut(&Path, &LocalAccountSyncOperation, u64) -> DomainResult<PathBuf>,
) -> DomainResult<LocalAccountSyncExportReport> {
    let account_root = Path::new(&settings.sync_folder_path);
    let mut operations_written = 0;
    let next_sequence = next_local_sync_operation_sequence(account_root, &settings.device_id)?;
    for (index, operation) in operations.into_iter().enumerate() {
        write_operation(account_root, operation, next_sequence + index as u64)?;
        operations_written += 1;
    }

    // A failed write must leave the previous snapshot available for retry.
    let tx = db.writer().unchecked_transaction()?;
    let settings_repo = SqliteLocalAccountSyncSettingsRepository::new(&tx);
    settings_repo.save_export_snapshot(
        account_id,
        settings,
        &snapshot_digest(snapshot),
        snapshot,
    )?;
    prune_orphan_article_tag_tombstones(&tx)?;
    tx.commit()?;
    Ok(LocalAccountSyncExportReport { operations_written })
}

/// Export skips article-tag tombstones whose article is gone, so nothing ever reads them again.
/// Other kinds stay: an old device returning later still needs them to avoid resurrecting values.
fn prune_orphan_article_tag_tombstones(conn: &Connection) -> DomainResult<()> {
    conn.execute(
        "DELETE FROM local_sync_tombstones
         WHERE kind = 'article_tag'
           AND NOT EXISTS (SELECT 1 FROM articles a WHERE a.id = local_sync_tombstones.key)",
        [],
    )?;
    Ok(())
}

fn snapshot_digest(snapshot: &str) -> String {
    hex::encode(Sha256::digest(snapshot.as_bytes()))
}

#[cfg(test)]
fn compute_local_account_sync_digest(operations: &[LocalAccountSyncOperation]) -> String {
    snapshot_digest(&encode_snapshot(&snapshot_entries(operations)))
}

fn encode_snapshot(entries: &[String]) -> String {
    let mut sorted: Vec<&str> = entries.iter().map(String::as_str).collect();
    sorted.sort_unstable();
    sorted.join("\n")
}

// Recorded change times distinguish a restored value from its previous export.
fn snapshot_entries(operations: &[LocalAccountSyncOperation]) -> Vec<String> {
    operations
        .iter()
        .map(|operation| {
            let recorded_change_time = matches!(
                operation.action,
                LocalSyncAction::SetRead { .. }
                    | LocalSyncAction::SetStarred { .. }
                    | LocalSyncAction::UpsertFolder { .. }
                    | LocalSyncAction::UpsertFeed { .. }
                    | LocalSyncAction::AddTag { .. }
                    | LocalSyncAction::RemoveTag
                    | LocalSyncAction::AddArticleTag
                    | LocalSyncAction::RemoveArticleTag
                    | LocalSyncAction::UpsertMuteKeyword
                    | LocalSyncAction::RemoveMuteKeyword
            )
            .then_some(operation.occurred_at);
            serde_json::to_string(&(
                &operation.entity_key,
                &operation.action,
                recorded_change_time,
            ))
            .expect("local account sync entity key and action should serialize")
        })
        .collect()
}

fn build_current_state_operations(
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

/// Tombstones whose name exists again are skipped: the triggers normally clear them, and the
/// live value must not be exported as removed.
fn tag_removal_operations(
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
fn article_tag_removal_operations(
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

fn mute_keyword_removal_operations(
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

/// A value that was never changed on this device exports as the epoch, so any recorded change on
/// another device wins on import.
fn change_time(changed_at: Option<String>) -> DomainResult<DateTime<Utc>> {
    let Some(changed_at) = changed_at else {
        return Ok(DateTime::UNIX_EPOCH);
    };
    DateTime::parse_from_rfc3339(&changed_at)
        .map(|parsed| parsed.with_timezone(&Utc))
        .map_err(|error| DomainError::Parse(format!("invalid change time {changed_at:?}: {error}")))
}

fn operation(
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

#[cfg(test)]
mod tests;
