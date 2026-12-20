use rusqlite::{Connection, Transaction};
use serde_json::{json, Value};

use super::{metadata::safe_text, protocol::Failure};
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct DeletePlan {
    id: String,
    name: String,
    assignments: usize,
}

pub(super) fn plan(
    conn: &Connection,
    account: &str,
    label_id: &str,
) -> Result<DeletePlan, Failure> {
    let tags = SqliteFeedTagRepository::new(conn, account)
        .and_then(|repo| repo.list())
        .map_err(|_| Failure::Unavailable)?;
    let tag = tags
        .into_iter()
        .find(|tag| tag.id == label_id)
        .ok_or(Failure::InvalidInput)?;
    Ok(DeletePlan {
        assignments: tag.feed_ids.len(),
        id: tag.id,
        name: tag.name,
    })
}

impl DeletePlan {
    pub(super) fn summary(&self) -> Value {
        json!({
            "label_id": self.id,
            "label_name": safe_text(self.name.clone()),
            "labels_to_delete": 1,
            "assignments_to_remove": self.assignments,
        })
    }

    pub(super) fn apply(&self, tx: &Transaction<'_>, account: &str) -> Result<Value, Failure> {
        SqliteFeedTagRepository::delete_in_transaction(tx, account, &self.id)
            .map_err(|_| Failure::Unavailable)?;
        Ok(json!({
            "label_id": self.id,
            "labels_deleted": 1,
            "assignments_removed": self.assignments,
        }))
    }
}
