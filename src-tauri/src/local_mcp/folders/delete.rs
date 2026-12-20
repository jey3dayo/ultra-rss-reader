use rusqlite::{Connection, Transaction};
use serde_json::{json, Value};

use super::list;
use crate::domain::account::Account;
use crate::domain::provider::ProviderKind;
use crate::domain::types::{AccountId, FolderId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::local_mcp::protocol::Failure;
use crate::repository::account::AccountRepository;

#[derive(Clone)]
pub(in crate::local_mcp) struct DeleteFolderPlan {
    pub(in crate::local_mcp) id: String,
    name: String,
    key: FolderId,
    pub(super) raw_name: String,
    pub(super) remote_id: String,
    pub(super) account: Account,
    subscriptions: usize,
}

impl PartialEq for DeleteFolderPlan {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
            && self.key == other.key
            && self.raw_name == other.raw_name
            && self.remote_id == other.remote_id
            && self.subscriptions == other.subscriptions
            && self.account.id == other.account.id
            && self.account.kind == other.account.kind
            && self.account.server_url == other.account.server_url
            && self.account.username == other.account.username
    }
}
impl Eq for DeleteFolderPlan {}

pub(in crate::local_mcp) fn plan_delete(
    conn: &Connection,
    account: &str,
    folder_id: &str,
) -> Result<DeleteFolderPlan, Failure> {
    let account_row = SqliteAccountRepository::new(conn)
        .find_by_id(&AccountId(account.to_owned()))
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    if account_row.kind != ProviderKind::FreshRss {
        return Err(Failure::AccessDenied);
    }
    let folders = list(conn, account)?;
    let folder = folders
        .iter()
        .find(|folder| folder.id == folder_id)
        .ok_or(Failure::InvalidInput)?;
    let remote_id = folder.remote_id.clone().ok_or(Failure::InvalidInput)?;
    if folders.iter().any(|other| {
        other.key != folder.key && other.raw_name.to_lowercase() == folder.raw_name.to_lowercase()
    }) {
        return Err(Failure::InvalidInput);
    }
    let subscriptions: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM feeds WHERE account_id=?1 AND folder_id=?2",
            [account, &folder.key.0],
            |row| row.get(0),
        )
        .map_err(|_| Failure::Unavailable)?;
    Ok(DeleteFolderPlan {
        id: folder.id.clone(),
        name: folder.name.clone(),
        key: folder.key.clone(),
        raw_name: folder.raw_name.clone(),
        remote_id,
        account: account_row,
        subscriptions: usize::try_from(subscriptions).map_err(|_| Failure::Unavailable)?,
    })
}

impl DeleteFolderPlan {
    pub(in crate::local_mcp) fn deletable(&self) -> bool {
        self.subscriptions == 0
    }

    pub(in crate::local_mcp) fn summary(&self) -> Value {
        json!({
            "folder_id": self.id,
            "folder_name": self.name,
            "subscriptions_in_folder": self.subscriptions,
            "deletable": self.subscriptions == 0,
            "folders_to_delete": usize::from(self.subscriptions == 0),
        })
    }

    pub(in crate::local_mcp) fn result(&self) -> Value {
        json!({"folder_id": self.id, "folders_deleted": 1})
    }
}

pub(in crate::local_mcp) fn apply_delete(
    tx: &Transaction<'_>,
    expected: &DeleteFolderPlan,
) -> Result<(), Failure> {
    let current = plan_delete(tx, &expected.account.id.0, &expected.id).map_err(|error| {
        if error == Failure::InvalidInput {
            Failure::PreviewChanged
        } else {
            error
        }
    })?;
    if current != *expected {
        return Err(Failure::PreviewChanged);
    }
    if expected.subscriptions > 0 {
        return Err(Failure::InvalidInput);
    }
    tx.execute(
        "DELETE FROM folders WHERE id=?1 AND account_id=?2",
        [&expected.key.0, &expected.account.id.0],
    )
    .map_err(|_| Failure::Unavailable)?;
    Ok(())
}
