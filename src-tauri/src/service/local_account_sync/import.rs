use std::path::Path;

use crate::domain::error::DomainResult;
use crate::domain::local_account_sync::{merge_local_account_sync_operations, LocalSyncAccountId};
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_local_account_sync_settings::SqliteLocalAccountSyncSettingsRepository;
use crate::infra::local_account_sync_files::load_local_sync_operation_dir;
use crate::repository::local_account_sync_settings::LocalAccountSyncSettingsRepository;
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
        let report = apply_local_account_sync_projection(
            db,
            account_id,
            sync_account_id,
            &merge_result.projection,
        )?;
        SqliteLocalAccountSyncSettingsRepository::new(db.writer()).mark_synced(account_id)?;
        report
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
