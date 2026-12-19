use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use rusqlite::Transaction;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use super::write::{Control, Mode, Mutation};
use crate::domain::{
    error::DomainError,
    feed_tag::{
        inbox::{Assignment, Decision, Receipt},
        transfer::{Additions, TagDefinition},
    },
};
use crate::infra::db::sqlite_feed_tag::{daily::Channel, inbox, transfer::apply_additions};
use crate::local_mcp::protocol::Failure;

pub(super) const MAX_PREVIEWS: usize = 32;
pub(super) const PREVIEW_TTL: Duration = Duration::from_secs(5 * 60);

#[derive(Default)]
pub(in crate::local_mcp) struct Writes {
    revoked: bool,
    previews: BTreeMap<(Uuid, Uuid), Preview>,
}

struct Preview {
    id: Uuid,
    mutation: Mutation,
    label_id: Option<String>,
    plan: Additions,
    created_at: Instant,
}

pub(super) fn request_digest(preview_id: Uuid, mutation: &Mutation) -> Result<String, Failure> {
    let input = serde_json::to_vec(&(preview_id, mutation)).map_err(|_| Failure::InvalidInput)?;
    Ok(hex::encode(Sha256::digest(input)))
}

fn unavailable(_: DomainError) -> Failure {
    Failure::Unavailable
}

impl Writes {
    pub(in crate::local_mcp) fn revoke(&mut self) {
        self.revoked = true;
        self.previews.clear();
    }

    pub(super) fn has_preview(&self, client: Uuid, control: &Control) -> bool {
        self.previews.iter().any(|((owner, id), preview)| {
            *owner == client
                && (*id == control.request_id || Some(preview.id) == control.preview_id)
        })
    }

    pub(in crate::local_mcp) fn call(
        &mut self,
        tx: &Transaction<'_>,
        channel: &Channel,
        receiver: &str,
        client: Uuid,
        control: &Control,
        mutation: Mutation,
    ) -> Result<(Value, bool), Failure> {
        if self.revoked {
            return Err(Failure::AccessDenied);
        }
        control.validate()?;
        self.previews
            .retain(|_, preview| preview.created_at.elapsed() <= PREVIEW_TTL);
        match control.mode {
            Mode::Preview => self
                .preview(
                    tx,
                    channel,
                    receiver,
                    (client, control.request_id),
                    mutation,
                )
                .map(|result| (result, false)),
            Mode::Apply => self.apply(tx, channel, receiver, client, control, mutation),
        }
    }

    fn preview(
        &mut self,
        tx: &Transaction<'_>,
        channel: &Channel,
        receiver: &str,
        preview_request: (Uuid, Uuid),
        mutation: Mutation,
    ) -> Result<Value, Failure> {
        if let Some(preview) = self.previews.get(&preview_request) {
            if preview.mutation != mutation {
                return Err(Failure::RequestIdConflict);
            }
            return Ok(preview.result());
        }
        if self.previews.len() >= MAX_PREVIEWS {
            return Err(Failure::Busy);
        }
        let label_id =
            matches!(mutation, Mutation::Create { .. }).then(|| Uuid::new_v4().to_string());
        let plan = match plan(tx, channel, receiver, &mutation, label_id.as_deref())? {
            Plan::Ready(plan) => plan,
            Plan::Blocked(result) => return Ok(result),
        };
        let preview = Preview {
            id: Uuid::new_v4(),
            mutation,
            label_id,
            plan,
            created_at: Instant::now(),
        };
        let value = preview.result();
        self.previews.insert(preview_request, preview);
        Ok(value)
    }

    fn apply(
        &mut self,
        tx: &Transaction<'_>,
        channel: &Channel,
        receiver: &str,
        client: Uuid,
        control: &Control,
        mutation: Mutation,
    ) -> Result<(Value, bool), Failure> {
        let preview_id = control.preview_id.ok_or(Failure::PreviewRequired)?;
        let request_id = format!("mcp:{}", control.request_id);
        let digest = request_digest(preview_id, &mutation)?;
        if let Some(record) =
            inbox::find_request(tx, &channel.account, &request_id).map_err(unavailable)?
        {
            if record.receiver.as_deref() != Some(receiver)
                || record.digest.as_deref() != Some(digest.as_str())
            {
                return Err(Failure::RequestIdConflict);
            }
            return serde_json::from_str(record.receipt.as_deref().ok_or(Failure::Unavailable)?)
                .map(|result| (result, false))
                .map_err(|_| Failure::Unavailable);
        }

        let (preview_request, preview) = self
            .previews
            .iter()
            .find(|((owner, _), preview)| *owner == client && preview.id == preview_id)
            .ok_or(Failure::PreviewRequired)?;
        let preview_request = *preview_request;
        if preview_request.1 == control.request_id {
            return Err(Failure::InvalidInput);
        }
        if preview.mutation != mutation {
            return Err(Failure::PreviewChanged);
        }
        let Plan::Ready(current) = plan(
            tx,
            channel,
            receiver,
            &mutation,
            preview.label_id.as_deref(),
        )?
        else {
            self.previews.remove(&preview_request);
            return Err(Failure::PreviewChanged);
        };
        if current != preview.plan {
            self.previews.remove(&preview_request);
            return Err(Failure::PreviewChanged);
        }
        let saved = apply_additions(tx, &channel.account, &current.tags, &current.links)
            .map_err(unavailable)?;
        if saved != current {
            return Err(Failure::PreviewChanged);
        }
        let result = json!({
            "status": "applied_to_this_device",
            "request_id": control.request_id,
            "label_id": preview.label_id,
            "labels_created": saved.tags.len(),
            "assignments_added": saved.links.len(),
        });
        inbox::record_request(
            tx,
            &channel.account,
            receiver,
            &request_id,
            &digest,
            &result.to_string(),
        )
        .map_err(unavailable)?;
        self.previews.remove(&preview_request);
        Ok((result, !saved.tags.is_empty() || !saved.links.is_empty()))
    }
}

impl Preview {
    fn result(&self) -> Value {
        json!({
            "status": "preview",
            "preview_id": self.id,
            "label_id": self.label_id,
            "labels_to_create": self.plan.tags.len(),
            "assignments_to_add": self.plan.links.len(),
        })
    }
}

enum Plan {
    Ready(Additions),
    Blocked(Value),
}

fn plan(
    tx: &Transaction<'_>,
    channel: &Channel,
    receiver: &str,
    mutation: &Mutation,
    label_id: Option<&str>,
) -> Result<Plan, Failure> {
    if inbox::held_for_private(tx, &channel.account).map_err(unavailable)? {
        return Err(Failure::Unavailable);
    }
    let (definitions, assignments) = match mutation {
        Mutation::Create { name } => (
            vec![TagDefinition {
                id: label_id.ok_or(Failure::InvalidInput)?.to_owned(),
                name: name.clone(),
            }],
            Vec::new(),
        ),
        Mutation::Assign {
            label_id,
            subscription_ids,
        } => (
            Vec::new(),
            subscription_ids
                .iter()
                .map(|subscription_id| Assignment {
                    tag_id: label_id.clone(),
                    subscription_id: subscription_id.clone(),
                })
                .collect(),
        ),
        _ => return Err(Failure::AccessDenied),
    };
    let mut receipt = Receipt::new("", receiver, Decision::Preview);
    match inbox::plan_additions(tx, channel, &definitions, &assignments, &mut receipt)
        .map_err(unavailable)?
    {
        Some(plan) => Ok(Plan::Ready(plan)),
        None if receipt.status == Decision::Unavailable => Err(Failure::Unavailable),
        None => Ok(Plan::Blocked(json!({
            "status": "blocked",
            "label_name_conflict": !receipt.conflicting_tag_ids.is_empty(),
            "unknown_label_ids": receipt.unknown_tag_ids,
            "unknown_subscription_ids": receipt.unknown_subscription_ids,
        }))),
    }
}
