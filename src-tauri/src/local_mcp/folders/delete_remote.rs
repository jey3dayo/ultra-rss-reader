use super::DeleteFolderPlan;
use crate::infra::provider::traits::FeedProvider;
use crate::local_mcp::protocol::Failure;
use crate::service::sync::freshrss::GReaderSession;

pub(in crate::local_mcp) async fn delete_remote(plan: &DeleteFolderPlan) -> Result<(), Failure> {
    let session = GReaderSession::establish(&plan.account)
        .await
        .map_err(|_| Failure::Unavailable)?;
    delete_with_session(plan, session).await
}

pub(in crate::local_mcp) async fn delete_with_session(
    plan: &DeleteFolderPlan,
    session: GReaderSession,
) -> Result<(), Failure> {
    let provider = session.provider();
    let members = provider
        .folder_subscription_count(&plan.remote_id)
        .await
        .map_err(|_| Failure::Unavailable)?;
    if members > 0 {
        return Err(Failure::PreviewChanged);
    }
    let folders = provider
        .get_folders()
        .await
        .map_err(|_| Failure::Unavailable)?;
    let mut listed = folders
        .iter()
        .filter(|remote| remote.remote_id == plan.remote_id);
    match (listed.next(), listed.next()) {
        (None, _) => Ok(()),
        (Some(remote), None) if remote.name == plan.raw_name => provider
            .delete_folder(&plan.remote_id)
            .await
            .map_err(|_| Failure::Unavailable),
        _ => Err(Failure::PreviewChanged),
    }
}
