use super::*;

#[cfg(test)]
pub(super) type TestRemoteRename =
    Arc<dyn Fn(&folders::RenameFolderPlan) -> Result<(), Failure> + Send + Sync>;

impl WorkerState {
    pub(super) fn apply_folder_rename(
        &self,
        plan: &Plan,
        rename: &folders::RenameFolderPlan,
        grant: &str,
        control: &Control,
        digest: &str,
    ) -> Result<serde_json::Value, Failure> {
        let account = &self.scope.account;
        if rename.changed() {
            self.rename_remote_folder(rename)?;
        }
        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
        let tx = Transaction::new_unchecked(manager.writer(), TransactionBehavior::Immediate)
            .map_err(|_| Failure::Unavailable)?;
        if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
            return Err(Failure::AccessDenied);
        }
        let (result, _) = plan.apply(&tx, account, grant, control, digest)?;
        tx.commit().map_err(|_| Failure::Unavailable)?;
        Ok(result)
    }

    fn rename_remote_folder(&self, rename: &folders::RenameFolderPlan) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_rename {
            return remote(rename);
        }
        Handle::current().block_on(folders::rename_remote(rename))
    }
}
