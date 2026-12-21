use rmcp::schemars;
use serde::{Deserialize, Serialize};

use super::{Control, Mutation};
use crate::domain::feed_tag::transfer::is_digest;
use crate::local_mcp::protocol::Failure;

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(in crate::local_mcp) struct Unsubscribe {
    pub(in crate::local_mcp) subscription_id: String,
    pub(in crate::local_mcp) change: Control,
}

impl Unsubscribe {
    pub(in crate::local_mcp) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_digest(&self.subscription_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::Unsubscribe {
            subscription_id: self.subscription_id.clone(),
        })
    }
}
