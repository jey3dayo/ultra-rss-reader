use rusqlite::{Connection, Transaction};
use serde_json::{json, Value};

use super::{metadata::safe_text, protocol::Failure};
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct RenamePlan {
    id: String,
    from: String,
    to: String,
    assignments: usize,
}

pub(super) fn plan(
    conn: &Connection,
    account: &str,
    label_id: &str,
    name: &str,
) -> Result<RenamePlan, Failure> {
    let tags = SqliteFeedTagRepository::new(conn, account)
        .and_then(|repo| repo.list())
        .map_err(|_| Failure::Unavailable)?;
    let tag = tags
        .iter()
        .find(|tag| tag.id == label_id)
        .ok_or(Failure::InvalidInput)?;
    let taken = tags
        .iter()
        .any(|other| other.id != tag.id && other.name.eq_ignore_ascii_case(name));
    if tag.name == name || taken {
        return Err(Failure::InvalidInput);
    }
    Ok(RenamePlan {
        id: tag.id.clone(),
        from: tag.name.clone(),
        to: name.to_owned(),
        assignments: tag.feed_ids.len(),
    })
}

impl RenamePlan {
    pub(super) fn summary(&self) -> Value {
        json!({
            "label_id": self.id,
            "label_name": safe_text(self.from.clone()),
            "new_name": safe_text(self.to.clone()),
            "labels_to_rename": 1,
            "assignments": self.assignments,
        })
    }

    pub(super) fn apply(&self, tx: &Transaction<'_>, account: &str) -> Result<Value, Failure> {
        SqliteFeedTagRepository::rename_in_transaction(tx, account, &self.id, &self.to)
            .map_err(|_| Failure::Unavailable)?;
        Ok(json!({
            "label_id": self.id,
            "label_name": safe_text(self.to.clone()),
            "labels_renamed": 1,
            "assignments_kept": self.assignments,
        }))
    }
}
