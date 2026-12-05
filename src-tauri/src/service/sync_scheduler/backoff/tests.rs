use super::*;
use crate::domain::account::ConnectionVerificationStatus;
use crate::domain::provider::ProviderKind;

fn account() -> Account {
    Account {
        id: AccountId("credential-gate".to_string()),
        kind: ProviderKind::FreshRss,
        name: "FreshRSS".to_string(),
        server_url: None,
        username: None,
        sync_interval_secs: 60,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    }
}

fn backoff_state(retry_warning_changed: bool) -> RetryBackoffState {
    RetryBackoffState {
        error_count: 1,
        next_retry_at: None,
        retry_in_seconds: 120,
        retry_warning_changed,
    }
}

// The error crosses the command boundary as text; this pins the marker the scheduler matches.
fn needs_auth_error() -> AppError {
    crate::infra::keyring_store::session_cache::needs_auth().into()
}

#[test]
fn needs_auth_marker_survives_the_app_error_conversion() {
    assert!(is_credential_access_required(
        &needs_auth_error().to_string()
    ));
    assert!(!is_credential_access_required(
        "Auth error: HTTP 401 Unauthorized"
    ));
}

#[test]
fn needs_auth_failure_requests_credential_access_instead_of_scheduling_retry() {
    for retry_warning_changed in [true, false] {
        let notice = failure_notice(
            &account(),
            &needs_auth_error(),
            &backoff_state(retry_warning_changed),
            true,
        );
        assert!(matches!(
            notice,
            FailureNotice::CredentialAccessRequired(AccountSyncWarning {
                detail: AccountSyncWarningDetail::CredentialAccessRequired { .. },
                retry_at: None,
                retry_in_seconds: None,
                ..
            })
        ));
    }
}

#[test]
fn needs_auth_failure_keeps_retry_warning_when_the_credential_gate_is_disabled() {
    let notice = failure_notice(&account(), &needs_auth_error(), &backoff_state(true), false);
    assert!(matches!(notice, FailureNotice::RetryScheduled(_)));
}

#[test]
fn other_failures_schedule_a_retry_only_when_the_warning_changed() {
    let error = AppError::UserVisible {
        message: "Auth error: HTTP 401 Unauthorized".to_string(),
    };
    assert!(matches!(
        failure_notice(&account(), &error, &backoff_state(true), true),
        FailureNotice::RetryScheduled(_)
    ));
    assert!(matches!(
        failure_notice(&account(), &error, &backoff_state(false), true),
        FailureNotice::Quiet
    ));
}

#[test]
fn waiting_for_credential_access_ends_once_a_lease_exists() {
    let last_error = needs_auth_error().to_string();
    assert!(credential_access_pending(true, false, Some(&last_error)));
    assert!(!credential_access_pending(true, true, Some(&last_error)));
    assert!(!credential_access_pending(true, false, None));
    assert!(!credential_access_pending(
        true,
        false,
        Some("Auth error: HTTP 401 Unauthorized")
    ));
}

#[test]
fn disabled_account_never_waits_for_credential_access() {
    let last_error = needs_auth_error().to_string();
    assert!(!credential_access_pending(false, false, Some(&last_error)));
}
