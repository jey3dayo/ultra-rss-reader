use crate::infra::provider::traits::FeedProvider;
use crate::local_mcp::protocol::Failure;
use crate::service::sync::freshrss::GReaderSession;

use super::{Folder, MovePlan};

pub(in crate::local_mcp) struct RemoteMove {
    session: Option<GReaderSession>,
    edits: Vec<MovePlan>,
}

impl RemoteMove {
    pub(in crate::local_mcp) async fn send(self) -> Result<(), Failure> {
        let Some(session) = self.session else {
            return Ok(());
        };
        for plan in self.edits {
            session
                .move_subscription(
                    plan.target
                        .remote_id
                        .as_deref()
                        .ok_or(Failure::InvalidInput)?,
                    Some(&plan.destination_folder.raw_name),
                    plan.current_folder.as_ref().map(|f| f.raw_name.as_str()),
                )
                .await
                .map_err(|_| Failure::Unavailable)?;
        }
        Ok(())
    }
}

pub(in crate::local_mcp) async fn prepare_remote(
    plans: &[MovePlan],
    retry_pending: bool,
) -> Result<RemoteMove, Failure> {
    let Some(first) = plans.first() else {
        return Ok(RemoteMove {
            session: None,
            edits: Vec::new(),
        });
    };
    let session = GReaderSession::establish(&first.target.account)
        .await
        .map_err(|_| Failure::Unavailable)?;
    prepare_with_session(plans, retry_pending, session).await
}

pub(in crate::local_mcp) async fn prepare_with_session(
    plans: &[MovePlan],
    retry_pending: bool,
    session: GReaderSession,
) -> Result<RemoteMove, Failure> {
    let Some(first) = plans.first() else {
        return Ok(RemoteMove {
            session: None,
            edits: Vec::new(),
        });
    };
    let targets = plans
        .iter()
        .map(|plan| {
            Ok((
                plan.target
                    .remote_id
                    .as_deref()
                    .ok_or(Failure::InvalidInput)?,
                plan.target.url.as_str(),
            ))
        })
        .collect::<Result<Vec<_>, Failure>>()?;
    let provider = session.provider();
    let all_memberships = provider
        .subscription_folder_memberships(&targets)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::PreviewChanged)?;
    let folders = provider
        .get_folders()
        .await
        .map_err(|_| Failure::Unavailable)?;
    let exists = |folder: &Folder| {
        folders
            .iter()
            .filter(|remote| {
                Some(&remote.remote_id) == folder.remote_id.as_ref()
                    && remote.name == folder.raw_name
            })
            .count()
            == 1
    };
    let destination = &first.destination_folder;
    let destination_exists = exists(destination);
    let destination_pending_create = !destination_exists
        && first.destination_created_locally
        && !folders
            .iter()
            .any(|remote| remote.name.to_lowercase() == destination.raw_name.to_lowercase());
    if !destination_exists && !destination_pending_create {
        return Err(Failure::PreviewChanged);
    }
    let mut edits = Vec::new();
    for (plan, memberships) in plans.iter().zip(all_memberships) {
        let current = match memberships.as_slice() {
            [] => None,
            [only] => Some(only.as_str()),
            _ => return Err(Failure::PreviewChanged),
        };
        if (retry_pending || !plan.changed())
            && current == plan.destination_folder.remote_id.as_deref()
        {
            if !destination_exists {
                return Err(Failure::PreviewChanged);
            }
            continue;
        }
        if plan.cache_reconciled
            || current
                != plan
                    .current_folder
                    .as_ref()
                    .and_then(|f| f.remote_id.as_deref())
            || plan
                .current_folder
                .as_deref()
                .is_some_and(|folder| !exists(folder))
        {
            return Err(Failure::PreviewChanged);
        }
        edits.push(plan.clone());
    }
    Ok(RemoteMove {
        session: (!edits.is_empty()).then_some(session),
        edits,
    })
}
