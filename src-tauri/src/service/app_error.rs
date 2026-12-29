use std::sync::{Mutex, MutexGuard};

use serde::Serialize;

use crate::domain::error::{CredentialFailure, DatabaseErrorKind, DomainError};
use crate::infra::db::connection::DbManager;

pub(crate) const APP_STATE_POISONED_ERROR: &str =
    "Application state needs recovery. Restart the application and check diagnostics if it happens again.";

pub const APP_ERROR_MESSAGE_MAX_CHARS: usize = 2048;
const APP_ERROR_FALLBACK_MESSAGE: &str = "An application error occurred";

#[derive(Debug, Serialize, Clone)]
#[serde(tag = "type")]
pub enum AppError {
    UserVisible {
        message: String,
    },
    #[serde(rename = "UserVisible")]
    UserVisibleWithKind {
        message: String,
        kind: AppErrorKind,
    },
    #[serde(rename = "UserVisible")]
    UserVisibleDatabaseMigration {
        message: String,
        kind: AppErrorKind,
    },
    Retryable {
        message: String,
    },
    #[serde(rename = "Retryable")]
    RetryableWithMetadata {
        message: String,
        retry_after_seconds: Option<u64>,
    },
    #[serde(rename = "UserVisible")]
    CredentialStore {
        message: String,
        credential_failure: CredentialFailure,
    },
    #[serde(rename = "UserVisible")]
    UserVisibleCredentialRollback {
        message: String,
        credential_rollback_targets: Vec<CredentialRollbackTarget>,
    },
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CredentialRollbackTarget {
    Password,
    CloudflareAccess,
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AppErrorKind {
    BrowserWebviewNotOpen,
    BrowserWebviewCloseFailed,
    DatabaseMaintenanceBusy,
    DatabaseLocked,
    InvalidClipboardText,
    ClipboardWriteFailed,
    InvalidReadingListUrl,
    ReadingListCommandFailed,
    RateLimited,
    InvalidFeedTagTransferTarget,
    InvalidFeedTagFileExtension,
    MigrationBundleCleanupFailed,
    FeedTagSyncLimit,
    FeedTagSyncDownloadPending,
    FeedTagSyncUnsupportedFolder,
    FeedTagSyncFolderUnavailable,
    FeedTagSyncIncompleteHistory,
    DatabasePermissionDenied,
    DatabaseFileMoved,
    DatabaseDiskFull,
    DatabaseCorrupt,
    DatabaseMigrationFailed,
    CredentialRollbackFailed,
    FreshRssApiProbeAuthRejected,
    FreshRssApiProbeHtmlResponse,
    Keychain,
    Auth,
    Validation,
    Persistence,
    Parse,
}

impl From<DatabaseErrorKind> for AppErrorKind {
    fn from(kind: DatabaseErrorKind) -> Self {
        match kind {
            DatabaseErrorKind::Locked => Self::DatabaseLocked,
            DatabaseErrorKind::PermissionDenied => Self::DatabasePermissionDenied,
            DatabaseErrorKind::FileMoved => Self::DatabaseFileMoved,
            DatabaseErrorKind::DiskFull => Self::DatabaseDiskFull,
            DatabaseErrorKind::Corrupt => Self::DatabaseCorrupt,
        }
    }
}

fn non_empty_app_error_message(message: String) -> String {
    let sanitized: String = message
        .chars()
        .map(|character| {
            if character.is_control() {
                ' '
            } else {
                character
            }
        })
        .take(APP_ERROR_MESSAGE_MAX_CHARS)
        .collect();

    if sanitized.trim().is_empty() {
        APP_ERROR_FALLBACK_MESSAGE.to_string()
    } else {
        sanitized
    }
}

impl From<DomainError> for AppError {
    fn from(e: DomainError) -> Self {
        let message = non_empty_app_error_message(e.to_string());
        match &e {
            DomainError::Network(_)
            | DomainError::ResponseHeaderTimeout { .. }
            | DomainError::RateLimit(_) => AppError::Retryable { message },
            DomainError::RateLimitWithRetryAfter {
                retry_after_seconds,
                ..
            } => AppError::RetryableWithMetadata {
                message,
                retry_after_seconds: Some(*retry_after_seconds),
            },
            DomainError::CredentialStore { failure, .. } => AppError::CredentialStore {
                message,
                credential_failure: *failure,
            },
            DomainError::DatabasePersistence { kind, .. } => AppError::UserVisibleWithKind {
                message,
                kind: (*kind).into(),
            },
            DomainError::DatabaseMigration { kind, .. } => AppError::UserVisibleDatabaseMigration {
                message,
                kind: (*kind).into(),
            },
            DomainError::InvalidFeedTagTransferTarget => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::InvalidFeedTagTransferTarget,
            },
            DomainError::FreshRssApiProbeAuthRejected { .. } => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::FreshRssApiProbeAuthRejected,
            },
            DomainError::FreshRssApiProbeHtmlResponse => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::FreshRssApiProbeHtmlResponse,
            },
            DomainError::Migration(_) => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::DatabaseMigrationFailed,
            },
            DomainError::Keychain(_) => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::Keychain,
            },
            DomainError::Auth(_) => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::Auth,
            },
            DomainError::Validation(_) => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::Validation,
            },
            DomainError::Persistence(_) => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::Persistence,
            },
            DomainError::Parse(_) => AppError::UserVisibleWithKind {
                message,
                kind: AppErrorKind::Parse,
            },
            _ => AppError::UserVisible { message },
        }
    }
}

impl AppError {
    pub(crate) fn diagnostic_kind_for_domain(error: &DomainError) -> &'static str {
        match error {
            DomainError::Network(_)
            | DomainError::ResponseHeaderTimeout { .. }
            | DomainError::RateLimit(_)
            | DomainError::RateLimitWithRetryAfter { .. } => "retryable",
            DomainError::Keychain(_) | DomainError::CredentialStore { .. } => "keychain",
            DomainError::Auth(_)
            | DomainError::FreshRssApiProbeAuthRejected { .. }
            | DomainError::FreshRssApiProbeHtmlResponse => "auth",
            DomainError::Validation(_) => "validation",
            DomainError::Persistence(_) | DomainError::DatabasePersistence { .. } => "persistence",
            DomainError::Parse(_) => "parse",
            DomainError::InvalidFeedTagTransferTarget
            | DomainError::Migration(_)
            | DomainError::UnsupportedPreviewDatabaseSchema { .. }
            | DomainError::DatabaseMigration { .. } => "user-visible",
        }
    }

    pub fn diagnostic_kind(&self) -> &'static str {
        match self {
            AppError::CredentialStore { .. } => "keychain",
            AppError::UserVisible { .. }
            | AppError::UserVisibleDatabaseMigration { .. }
            | AppError::UserVisibleCredentialRollback { .. } => "user-visible",
            AppError::UserVisibleWithKind { kind, .. } => match kind {
                AppErrorKind::DatabaseLocked
                | AppErrorKind::DatabasePermissionDenied
                | AppErrorKind::DatabaseFileMoved
                | AppErrorKind::DatabaseDiskFull
                | AppErrorKind::DatabaseCorrupt
                | AppErrorKind::Persistence => "persistence",
                AppErrorKind::FreshRssApiProbeAuthRejected
                | AppErrorKind::FreshRssApiProbeHtmlResponse
                | AppErrorKind::Auth => "auth",
                AppErrorKind::Keychain => "keychain",
                AppErrorKind::Validation => "validation",
                AppErrorKind::Parse => "parse",
                _ => "user-visible",
            },
            AppError::Retryable { .. } | AppError::RetryableWithMetadata { .. } => "retryable",
        }
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AppError::UserVisible { message }
            | AppError::UserVisibleWithKind { message, .. }
            | AppError::UserVisibleDatabaseMigration { message, .. }
            | AppError::Retryable { message }
            | AppError::RetryableWithMetadata { message, .. }
            | AppError::CredentialStore { message, .. }
            | AppError::UserVisibleCredentialRollback { message, .. } => {
                write!(f, "{}", message)
            }
        }
    }
}

pub(crate) fn lock_db(db: &Mutex<DbManager>) -> Result<MutexGuard<'_, DbManager>, AppError> {
    db.lock().map_err(|error| {
        tracing::error!("Database mutex poisoned: {error}");
        AppError::UserVisible {
            message: APP_STATE_POISONED_ERROR.to_string(),
        }
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn app_error_message_normalizer_falls_back_for_blank_messages() {
        assert_eq!(
            super::non_empty_app_error_message(String::new()),
            "An application error occurred"
        );
        assert_eq!(
            super::non_empty_app_error_message("   ".to_string()),
            "An application error occurred"
        );
        assert_eq!(
            super::non_empty_app_error_message("visible message".to_string()),
            "visible message"
        );
    }

    #[test]
    fn app_error_message_normalizer_removes_control_characters_and_caps_length() {
        assert_eq!(
            super::non_empty_app_error_message("line 1\nline 2\u{0000}".to_string()),
            "line 1 line 2 "
        );

        let message = "x".repeat(super::APP_ERROR_MESSAGE_MAX_CHARS + 1);
        assert_eq!(
            super::non_empty_app_error_message(message).chars().count(),
            super::APP_ERROR_MESSAGE_MAX_CHARS
        );
    }
}
