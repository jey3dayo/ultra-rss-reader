use super::RenamePlan;
use crate::infra::provider::traits::FeedProvider;
use crate::local_mcp::protocol::Failure;
use crate::service::sync::freshrss::GReaderSession;

pub(in crate::local_mcp) struct RemoteRename {
    action: Option<(GReaderSession, String, String)>,
}

impl RemoteRename {
    pub(in crate::local_mcp) async fn send(self) -> Result<(), Failure> {
        let Some((session, remote_id, new_name)) = self.action else {
            return Ok(());
        };
        session
            .provider()
            .edit_subscription(&remote_id, Some(&new_name), None, None)
            .await
            .map_err(|_| Failure::Unavailable)
    }
}

pub(in crate::local_mcp) async fn prepare_remote_rename(
    plan: &RenamePlan,
) -> Result<RemoteRename, Failure> {
    if !plan.changed() {
        return Ok(RemoteRename { action: None });
    }
    let Some(remote_id) = plan.remote_id() else {
        return Ok(RemoteRename { action: None });
    };
    let session = GReaderSession::establish(plan.account())
        .await
        .map_err(|_| Failure::Unavailable)?;
    prepare_with_session(plan, session, remote_id).await
}

async fn prepare_with_session(
    plan: &RenamePlan,
    session: GReaderSession,
    remote_id: &str,
) -> Result<RemoteRename, Failure> {
    if !plan.changed() {
        return Ok(RemoteRename { action: None });
    }
    Ok(RemoteRename {
        action: Some((session, remote_id.to_owned(), plan.new_name().to_owned())),
    })
}

#[cfg(test)]
pub(in crate::local_mcp) async fn rename_with_session(
    plan: &RenamePlan,
    session: GReaderSession,
) -> Result<(), Failure> {
    let Some(remote_id) = plan.remote_id() else {
        return Ok(());
    };
    prepare_with_session(plan, session, remote_id)
        .await?
        .send()
        .await
}
