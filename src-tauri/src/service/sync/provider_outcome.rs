use serde::{Deserialize, Serialize};

use super::warnings::{AccountSyncWarningDetail, AccountSyncWarningKind};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct ProviderSyncOutcome {
    pub warnings: Vec<ProviderSyncWarning>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ProviderSyncWarning {
    pub kind: AccountSyncWarningKind,
    pub message: String,
    pub retry_at: Option<String>,
    pub retry_in_seconds: Option<u64>,
    pub detail: AccountSyncWarningDetail,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct LocalFeedSyncStatus {
    pub feed_id: String,
    pub last_attempt_at: Option<String>,
    pub last_success_at: Option<String>,
    pub error_kind: Option<LocalFeedSyncErrorKind>,
    pub error_count: i32,
    pub diagnostic_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LocalFeedSyncErrorKind {
    PrivateAddressBlocked,
    Validation,
    Network,
    Parse,
    Persistence,
    Other,
}

impl LocalFeedSyncErrorKind {
    pub const fn diagnostic_label(self) -> &'static str {
        match self {
            Self::PrivateAddressBlocked => "private_address_blocked",
            Self::Validation => "validation",
            Self::Network => "network",
            Self::Parse => "parse",
            Self::Persistence => "persistence",
            Self::Other => "other",
        }
    }
}
