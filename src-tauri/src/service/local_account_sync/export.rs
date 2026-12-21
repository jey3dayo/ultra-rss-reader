use std::collections::HashSet;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use sha2::{Digest, Sha256};

use super::operations::build_current_state_operations;
use crate::domain::error::DomainResult;
use crate::domain::local_account_sync::{LocalAccountSyncOperation, LocalSyncAction};
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
use crate::infra::local_account_sync_files::{
    has_local_sync_operation_files, next_local_sync_operation_sequence,
    write_local_sync_operation_file,
};
use crate::repository::local_account_sync_settings::{
    LocalAccountSyncSettings, LocalAccountSyncSettingsRepository,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalAccountSyncExportReport {
    pub operations_written: usize,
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

pub fn pending_local_account_sync_operation_count(
    db: &DbManager,
    account_id: &AccountId,
    settings: &LocalAccountSyncSettings,
) -> DomainResult<usize> {
    let operations = build_current_state_operations(
        db,
        account_id,
        &settings.sync_account_id,
        &settings.device_id,
    )?;
    let entries = snapshot_entries(&operations);
    let previous = SqliteLocalAccountSyncSettingsRepository::new(db.reader())
        .load_export_snapshot(account_id, settings)?;
    let exported: HashSet<&str> = previous.iter().flat_map(|text| text.lines()).collect();
    Ok(entries
        .iter()
        .filter(|entry| !exported.contains(entry.as_str()))
        .count())
}

pub(super) fn export_changed_operations(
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
        SqliteLocalAccountSyncSettingsRepository::new(db.writer()).mark_synced(account_id)?;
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
    settings_repo.mark_synced(account_id)?;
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
pub(super) fn compute_local_account_sync_digest(
    operations: &[LocalAccountSyncOperation],
) -> String {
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
