use rusqlite::{Connection, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{fold, list, Folder};
use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::domain::types::{AccountId, FolderId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
use crate::local_mcp::{metadata::safe_text, protocol::Failure};
use crate::repository::account::AccountRepository;

#[derive(Clone)]
pub(in crate::local_mcp) struct RenameFolderPlan {
    pub(in crate::local_mcp) id: String,
    name: String,
    key: FolderId,
    pub(super) raw_name: String,
    pub(super) new_name: String,
    pub(super) remote_id: String,
    pub(super) new_remote_id: String,
    pub(super) account: Account,
    subscriptions: usize,
}

impl PartialEq for RenameFolderPlan {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
            && self.key == other.key
            && self.raw_name == other.raw_name
            && self.new_name == other.new_name
            && self.remote_id == other.remote_id
            && self.new_remote_id == other.new_remote_id
            && self.subscriptions == other.subscriptions
            && self.account.id == other.account.id
            && self.account.kind == other.account.kind
            && self.account.server_url == other.account.server_url
            && self.account.username == other.account.username
    }
}
impl Eq for RenameFolderPlan {}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq)]
pub(in crate::local_mcp) struct RenameRecovery {
    key: FolderId,
    raw_name: String,
    remote_id: String,
    new_name: String,
    new_remote_id: String,
}

fn rename_account(conn: &Connection, account: &str) -> Result<Account, Failure> {
    let account_row = SqliteAccountRepository::new(conn)
        .find_by_id(&AccountId(account.to_owned()))
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    if account_row.kind != ProviderKind::FreshRss {
        return Err(Failure::AccessDenied);
    }
    Ok(account_row)
}

pub(in crate::local_mcp) fn plan_rename(
    conn: &Connection,
    account: &str,
    folder_id: &str,
    name: &str,
) -> Result<RenameFolderPlan, Failure> {
    let account_row = rename_account(conn, account)?;
    let folders = list(conn, account)?;
    let folder = folders
        .iter()
        .find(|folder| folder.id == folder_id)
        .ok_or(Failure::InvalidInput)?;
    let remote_id = folder.remote_id.clone().ok_or(Failure::InvalidInput)?;
    if folder.raw_name != name {
        let wanted = fold(name);
        if folders
            .iter()
            .any(|other| other.key != folder.key && fold(&other.raw_name) == wanted)
        {
            return Err(Failure::InvalidInput);
        }
        let tags = SqliteFeedTagRepository::new(conn, account)
            .and_then(|repo| repo.list())
            .map_err(|_| Failure::Unavailable)?;
        if tags.iter().any(|tag| fold(&tag.name) == wanted) {
            return Err(Failure::InvalidInput);
        }
    }
    let subscriptions: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM feeds WHERE account_id=?1 AND folder_id=?2",
            [account, &folder.key.0],
            |row| row.get(0),
        )
        .map_err(|_| Failure::Unavailable)?;
    Ok(RenameFolderPlan {
        id: folder.id.clone(),
        name: folder.name.clone(),
        key: folder.key.clone(),
        raw_name: folder.raw_name.clone(),
        new_name: name.to_owned(),
        new_remote_id: format!("user/-/label/{name}"),
        remote_id,
        account: account_row,
        subscriptions: usize::try_from(subscriptions).map_err(|_| Failure::Unavailable)?,
    })
}

impl RenameFolderPlan {
    pub(in crate::local_mcp) fn changed(&self) -> bool {
        self.raw_name != self.new_name
    }

    pub(in crate::local_mcp) fn recovery(&self) -> RenameRecovery {
        RenameRecovery {
            key: self.key.clone(),
            raw_name: self.raw_name.clone(),
            remote_id: self.remote_id.clone(),
            new_name: self.new_name.clone(),
            new_remote_id: self.new_remote_id.clone(),
        }
    }

    pub(in crate::local_mcp) fn summary(&self) -> Value {
        json!({
            "folder_id": self.id,
            "folder_name": self.name,
            "new_name": safe_text(self.new_name.clone()),
            "subscriptions_in_folder": self.subscriptions,
            "folders_to_rename": usize::from(self.changed()),
        })
    }

    pub(in crate::local_mcp) fn result(&self) -> Value {
        json!({
            "folder_id": self.id,
            "folder_name": safe_text(self.new_name.clone()),
            "folders_renamed": usize::from(self.changed()),
            "subscriptions_kept": self.subscriptions,
        })
    }
}

fn plan_rename_or_changed(
    conn: &Connection,
    account: &str,
    folder_id: &str,
    name: &str,
) -> Result<RenameFolderPlan, Failure> {
    plan_rename(conn, account, folder_id, name).map_err(|error| {
        if error == Failure::InvalidInput {
            Failure::PreviewChanged
        } else {
            error
        }
    })
}

fn is_settled(folder: &Folder, name: &str, recovery: &RenameRecovery) -> bool {
    folder.raw_name == name && folder.remote_id.as_deref() == Some(recovery.new_remote_id.as_str())
}

fn is_pending_old(folder: &Folder, recovery: &RenameRecovery) -> bool {
    folder.key == recovery.key
        && folder.raw_name == recovery.raw_name
        && folder.remote_id.as_deref() == Some(recovery.remote_id.as_str())
}

fn require_settled_plan(
    plan: RenameFolderPlan,
    recovery: &RenameRecovery,
) -> Result<RenameFolderPlan, Failure> {
    if plan.changed() || plan.remote_id != recovery.new_remote_id {
        return Err(Failure::PreviewChanged);
    }
    Ok(plan)
}

fn resume_existing_folder(
    conn: &Connection,
    account: &str,
    folder_id: &str,
    name: &str,
    recovery: &RenameRecovery,
    original: &Folder,
) -> Result<RenameFolderPlan, Failure> {
    let settled = is_settled(original, name, recovery);
    if !settled && !is_pending_old(original, recovery) {
        return Err(Failure::PreviewChanged);
    }
    let plan = plan_rename_or_changed(conn, account, folder_id, name)?;
    if settled {
        return require_settled_plan(plan, recovery);
    }
    if plan.recovery() != *recovery {
        return Err(Failure::PreviewChanged);
    }
    Ok(plan)
}

fn resume_renamed_folder(
    conn: &Connection,
    account: &str,
    name: &str,
    recovery: &RenameRecovery,
    folders: &[Folder],
) -> Result<RenameFolderPlan, Failure> {
    let settled = folders
        .iter()
        .find(|folder| is_settled(folder, name, recovery))
        .ok_or(Failure::PreviewChanged)?;
    let plan = plan_rename_or_changed(conn, account, &settled.id, name)?;
    require_settled_plan(plan, recovery)
}

pub(in crate::local_mcp) fn resume_rename(
    conn: &Connection,
    account: &str,
    folder_id: &str,
    name: &str,
    recovery: &RenameRecovery,
) -> Result<RenameFolderPlan, Failure> {
    rename_account(conn, account)?;
    let folders = list(conn, account)?;
    match folders.iter().find(|folder| folder.id == folder_id) {
        Some(original) => {
            resume_existing_folder(conn, account, folder_id, name, recovery, original)
        }
        None => resume_renamed_folder(conn, account, name, recovery, &folders),
    }
}

pub(in crate::local_mcp) fn apply_rename(
    tx: &Transaction<'_>,
    expected: &RenameFolderPlan,
) -> Result<(), Failure> {
    let current = plan_rename(tx, &expected.account.id.0, &expected.id, &expected.new_name)
        .map_err(|error| {
            if error == Failure::InvalidInput {
                Failure::PreviewChanged
            } else {
                error
            }
        })?;
    if current != *expected {
        return Err(Failure::PreviewChanged);
    }
    if !expected.changed() {
        return Ok(());
    }
    let updated = tx
        .execute(
            "UPDATE folders SET name=?1, remote_id=?2 WHERE id=?3 AND account_id=?4",
            [
                &expected.new_name,
                &expected.new_remote_id,
                &expected.key.0,
                &expected.account.id.0,
            ],
        )
        .map_err(|_| Failure::Unavailable)?;
    if updated != 1 {
        return Err(Failure::PreviewChanged);
    }
    Ok(())
}
