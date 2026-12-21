use super::*;
use crate::local_mcp::subscription_rename::RenamePlan;

#[cfg(test)]
pub(super) type TestRemoteSubscriptionRename = Arc<
    dyn Fn(&RenamePlan, &mut dyn FnMut() -> Result<(), Failure>) -> Result<(), Failure>
        + Send
        + Sync,
>;

impl WorkerState {
    pub(super) fn execute_remote_subscription_rename(
        &self,
        rename: &RenamePlan,
        persist: &mut dyn FnMut() -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_subscription_rename {
            return remote(rename, persist);
        }
        let runtime = Handle::current();
        let action = runtime
            .block_on(crate::local_mcp::subscription_rename::prepare_remote_rename(rename))?;
        persist()?;
        runtime.block_on(action.send())
    }
}
