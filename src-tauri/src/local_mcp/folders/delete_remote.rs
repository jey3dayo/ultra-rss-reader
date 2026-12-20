use super::DeleteFolderPlan;
use crate::local_mcp::protocol::Failure;
use crate::service::sync::freshrss::GReaderSession;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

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
    let entries = provider
        .label_entries()
        .await
        .map_err(|_| Failure::Unavailable)?;
    let wanted = fold(&plan.raw_name);
    let mut related = entries
        .iter()
        .filter(|entry| entry.remote_id == plan.remote_id || fold(&entry.name) == wanted);
    match (related.next(), related.next()) {
        (None, _) => Ok(()),
        (Some(entry), None)
            if entry.remote_id == plan.remote_id
                && entry.name == plan.raw_name
                && entry.kind.as_deref() == Some("folder") =>
        {
            provider
                .delete_folder(&plan.remote_id)
                .await
                .map_err(|_| Failure::Unavailable)
        }
        _ => Err(Failure::PreviewChanged),
    }
}

fn fold(name: &str) -> String {
    name.nfd()
        .filter(|ch| !is_combining_mark(*ch))
        .flat_map(char::to_lowercase)
        .collect()
}
