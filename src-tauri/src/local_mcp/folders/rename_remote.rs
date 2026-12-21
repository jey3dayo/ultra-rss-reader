use super::{fold, RenameFolderPlan};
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
            .rename_folder(&remote_id, &new_name)
            .await
            .map_err(|_| Failure::Unavailable)
    }
}

pub(in crate::local_mcp) async fn prepare_rename_remote(
    plan: &RenameFolderPlan,
) -> Result<RemoteRename, Failure> {
    if !plan.changed() {
        return Ok(RemoteRename { action: None });
    }
    let session = GReaderSession::establish(&plan.account)
        .await
        .map_err(|_| Failure::Unavailable)?;
    prepare_with_session(plan, session).await
}

async fn prepare_with_session(
    plan: &RenameFolderPlan,
    session: GReaderSession,
) -> Result<RemoteRename, Failure> {
    if !plan.changed() {
        return Ok(RemoteRename { action: None });
    }
    let provider = session.provider();
    let _ = provider
        .folder_subscription_count(&plan.remote_id)
        .await
        .map_err(|_| Failure::Unavailable)?;
    let entries = provider
        .label_entries()
        .await
        .map_err(|_| Failure::Unavailable)?;
    let old_name = fold(&plan.raw_name);
    let new_name = fold(&plan.new_name);
    let new_related = entries
        .iter()
        .filter(|entry| entry.remote_id == plan.new_remote_id || fold(&entry.name) == new_name)
        .collect::<Vec<_>>();
    if new_related.len() == 1
        && new_related[0].remote_id == plan.new_remote_id
        && new_related[0].name == plan.new_name
        && new_related[0].kind.as_deref() == Some("folder")
    {
        let new_entry = new_related[0];
        let old_still_present = entries.iter().any(|entry| {
            (entry.remote_id == plan.remote_id || fold(&entry.name) == old_name)
                && !std::ptr::eq(entry, new_entry)
        });
        if old_still_present {
            return Err(Failure::PreviewChanged);
        }
        return Ok(RemoteRename { action: None });
    }
    let mut old_matches = entries
        .iter()
        .filter(|entry| entry.remote_id == plan.remote_id || fold(&entry.name) == old_name);
    let old = match (old_matches.next(), old_matches.next()) {
        (Some(entry), None)
            if entry.remote_id == plan.remote_id
                && entry.name == plan.raw_name
                && entry.kind.as_deref() == Some("folder") =>
        {
            entry
        }
        _ => return Err(Failure::PreviewChanged),
    };
    let conflict = entries.iter().any(|entry| {
        entry.remote_id != old.remote_id
            && (entry.remote_id == plan.new_remote_id || fold(&entry.name) == new_name)
    });
    if conflict {
        return Err(Failure::PreviewChanged);
    }
    Ok(RemoteRename {
        action: Some((session, plan.remote_id.clone(), plan.new_name.clone())),
    })
}

#[cfg(test)]
pub(in crate::local_mcp) async fn rename_with_session(
    plan: &RenameFolderPlan,
    session: GReaderSession,
) -> Result<(), Failure> {
    prepare_with_session(plan, session).await?.send().await
}
