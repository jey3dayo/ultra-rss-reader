use super::*;
use crate::local_mcp::unsubscribe::UnsubscribePlan;

#[cfg(test)]
pub(super) type TestRemoteUnsubscribe = Arc<
    dyn Fn(&UnsubscribePlan, bool, &mut dyn FnMut() -> Result<(), Failure>) -> Result<(), Failure>
        + Send
        + Sync,
>;

pub(super) fn run_remote_action(
    preview_matches: bool,
    will_send: bool,
    persist: &mut dyn FnMut() -> Result<(), Failure>,
) -> Result<(), Failure> {
    if !will_send {
        return Ok(());
    }
    if !preview_matches {
        return Err(Failure::PreviewChanged);
    }
    persist()
}

impl WorkerState {
    pub(super) fn execute_remote_unsubscribe(
        &self,
        plan: &UnsubscribePlan,
        preview_matches: bool,
        persist: &mut dyn FnMut() -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_unsubscribe {
            return remote(plan, preview_matches, persist);
        }
        let runtime = Handle::current();
        let action = runtime.block_on(
            crate::local_mcp::unsubscribe::prepare_remote_unsubscribe(plan),
        )?;
        run_remote_action(preview_matches, action.will_send(), persist)?;
        runtime.block_on(action.send())
    }
}
