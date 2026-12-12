use crate::commands::dto::{
    sync_issue_owner_for_app_error, AccountSyncError, AccountSyncFailureReason, AppError,
    SyncIssueOwner,
};
use crate::commands::sync_providers::SessionError;
use crate::domain::account::Account;

#[derive(Debug)]
pub(crate) struct SyncFailure {
    pub(crate) error: AppError,
    owner: SyncIssueOwner,
    reason: Option<AccountSyncFailureReason>,
}

impl SyncFailure {
    #[cfg(test)]
    pub(crate) fn owner(&self) -> SyncIssueOwner {
        self.owner
    }

    pub(crate) fn to_account_sync_error(&self, account: &Account) -> AccountSyncError {
        AccountSyncError {
            account_id: account.id.as_ref().to_string(),
            account_name: account.name.clone(),
            action_owner: Some(self.owner),
            reason: self.reason,
            message: self.error.to_string(),
        }
    }
}

impl From<SessionError> for SyncFailure {
    fn from(session_error: SessionError) -> Self {
        match session_error {
            SessionError::Credential(error) => Self {
                owner: SyncIssueOwner::Credential,
                reason: None,
                error,
            },
            SessionError::CredentialsRejected(error) => Self {
                owner: SyncIssueOwner::Credential,
                reason: Some(AccountSyncFailureReason::CredentialsRejected),
                error,
            },
            error => Self::from(error.into_user_visible()),
        }
    }
}

impl From<AppError> for SyncFailure {
    fn from(error: AppError) -> Self {
        Self {
            owner: sync_issue_owner_for_app_error(&error),
            reason: None,
            error,
        }
    }
}
