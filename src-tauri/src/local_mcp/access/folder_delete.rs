use super::*;

#[cfg(test)]
pub(super) type TestRemoteDelete =
    Arc<dyn Fn(&folders::DeleteFolderPlan) -> Result<(), Failure> + Send + Sync>;

impl WorkerState {
    pub(super) fn apply_folder_delete(
        &self,
        plan: &Plan,
        delete: &folders::DeleteFolderPlan,
        grant: &str,
        control: &Control,
        digest: &str,
    ) -> Result<serde_json::Value, Failure> {
        let account = &self.scope.account;
        if !delete.deletable() {
            return Err(Failure::InvalidInput);
        }
        self.delete_remote_folder(delete)?;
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

    fn delete_remote_folder(&self, delete: &folders::DeleteFolderPlan) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_delete {
            return remote(delete);
        }
        Handle::current().block_on(folders::delete_remote(delete))
    }
}
