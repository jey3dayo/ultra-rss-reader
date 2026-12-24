use serde::{Deserialize, Serialize};

pub const NOTIFICATION_HISTORY_FILE_NAME: &str = "notification-history.jsonl";
pub const NOTIFICATION_HISTORY_MAX_BYTES: u64 = 1_048_576;
pub const NOTIFICATION_HISTORY_LIST_MAX_ENTRIES: usize = 100;
pub const NOTIFICATION_HISTORY_MESSAGE_MAX_CHARS: usize = 2_000;
pub const NOTIFICATION_HISTORY_CONTEXT_MAX_CHARS: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NotificationHistorySeverity {
    Warning,
    Error,
}

impl NotificationHistorySeverity {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "warning" => Some(Self::Warning),
            "error" => Some(Self::Error),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Warning => "warning",
            Self::Error => "error",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NotificationHistoryEntryDto {
    pub recorded_at: String,
    pub severity: NotificationHistorySeverity,
    pub message: String,
    pub account_name: Option<String>,
    pub feed_title: Option<String>,
}
