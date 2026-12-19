use reqwest::{header::HeaderMap, StatusCode};
use serde::Serialize;
use std::time::Duration;
use thiserror::Error;

mod database;
mod network_classification;
mod redaction;

pub use database::DatabaseErrorKind;
use network_classification::classify_reqwest_network_error;
#[cfg(test)]
use network_classification::{
    any_loopback_socket_accepts_connection, classify_network_error, NetworkErrorClassificationInput,
};
#[cfg(test)]
use redaction::redact_sensitive_network_error_message;

pub const PROVIDER_RETRY_AFTER_MAX_SECONDS: u64 = 3_600;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CredentialTarget {
    Password,
    CloudflareAccess,
}

/// What happened to a credential operation, as the UI distinguishes it. `Canceled` is only set
/// when the OS reported a user cancellation; an opaque CLI exit is `NotAllowed`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CredentialFailureCause {
    ReadFailed,
    WriteFailed,
    Canceled,
    NotAllowed,
    Unreadable,
    Unwritable,
    Unverified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CredentialFailure {
    pub target: CredentialTarget,
    pub cause: CredentialFailureCause,
}

impl CredentialFailure {
    pub fn new(target: CredentialTarget, cause: CredentialFailureCause) -> Self {
        Self { target, cause }
    }
}

#[derive(Debug, Clone, Error)]
pub enum DomainError {
    #[error("Network error: {0}")]
    Network(String),
    #[error("Network error: timed out waiting for response headers")]
    ResponseHeaderTimeout { elapsed: Duration },
    #[error("Rate limit error: {0}")]
    RateLimit(String),
    #[error("Rate limit error: {message}; retry_after_seconds={retry_after_seconds}")]
    RateLimitWithRetryAfter {
        message: String,
        retry_after_seconds: u64,
    },
    #[error("Parse error: {0}")]
    Parse(String),
    #[error("Persistence error: {0}")]
    Persistence(String),
    #[error("Persistence error: {message}")]
    DatabasePersistence {
        kind: DatabaseErrorKind,
        message: String,
    },
    #[error("Auth error: {0}")]
    Auth(String),
    #[error("Auth error: tag-list HTTP {status}")]
    FreshRssApiProbeAuthRejected { status: StatusCode },
    #[error("Auth error: tag-list returned an HTML page")]
    FreshRssApiProbeHtmlResponse,
    #[error("Validation error: {0}")]
    Validation(String),
    #[error("Invalid subscription tag transfer target")]
    InvalidFeedTagTransferTarget,
    #[error("Keychain error: {0}")]
    Keychain(String),
    #[error("Keychain error: {message}")]
    CredentialStore {
        failure: CredentialFailure,
        message: String,
    },
    #[error("Database schema v{version} was used by a local MCP preview. Use a separate development profile or restore a backup from v39 or earlier.")]
    UnsupportedPreviewDatabaseSchema { version: i32 },
    #[error("Migration error: {0}")]
    Migration(String),
    #[error("Migration error: {message}")]
    DatabaseMigration {
        kind: DatabaseErrorKind,
        message: String,
    },
}

pub type DomainResult<T> = Result<T, DomainError>;

// ProviderBlockResponseContract uses this type for provider-only user-action
// labels. It is not the application-wide recovery classifier; the runtime UI
// recovery surface is owned by src/lib/ui-errors.ts and related TS owners.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppRecoveryAction {
    Retry,
    WaitForRetryWindow,
    EditAccountSettings,
    FixInput,
    CheckLogs,
    RunIntegrityCheck,
    RestoreBackup,
    CheckOsPermissions,
    PreserveBackupAndRestart,
}

// Test-only provider response policy. Runtime HTTP classification is owned by
// DomainError's provider mapping and sync warning DTOs; the durable recovery
// guidance is documented in docs/incident-runbook.md and
// docs/feed-content-privacy.md.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProviderBlockResponseContract {
    pub status: StatusCode,
    pub uses_sync_backoff: bool,
    pub primary_user_action: AppRecoveryAction,
    pub manual_retry_allowed: bool,
}

pub fn provider_block_response_contract(
    status: StatusCode,
) -> Option<ProviderBlockResponseContract> {
    let (uses_sync_backoff, primary_user_action, manual_retry_allowed) = match status {
        StatusCode::FORBIDDEN => (true, AppRecoveryAction::EditAccountSettings, false),
        StatusCode::TOO_MANY_REQUESTS => (true, AppRecoveryAction::WaitForRetryWindow, false),
        StatusCode::UNAVAILABLE_FOR_LEGAL_REASONS => (true, AppRecoveryAction::FixInput, false),
        StatusCode::SERVICE_UNAVAILABLE => (true, AppRecoveryAction::Retry, true),
        _ => return None,
    };

    Some(ProviderBlockResponseContract {
        status,
        uses_sync_backoff,
        primary_user_action,
        manual_retry_allowed,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlatformPermissionDeniedSurface {
    File,
    Dialog,
    Keyring,
    Clipboard,
}

pub fn platform_permission_denied_user_action(
    surface: PlatformPermissionDeniedSurface,
) -> &'static str {
    match surface {
        PlatformPermissionDeniedSurface::File => {
            "Choose a writable location or allow file access in the OS privacy settings."
        }
        PlatformPermissionDeniedSurface::Dialog => {
            "Allow the OS file dialog and choose the file again."
        }
        PlatformPermissionDeniedSurface::Keyring => {
            "Allow keyring access, then save or reconnect the account again."
        }
        PlatformPermissionDeniedSurface::Clipboard => {
            "Allow clipboard access, or copy the redacted log excerpt manually."
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrontendNetworkSignal {
    Offline,
    Online,
}

// Test-only network-signal policy. Frontend online/offline state is only a
// trigger hint; native provider classification remains authoritative. The
// durable policy is documented in docs/incident-runbook.md.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NetworkSignalContract {
    pub frontend_signal: FrontendNetworkSignal,
    pub native_error_classification_is_authoritative: bool,
    pub suppresses_automatic_background_attempts: bool,
    pub allows_manual_retry: bool,
}

pub fn network_signal_contract(frontend_signal: FrontendNetworkSignal) -> NetworkSignalContract {
    NetworkSignalContract {
        frontend_signal,
        native_error_classification_is_authoritative: true,
        suppresses_automatic_background_attempts: matches!(
            frontend_signal,
            FrontendNetworkSignal::Offline
        ),
        allows_manual_retry: true,
    }
}

const RETRY_AFTER_HEADER: &str = "retry-after";

impl DomainError {
    pub(crate) fn from_provider_http_status(status: StatusCode) -> Self {
        let message = format!("HTTP {status}");
        match status {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => Self::Auth(message),
            StatusCode::TOO_MANY_REQUESTS => Self::RateLimit(message),
            StatusCode::UNAVAILABLE_FOR_LEGAL_REASONS => Self::Validation(message),
            _ => Self::Network(message),
        }
    }

    pub(crate) fn from_provider_http_response_status(
        status: StatusCode,
        headers: &HeaderMap,
    ) -> Self {
        let Some(retry_after_seconds) = retry_after_seconds(headers) else {
            return Self::from_provider_http_status(status);
        };

        match status {
            StatusCode::TOO_MANY_REQUESTS => Self::RateLimitWithRetryAfter {
                message: format!("HTTP {status}"),
                retry_after_seconds,
            },
            _ => Self::from_provider_http_status(status),
        }
    }

    pub(crate) fn from_provider_http_error(error: reqwest::Error) -> Self {
        if let Some(status) = error.status() {
            return Self::from_provider_http_status(status);
        }

        Self::Network(classify_reqwest_network_error(&error))
    }
}

fn retry_after_seconds(headers: &HeaderMap) -> Option<u64> {
    let value = headers.get(RETRY_AFTER_HEADER)?.to_str().ok()?.trim();
    if value.is_empty() {
        return None;
    }

    if let Ok(seconds) = value.parse::<u64>() {
        return Some(seconds.min(PROVIDER_RETRY_AFTER_MAX_SECONDS));
    }

    let retry_at = chrono::DateTime::parse_from_rfc2822(value).ok()?;
    let now = chrono::Utc::now();
    let seconds = retry_at
        .with_timezone(&chrono::Utc)
        .signed_duration_since(now)
        .num_seconds();
    Some((seconds.max(0) as u64).min(PROVIDER_RETRY_AFTER_MAX_SECONDS))
}

impl From<reqwest::Error> for DomainError {
    fn from(e: reqwest::Error) -> Self {
        Self::from_provider_http_error(e)
    }
}

#[cfg(test)]
mod tests;
