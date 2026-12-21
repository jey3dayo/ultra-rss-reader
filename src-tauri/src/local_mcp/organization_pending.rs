use rusqlite::{params, Transaction};
use uuid::Uuid;

use super::{organization::Plan, protocol::Failure, write::Control};

pub(super) fn record_pending(
    tx: &Transaction<'_>,
    grant: &str,
    control: &Control,
    digest: &str,
    plan: &Plan,
) -> Result<(), Failure> {
    let recovery = match plan {
        Plan::Move(folder) => serde_json::to_string(&folder.recovery()),
        Plan::MoveBatch(batch) => serde_json::to_string(&batch.recovery()),
        Plan::RenameFolder(folder) => serde_json::to_string(&folder.recovery()),
        _ => return Err(Failure::InvalidInput),
    }
    .map_err(|_| Failure::Unavailable)?;
    tx.execute(
        "INSERT INTO local_mcp_pending_folder_moves (grant_id, request_id, request_digest, recovery)
         VALUES (?1, ?2, ?3, ?4)",
        params![grant, control.request_id.to_string(), digest, recovery],
    ).map_err(|_| Failure::Unavailable)?;
    Ok(())
}

pub(super) fn clear_pending(
    tx: &Transaction<'_>,
    grant: &str,
    request: Uuid,
) -> Result<(), Failure> {
    tx.execute(
        "DELETE FROM local_mcp_pending_folder_moves WHERE grant_id=?1 AND request_id=?2",
        params![grant, request.to_string()],
    )
    .map_err(|_| Failure::Unavailable)?;
    Ok(())
}
