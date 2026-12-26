use crate::domain::provider::RemoteFolder;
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

fn no_remote_move() -> RemoteMove {
    RemoteMove {
        session: None,
        edits: Vec::new(),
    }
}

pub(in crate::local_mcp) async fn prepare_remote(
    plans: &[MovePlan],
    retry_pending: bool,
) -> Result<RemoteMove, Failure> {
    let Some(first) = plans.first() else {
        return Ok(no_remote_move());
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
        return Ok(no_remote_move());
    };
    let targets = resolve_targets(plans)?;
    let (all_memberships, folders) = fetch_remote_state(&session, &targets).await?;
    let destination_exists = folder_exists(&folders, &first.destination_folder);
    if !destination_available(&folders, first, destination_exists) {
        return Err(Failure::PreviewChanged);
    }
    let mut edits = Vec::new();
    for (plan, memberships) in plans.iter().zip(all_memberships) {
        if plan_needs_edit(
            plan,
            &memberships,
            &folders,
            destination_exists,
            retry_pending,
        )? {
            edits.push(plan.clone());
        }
    }
    Ok(RemoteMove {
        session: (!edits.is_empty()).then_some(session),
        edits,
    })
}

fn resolve_targets(plans: &[MovePlan]) -> Result<Vec<(&str, &str)>, Failure> {
    plans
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
        .collect()
}

async fn fetch_remote_state(
    session: &GReaderSession,
    targets: &[(&str, &str)],
) -> Result<(Vec<Vec<String>>, Vec<RemoteFolder>), Failure> {
    let provider = session.provider();
    let memberships = provider
        .subscription_folder_memberships(targets)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::PreviewChanged)?;
    let folders = provider
        .get_folders()
        .await
        .map_err(|_| Failure::Unavailable)?;
    Ok((memberships, folders))
}

fn folder_exists(folders: &[RemoteFolder], folder: &Folder) -> bool {
    folders
        .iter()
        .filter(|remote| {
            Some(&remote.remote_id) == folder.remote_id.as_ref() && remote.name == folder.raw_name
        })
        .count()
        == 1
}

fn destination_available(
    folders: &[RemoteFolder],
    first: &MovePlan,
    destination_exists: bool,
) -> bool {
    let destination = &first.destination_folder;
    destination_exists
        || (first.destination_created_locally
            && !folders
                .iter()
                .any(|remote| remote.name.to_lowercase() == destination.raw_name.to_lowercase()))
}

fn single_membership(memberships: &[String]) -> Result<Option<&str>, Failure> {
    match memberships {
        [] => Ok(None),
        [only] => Ok(Some(only.as_str())),
        _ => Err(Failure::PreviewChanged),
    }
}

fn source_folder_confirmed(
    plan: &MovePlan,
    current: Option<&str>,
    folders: &[RemoteFolder],
) -> bool {
    !plan.cache_reconciled
        && current
            == plan
                .current_folder
                .as_ref()
                .and_then(|f| f.remote_id.as_deref())
        && plan
            .current_folder
            .as_deref()
            .is_none_or(|folder| folder_exists(folders, folder))
}

fn plan_needs_edit(
    plan: &MovePlan,
    memberships: &[String],
    folders: &[RemoteFolder],
    destination_exists: bool,
    retry_pending: bool,
) -> Result<bool, Failure> {
    let current = single_membership(memberships)?;
    if (retry_pending || !plan.changed()) && current == plan.destination_folder.remote_id.as_deref()
    {
        if !destination_exists {
            return Err(Failure::PreviewChanged);
        }
        return Ok(false);
    }
    if !source_folder_confirmed(plan, current, folders) {
        return Err(Failure::PreviewChanged);
    }
    Ok(true)
}
