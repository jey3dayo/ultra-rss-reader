use std::time::Duration;

use sha2::{Digest, Sha256};
use uuid::Uuid;

use super::write::Mutation;
use crate::local_mcp::protocol::Failure;

pub(super) const MAX_PREVIEWS: usize = 32;
pub(super) const PREVIEW_TTL: Duration = Duration::from_secs(5 * 60);

pub(super) fn request_digest(preview_id: Uuid, mutation: &Mutation) -> Result<String, Failure> {
    let input = serde_json::to_vec(&(preview_id, mutation)).map_err(|_| Failure::InvalidInput)?;
    Ok(hex::encode(Sha256::digest(input)))
}
