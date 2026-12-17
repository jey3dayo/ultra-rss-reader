use super::{persist_connection_verification_result, verify_authenticated_freshrss_session};
use crate::commands::dto::AppError;
use crate::commands::sync_providers::{GReaderSession, SessionError};
use crate::domain::account::{Account, ConnectionVerificationStatus};
use crate::domain::error::{
    CredentialFailure, CredentialFailureCause, CredentialTarget, DomainError,
};
use crate::domain::provider::ProviderKind;
use crate::domain::types::AccountId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::provider::greader::GReaderProvider;
use crate::infra::provider::traits::{Credentials, FeedProvider};
use crate::repository::account::AccountRepository;

fn account(server_url: &str, status: ConnectionVerificationStatus) -> Account {
    Account {
        id: AccountId("connection-probe-test".to_string()),
        kind: ProviderKind::FreshRss,
        name: "FreshRSS test".to_string(),
        server_url: Some(server_url.to_string()),
        username: Some("dummy-user".to_string()),
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: status,
        connection_verified_at: (status == ConnectionVerificationStatus::Verified)
            .then(|| "2026-10-08T00:00:00Z".to_string()),
        connection_verification_error: None,
    }
}

async fn establish_fake_session(account: &Account) -> Result<GReaderSession, SessionError> {
    let server_url = account
        .server_url
        .as_deref()
        .ok_or(SessionError::MissingServerUrl)?;
    let mut provider = GReaderProvider::try_for_freshrss(server_url).map_err(SessionError::Auth)?;
    provider
        .authenticate(&Credentials {
            token: Some("dummy-user".to_string()),
            password: Some("dummy-password".to_string()),
        })
        .await
        .map_err(SessionError::Auth)?;
    Ok(GReaderSession::from_provider_for_tests(provider))
}

#[tokio::test]
async fn protected_probe_failure_updates_error_and_clears_old_verified_badge() {
    for (status, expected_kind, expected_message) in [
        (
            401,
            "fresh_rss_api_probe_auth_rejected",
            "Auth error: tag-list HTTP 401 Unauthorized",
        ),
        (
            403,
            "fresh_rss_api_probe_auth_rejected",
            "Auth error: tag-list HTTP 403 Forbidden",
        ),
        (
            200,
            "fresh_rss_api_probe_html_response",
            "Auth error: tag-list returned an HTML page",
        ),
    ] {
        assert_protected_probe_failure(status, expected_kind, expected_message).await;
    }
}

async fn assert_protected_probe_failure(
    status: usize,
    expected_kind: &str,
    expected_message: &str,
) {
    let mut server = mockito::Server::new_async().await;
    let login = server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .match_body("Email=dummy-user&Passwd=dummy-password")
        .with_body("Auth=dummy-auth\n")
        .create_async()
        .await;
    let tag_list = server
        .mock("GET", "/api/greader.php/reader/api/0/tag/list")
        .match_query("output=json")
        .with_status(status)
        .with_header("content-type", "text/html")
        .with_body("<html>dummy-auth sensitive response body</html>")
        .create_async()
        .await;
    let account = account(&server.url(), ConnectionVerificationStatus::Verified);
    let db = DbManager::new_in_memory().expect("test database should initialize");
    let repo = SqliteAccountRepository::new(db.writer());
    repo.save(&account).expect("test account should save");

    let session = establish_fake_session(&account).await;
    let result = verify_authenticated_freshrss_session(session).await;
    let error = persist_connection_verification_result(&repo, &account.id, result)
        .expect_err("failed protected read must fail the Test verification flow");
    let updated = repo
        .find_by_id(&account.id)
        .expect("account query should succeed")
        .expect("account should remain persisted");

    assert_eq!(
        serde_json::to_value(error).expect("the probe error should serialize"),
        serde_json::json!({ "type": "UserVisible", "message": expected_message, "kind": expected_kind })
    );
    assert_eq!(
        updated.connection_verification_status,
        ConnectionVerificationStatus::Error
    );
    assert_eq!(updated.connection_verified_at, None);
    assert_eq!(
        updated.connection_verification_error.as_deref(),
        Some(expected_message)
    );
    login.assert_async().await;
    tag_list.assert_async().await;
}

fn denied_keychain_failure() -> CredentialFailure {
    CredentialFailure::new(
        CredentialTarget::Password,
        CredentialFailureCause::NotAllowed,
    )
}

fn denied_keychain_error() -> AppError {
    AppError::from(DomainError::CredentialStore {
        failure: denied_keychain_failure(),
        message: "dummy keychain denied".to_string(),
    })
}

#[test]
fn credential_failure_during_the_connection_test_reaches_the_ui_with_its_cause() {
    let failure = denied_keychain_failure();
    let account = account(
        "https://localhost",
        ConnectionVerificationStatus::Unverified,
    );
    let db = DbManager::new_in_memory().expect("test database should initialize");
    let repo = SqliteAccountRepository::new(db.writer());
    repo.save(&account).expect("test account should save");

    let error = persist_connection_verification_result(
        &repo,
        &account.id,
        Err(SessionError::Credential(denied_keychain_error())),
    )
    .expect_err("a denied keychain read must fail the connection test");

    match error {
        AppError::CredentialStore {
            credential_failure, ..
        } => assert_eq!(credential_failure, failure),
        other => panic!("expected a typed credential failure, got {other:?}"),
    }
}

#[test]
fn credential_failure_leaves_the_stored_verification_unchanged() {
    let verified = account("https://localhost", ConnectionVerificationStatus::Verified);
    let errored = Account {
        id: AccountId("connection-probe-errored".to_string()),
        connection_verification_status: ConnectionVerificationStatus::Error,
        connection_verified_at: None,
        connection_verification_error: Some("Auth error: earlier server rejection".to_string()),
        ..verified.clone()
    };
    let db = DbManager::new_in_memory().expect("test database should initialize");
    let repo = SqliteAccountRepository::new(db.writer());

    for before in [verified, errored] {
        repo.save(&before).expect("test account should save");

        persist_connection_verification_result(
            &repo,
            &before.id,
            Err(SessionError::Credential(denied_keychain_error())),
        )
        .expect_err("a credential-store failure must fail the connection test");
        let after = repo
            .find_by_id(&before.id)
            .expect("account query should succeed")
            .expect("account should remain persisted");

        assert_eq!(
            after.connection_verification_status,
            before.connection_verification_status
        );
        assert_eq!(after.connection_verified_at, before.connection_verified_at);
        assert_eq!(
            after.connection_verification_error,
            before.connection_verification_error
        );
    }
}

#[tokio::test]
async fn successful_protected_probe_is_the_result_persisted_as_verified() {
    let mut server = mockito::Server::new_async().await;
    let login = server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .match_body("Email=dummy-user&Passwd=dummy-password")
        .with_body("Auth=dummy-auth\n")
        .create_async()
        .await;
    let tag_list = server
        .mock("GET", "/api/greader.php/reader/api/0/tag/list")
        .match_query("output=json")
        .with_header("content-type", "application/json")
        .with_body(r#"{"tags":[]}"#)
        .create_async()
        .await;
    let account = account(&server.url(), ConnectionVerificationStatus::Unverified);
    let db = DbManager::new_in_memory().expect("test database should initialize");
    let repo = SqliteAccountRepository::new(db.writer());
    repo.save(&account).expect("test account should save");

    let session = establish_fake_session(&account).await;
    let result = verify_authenticated_freshrss_session(session).await;
    persist_connection_verification_result(&repo, &account.id, result)
        .expect("successful protected read should persist verification");
    let updated = repo
        .find_by_id(&account.id)
        .expect("account query should succeed")
        .expect("account should remain persisted");

    assert_eq!(
        updated.connection_verification_status,
        ConnectionVerificationStatus::Verified
    );
    assert!(updated.connection_verified_at.is_some());
    assert_eq!(updated.connection_verification_error, None);
    login.assert_async().await;
    tag_list.assert_async().await;
}
