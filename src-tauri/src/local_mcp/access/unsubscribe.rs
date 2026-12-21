use super::*;
use crate::local_mcp::unsubscribe::UnsubscribePlan;

#[cfg(test)]
pub(super) type TestRemoteUnsubscribe = Arc<
    dyn Fn(&UnsubscribePlan, &mut dyn FnMut() -> Result<(), Failure>) -> Result<(), Failure>
        + Send
        + Sync,
>;

impl WorkerState {
    pub(super) fn execute_remote_unsubscribe(
        &self,
        plan: &UnsubscribePlan,
        persist: &mut dyn FnMut() -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_unsubscribe {
            return remote(plan, persist);
        }
        let runtime = Handle::current();
        let action = runtime.block_on(
            crate::local_mcp::unsubscribe::prepare_remote_unsubscribe(plan),
        )?;
        persist()?;
        runtime.block_on(action.send())
    }
}
