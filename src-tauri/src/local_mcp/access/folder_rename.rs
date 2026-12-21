use super::*;

#[cfg(test)]
pub(super) type TestRemoteRename =
    Arc<dyn Fn(&folders::RenameFolderPlan) -> Result<(), Failure> + Send + Sync>;

impl WorkerState {
    pub(super) fn execute_remote_rename(
        &self,
        rename: &folders::RenameFolderPlan,
        persist: &mut dyn FnMut() -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_rename {
            persist()?;
            return remote(rename);
        }
        let runtime = Handle::current();
        let action = runtime.block_on(folders::prepare_rename_remote(rename))?;
        persist()?;
        runtime.block_on(action.send())
    }
}
