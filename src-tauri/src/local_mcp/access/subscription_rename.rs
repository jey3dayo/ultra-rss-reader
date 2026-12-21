use super::*;
use crate::commands::dto::{AppError, AppErrorKind};
use crate::local_mcp::subscription_rename::RenamePlan;

#[cfg(test)]
pub(super) type TestRemoteSubscriptionRename =
    Arc<dyn Fn(&RenamePlan) -> Result<(), Failure> + Send + Sync>;

impl WorkerState {
    pub(super) fn execute_remote_subscription_rename(
        &self,
        rename: &RenamePlan,
    ) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_subscription_rename {
            return remote(rename);
        }
        let runtime = Handle::current();
        runtime
            .block_on(
                crate::commands::feed_commands::rename_feed_with_remote_sync_boundary(
                    self.db.as_ref(),
                    self.syncing.as_ref(),
                    rename.feed_id().to_owned(),
                    rename.new_name().to_owned(),
                ),
            )
            .map_err(|error| match error {
                AppError::UserVisibleWithKind {
                    kind: AppErrorKind::DatabaseMaintenanceBusy,
                    ..
                } => Failure::Busy,
                _ => Failure::Unavailable,
            })
    }
}
