use crate::service::app_error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UserFacingErrorSupportPolicy {
    StableSupportCodeOnly,
    EphemeralDiagnosticsIdForLogs,
}

pub fn user_facing_error_support_policy(error: &AppError) -> UserFacingErrorSupportPolicy {
    match error {
        AppError::UserVisible { .. }
        | AppError::UserVisibleWithKind { .. }
        | AppError::UserVisibleDatabaseMigration { .. }
        | AppError::CredentialStore { .. }
        | AppError::UserVisibleCredentialRollback { .. } => {
            UserFacingErrorSupportPolicy::StableSupportCodeOnly
        }
        AppError::Retryable { .. } | AppError::RetryableWithMetadata { .. } => {
            UserFacingErrorSupportPolicy::EphemeralDiagnosticsIdForLogs
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{user_facing_error_support_policy, AppError, UserFacingErrorSupportPolicy};
    use crate::domain::error::DomainError;
    use crate::service::sync::account_failure::{sync_issue_owner_for_app_error, SyncIssueOwner};

    #[test]
    fn sqlite_recovery_codes_serialize_with_the_original_user_visible_error() {
        use rusqlite::ffi;

        for (code, kind) in [
            (ffi::SQLITE_BUSY, "database_locked"),
            (ffi::SQLITE_LOCKED, "database_locked"),
            (ffi::SQLITE_PERM, "database_permission_denied"),
            (ffi::SQLITE_READONLY, "database_permission_denied"),
            (ffi::SQLITE_READONLY_DBMOVED, "database_file_moved"),
            (ffi::SQLITE_FULL, "database_disk_full"),
            (ffi::SQLITE_CORRUPT, "database_corrupt"),
            (ffi::SQLITE_NOTADB, "database_corrupt"),
        ] {
            let sqlite =
                rusqlite::Error::SqliteFailure(ffi::Error::new(code), Some("処理に失敗".into()));
            let message = format!("Persistence error: {sqlite}");
            let error = AppError::from(DomainError::from(sqlite));

            assert_eq!(
                serde_json::to_value(error).expect("IPC error should serialize"),
                serde_json::json!({ "type": "UserVisible", "message": message, "kind": kind })
            );
        }
    }

    #[test]
    fn backup_io_classifies_by_os_error_kind_and_keeps_the_context() {
        use std::io::{Error, ErrorKind};

        for (code, kind) in [
            (ErrorKind::PermissionDenied, "database_permission_denied"),
            (ErrorKind::ReadOnlyFilesystem, "database_permission_denied"),
            (ErrorKind::StorageFull, "database_disk_full"),
        ] {
            let error = AppError::from(DomainError::database_migration_io(
                "Failed to create backup directory",
                Error::new(code, "処理に失敗"),
            ));

            assert_eq!(
                serde_json::to_value(error).expect("IPC error should serialize"),
                serde_json::json!({
                    "type": "UserVisible",
                    "message": "Migration error: Failed to create backup directory: 処理に失敗",
                    "kind": kind
                })
            );
        }
    }

    #[test]
    fn unrelated_persistence_errors_keep_the_original_wire_shape() {
        let error = AppError::from(DomainError::Persistence("This contains locked".into()));

        assert_eq!(
            serde_json::to_value(error).expect("IPC error should serialize"),
            serde_json::json!({ "type": "UserVisible", "message": "Persistence error: This contains locked", "kind": "persistence" })
        );
    }

    #[test]
    fn diagnostic_kind_uses_the_structured_kind_not_the_message_text() {
        use crate::service::app_error::AppErrorKind;

        let cases = [
            (
                AppError::UserVisibleWithKind {
                    message: "no prefix here".into(),
                    kind: AppErrorKind::Auth,
                },
                "auth",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "no prefix here".into(),
                    kind: AppErrorKind::Keychain,
                },
                "keychain",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "no prefix here".into(),
                    kind: AppErrorKind::Validation,
                },
                "validation",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "no prefix here".into(),
                    kind: AppErrorKind::Persistence,
                },
                "persistence",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "no prefix here".into(),
                    kind: AppErrorKind::Parse,
                },
                "parse",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "Auth error: unrelated text".into(),
                    kind: AppErrorKind::DatabaseLocked,
                },
                "persistence",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "Persistence error: unrelated text".into(),
                    kind: AppErrorKind::DatabasePermissionDenied,
                },
                "persistence",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "Persistence error: unrelated text".into(),
                    kind: AppErrorKind::DatabaseFileMoved,
                },
                "persistence",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "Persistence error: unrelated text".into(),
                    kind: AppErrorKind::DatabaseDiskFull,
                },
                "persistence",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "Persistence error: unrelated text".into(),
                    kind: AppErrorKind::DatabaseCorrupt,
                },
                "persistence",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "Migration error: unrelated text".into(),
                    kind: AppErrorKind::DatabaseMigrationFailed,
                },
                "user-visible",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "no prefix here".into(),
                    kind: AppErrorKind::FreshRssApiProbeAuthRejected,
                },
                "auth",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "no prefix here".into(),
                    kind: AppErrorKind::FreshRssApiProbeHtmlResponse,
                },
                "auth",
            ),
            (
                AppError::UserVisibleWithKind {
                    message: "Database maintenance is unavailable".into(),
                    kind: AppErrorKind::DatabaseMaintenanceBusy,
                },
                "user-visible",
            ),
            (
                AppError::UserVisible {
                    message: "Keychain error: locked".into(),
                },
                "user-visible",
            ),
        ];

        for (error, expected) in cases {
            assert_eq!(error.diagnostic_kind(), expected);
        }
    }

    #[test]
    fn converted_domain_errors_keep_existing_diagnostic_categories() {
        use crate::domain::error::DatabaseErrorKind;

        let cases = [
            (
                DomainError::DatabasePersistence {
                    kind: DatabaseErrorKind::Locked,
                    message: "busy".into(),
                },
                "persistence",
            ),
            (
                DomainError::DatabasePersistence {
                    kind: DatabaseErrorKind::PermissionDenied,
                    message: "denied".into(),
                },
                "persistence",
            ),
            (
                DomainError::DatabasePersistence {
                    kind: DatabaseErrorKind::DiskFull,
                    message: "full".into(),
                },
                "persistence",
            ),
            (
                DomainError::DatabasePersistence {
                    kind: DatabaseErrorKind::Corrupt,
                    message: "corrupt".into(),
                },
                "persistence",
            ),
            (
                DomainError::DatabaseMigration {
                    kind: DatabaseErrorKind::PermissionDenied,
                    message: "migration".into(),
                },
                "user-visible",
            ),
            (
                DomainError::FreshRssApiProbeAuthRejected {
                    status: reqwest::StatusCode::UNAUTHORIZED,
                },
                "auth",
            ),
            (DomainError::FreshRssApiProbeHtmlResponse, "auth"),
        ];

        for (domain_error, expected) in cases {
            assert_eq!(AppError::from(domain_error).diagnostic_kind(), expected);
        }
    }

    #[test]
    fn credential_store_error_serializes_its_cause_under_the_user_visible_tag() {
        use crate::domain::error::{CredentialFailure, CredentialFailureCause, CredentialTarget};

        let error = AppError::from(DomainError::CredentialStore {
            failure: CredentialFailure::new(
                CredentialTarget::CloudflareAccess,
                CredentialFailureCause::NotAllowed,
            ),
            message: "dummy keyring denied".to_string(),
        });

        assert_eq!(
            serde_json::to_value(&error).expect("the error should serialize"),
            serde_json::json!({
                "type": "UserVisible",
                "message": "Keychain error: dummy keyring denied",
                "credential_failure": {
                    "target": "cloudflare_access",
                    "cause": "not_allowed"
                }
            })
        );
        assert_eq!(error.diagnostic_kind(), "keychain");
    }

    #[test]
    fn credential_store_diagnostic_kind_uses_the_structured_error() {
        use crate::domain::error::{CredentialFailure, CredentialFailureCause, CredentialTarget};

        for message in [
            "資格情報にアクセスできません",
            "Auth error: credential unavailable",
        ] {
            let error = AppError::CredentialStore {
                message: message.to_string(),
                credential_failure: CredentialFailure::new(
                    CredentialTarget::Password,
                    CredentialFailureCause::NotAllowed,
                ),
            };

            assert_eq!(error.diagnostic_kind(), "keychain");
        }
    }

    #[test]
    fn domain_errors_keep_existing_diagnostic_labels_without_display_text() {
        use std::time::Duration;

        use crate::domain::error::DatabaseErrorKind;

        let detail = || "認証・保存・通信の詳細".to_string();
        for (error, expected) in [
            (DomainError::Parse(detail()), "parse"),
            (DomainError::Validation(detail()), "validation"),
            (DomainError::Persistence(detail()), "persistence"),
            (
                DomainError::DatabasePersistence {
                    kind: DatabaseErrorKind::FileMoved,
                    message: detail(),
                },
                "persistence",
            ),
            (DomainError::Auth(detail()), "auth"),
            (DomainError::Keychain(detail()), "keychain"),
            (
                DomainError::ResponseHeaderTimeout {
                    elapsed: Duration::from_secs(1),
                },
                "retryable",
            ),
            (
                DomainError::RateLimitWithRetryAfter {
                    message: detail(),
                    retry_after_seconds: 30,
                },
                "retryable",
            ),
            (
                DomainError::DatabaseMigration {
                    kind: DatabaseErrorKind::FileMoved,
                    message: detail(),
                },
                "user-visible",
            ),
        ] {
            assert_eq!(AppError::diagnostic_kind_for_domain(&error), expected);
        }
    }

    #[test]
    fn diagnostic_kind_is_a_static_label_without_message_text() {
        const SENTINEL: &str = "https://secret-sentinel.invalid/acct-42";
        let errors = [
            AppError::UserVisible {
                message: SENTINEL.to_string(),
            },
            AppError::from(DomainError::Keychain(SENTINEL.to_string())),
            AppError::from(DomainError::Auth(SENTINEL.to_string())),
            AppError::from(DomainError::Network(SENTINEL.to_string())),
            AppError::RetryableWithMetadata {
                message: SENTINEL.to_string(),
                retry_after_seconds: Some(30),
            },
        ];
        let kinds: Vec<&str> = errors.iter().map(AppError::diagnostic_kind).collect();
        assert!(kinds.iter().all(|kind| !kind.contains("sentinel")));
        assert_eq!(
            kinds,
            ["user-visible", "keychain", "auth", "retryable", "retryable"]
        );
    }

    #[test]
    fn domain_network_error_maps_to_retryable_app_error() {
        let app_error = AppError::from(DomainError::Network("timeout".to_string()));

        match app_error {
            AppError::Retryable { message } | AppError::RetryableWithMetadata { message, .. } => {
                assert_eq!(message, "Network error: timeout");
            }
            AppError::UserVisible { message }
            | AppError::UserVisibleWithKind { message, .. }
            | AppError::UserVisibleDatabaseMigration { message, .. }
            | AppError::CredentialStore { message, .. }
            | AppError::UserVisibleCredentialRollback { message, .. } => {
                panic!("network errors should be retryable, got user-visible: {message}");
            }
        }
    }

    #[test]
    fn domain_non_network_errors_map_to_user_visible_app_errors() {
        let errors = [
            DomainError::Parse("bad feed".to_string()),
            DomainError::Persistence("database locked".to_string()),
            DomainError::Auth("unauthorized".to_string()),
            DomainError::Validation("missing url".to_string()),
            DomainError::Keychain("missing secret".to_string()),
            DomainError::Migration("failed migration".to_string()),
        ];

        for domain_error in errors {
            let expected_message = domain_error.to_string();
            let app_error = AppError::from(domain_error);

            match app_error {
                AppError::UserVisible { message }
                | AppError::UserVisibleWithKind { message, .. }
                | AppError::UserVisibleDatabaseMigration { message, .. } => {
                    assert_eq!(message, expected_message);
                }
                AppError::Retryable { message }
                | AppError::RetryableWithMetadata { message, .. }
                | AppError::CredentialStore { message, .. }
                | AppError::UserVisibleCredentialRollback { message, .. } => {
                    panic!("non-network errors should be user-visible, got retryable: {message}");
                }
            }
        }
    }

    #[test]
    fn domain_error_conversion_never_returns_blank_app_error_messages() {
        let errors = [
            DomainError::Network(String::new()),
            DomainError::RateLimit("   ".to_string()),
            DomainError::Parse(String::new()),
            DomainError::Persistence("   ".to_string()),
            DomainError::Auth(String::new()),
            DomainError::Validation("   ".to_string()),
            DomainError::Keychain(String::new()),
            DomainError::Migration("   ".to_string()),
        ];

        for domain_error in errors {
            let app_error = AppError::from(domain_error);
            let message = match app_error {
                AppError::UserVisible { message }
                | AppError::UserVisibleWithKind { message, .. }
                | AppError::UserVisibleDatabaseMigration { message, .. }
                | AppError::Retryable { message }
                | AppError::RetryableWithMetadata { message, .. }
                | AppError::CredentialStore { message, .. }
                | AppError::UserVisibleCredentialRollback { message, .. } => message,
            };

            assert!(
                !message.trim().is_empty(),
                "AppError message should not be blank"
            );
        }
    }

    #[test]
    fn sync_issue_owner_for_app_error_separates_provider_block_recovery_surface() {
        let cases = [
            (
                AppError::from(DomainError::Auth("HTTP 403 Forbidden".to_string())),
                SyncIssueOwner::Credential,
            ),
            (
                AppError::from(DomainError::RateLimitWithRetryAfter {
                    message: "HTTP 429 Too Many Requests".to_string(),
                    retry_after_seconds: 120,
                }),
                SyncIssueOwner::Scheduler,
            ),
            (
                AppError::from(DomainError::Validation(
                    "HTTP 451 Unavailable For Legal Reasons".to_string(),
                )),
                SyncIssueOwner::Account,
            ),
            (
                AppError::from(DomainError::Network(
                    "HTTP 503 Service Unavailable".to_string(),
                )),
                SyncIssueOwner::Scheduler,
            ),
        ];

        for (error, expected_owner) in cases {
            assert_eq!(sync_issue_owner_for_app_error(&error), expected_owner);
        }
    }

    #[test]
    fn user_facing_error_support_policy_keeps_wire_shape_stable() {
        assert_eq!(
            user_facing_error_support_policy(&AppError::UserVisible {
                message: "Database needs recovery".to_string(),
            }),
            UserFacingErrorSupportPolicy::StableSupportCodeOnly
        );
        assert_eq!(
            user_facing_error_support_policy(&AppError::Retryable {
                message: "Network error: timeout".to_string(),
            }),
            UserFacingErrorSupportPolicy::EphemeralDiagnosticsIdForLogs
        );
    }
}
