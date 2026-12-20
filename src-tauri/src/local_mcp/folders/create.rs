use rusqlite::{params, Connection, Transaction};
use uuid::Uuid;

use super::opaque_id;
use crate::domain::provider::ProviderKind;
use crate::domain::types::{AccountId, FolderId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::local_mcp::{metadata::safe_text, protocol::Failure};
use crate::repository::account::AccountRepository;

#[derive(Clone, PartialEq, Eq)]
pub(in crate::local_mcp) struct CreateFolderPlan {
    pub(in crate::local_mcp) id: String,
    pub(in crate::local_mcp) name: String,
    account: String,
    key: FolderId,
    raw_name: String,
}

impl CreateFolderPlan {
    pub(in crate::local_mcp) fn key(&self) -> &str {
        &self.key.0
    }
}

pub(in crate::local_mcp) fn plan_create(
    conn: &Connection,
    account: &str,
    name: &str,
    key: Uuid,
) -> Result<CreateFolderPlan, Failure> {
    let account_row = SqliteAccountRepository::new(conn)
        .find_by_id(&AccountId(account.to_owned()))
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    if account_row.kind != ProviderKind::FreshRss {
        return Err(Failure::AccessDenied);
    }
    let lower = name.to_lowercase();
    let mut stmt = conn
        .prepare("SELECT name FROM folders WHERE account_id=?1 AND remote_id IS NOT NULL")
        .map_err(|_| Failure::Unavailable)?;
    let mut rows = stmt.query([account]).map_err(|_| Failure::Unavailable)?;
    while let Some(row) = rows.next().map_err(|_| Failure::Unavailable)? {
        let existing: String = row.get(0).map_err(|_| Failure::Unavailable)?;
        if existing.to_lowercase() == lower {
            return Err(Failure::InvalidInput);
        }
    }
    let key_str = key.to_string();
    Ok(CreateFolderPlan {
        id: opaque_id(account, &key_str),
        name: safe_text(name.to_owned()),
        account: account.to_owned(),
        key: FolderId(key_str),
        raw_name: name.to_owned(),
    })
}

pub(in crate::local_mcp) fn apply_create(
    tx: &Transaction<'_>,
    expected: &CreateFolderPlan,
    key: Uuid,
) -> Result<(), Failure> {
    let current = plan_create(tx, &expected.account, &expected.raw_name, key).map_err(|error| {
        if error == Failure::InvalidInput {
            Failure::PreviewChanged
        } else {
            error
        }
    })?;
    if current != *expected {
        return Err(Failure::PreviewChanged);
    }
    let next_sort_order: i32 = tx
        .query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM folders WHERE account_id=?1",
            [&expected.account],
            |row| row.get(0),
        )
        .map_err(|_| Failure::Unavailable)?;
    let remote_id = format!("user/-/label/{}", expected.raw_name);
    tx.execute(
        "INSERT INTO folders (id, account_id, remote_id, name, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            expected.key.0,
            expected.account,
            remote_id,
            expected.raw_name,
            next_sort_order,
        ],
    )
    .map_err(|_| Failure::Unavailable)?;
    Ok(())
}

pub(super) fn was_created_by_mcp(
    conn: &Connection,
    account: &str,
    folder_id: &str,
) -> Result<bool, Failure> {
    conn.query_row(
        "SELECT EXISTS(
            SELECT 1
            FROM local_mcp_organization_receipts r
            JOIN local_mcp_organization_grants g ON g.grant_id = r.grant_id
            WHERE g.account_id = ?1
              AND json_valid(r.result)
              AND json_extract(r.result, '$.folders_created') = 1
              AND json_extract(r.result, '$.folder_id') = ?2
        )",
        params![account, folder_id],
        |row| row.get(0),
    )
    .map_err(|_| Failure::Unavailable)
}
