use serde::Serialize;

use crate::domain::account::Account;
use crate::domain::error::DomainError;
use crate::service::app_error::AppError;

use super::freshrss::SessionError;

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SyncIssueOwner {
    Account,
    Feed,
    Credential,
    Scheduler,
}

pub fn sync_issue_owner_for_app_error(error: &AppError) -> SyncIssueOwner {
    let message = error.to_string();
    if message.starts_with("Auth error:") {
        SyncIssueOwner::Credential
    } else if message.starts_with("Rate limit error:")
        || matches!(
            error,
            AppError::Retryable { .. } | AppError::RetryableWithMetadata { .. }
        )
    {
        SyncIssueOwner::Scheduler
    } else {
        SyncIssueOwner::Account
    }
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AccountSyncFailureReason {
    CredentialsRejected,
}

#[derive(Debug, Serialize, Clone)]
pub struct AccountSyncError {
    pub account_id: String,
    pub account_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action_owner: Option<SyncIssueOwner>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<AccountSyncFailureReason>,
    pub message: String,
}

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
            SessionError::Auth(error @ DomainError::Auth(_)) => Self {
                owner: SyncIssueOwner::Credential,
                reason: None,
                error: error.into(),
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
