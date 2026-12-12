use super::*;
use crate::commands::dto::{AccountSyncFailureReason, AppError, SyncIssueOwner};
use crate::commands::sync_commands::account_sync::{
    sync_feed_with_session_result, sync_freshrss_account_with_session_result, LeaseOnFailure,
    SyncFailure,
};
use crate::commands::sync_providers::{GReaderSession, SessionError};
use crate::domain::error::{
    CredentialFailure, CredentialFailureCause, CredentialTarget, DomainError,
};
use crate::domain::types::FeedId;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::repository::account::AccountRepository;
use crate::repository::sync_state::SyncStateScopeKey;
use std::time::Instant;

fn freshrss_feed(account: &Account) -> Feed {
    Feed {
        id: FeedId::new(),
        account_id: account.id.clone(),
        folder_id: None,
        remote_id: Some("feed/1".to_string()),
        title: "Remote".to_string(),
        url: "https://example.com/feed.xml".to_string(),
        site_url: "https://example.com".to_string(),
        icon: None,
        icon_url: None,
        unread_count: 0,
        reader_mode: "inherit".to_string(),
        web_preview_mode: "inherit".to_string(),
        created_at: None,
    }
}

fn seed_failing_feed_state(db: &Mutex<DbManager>, account: &Account, feed: &Feed) -> String {
    let scope_key = SyncStateScopeKey::feed("feed/1").as_string();
    let db_guard = db.lock().expect("test db lock should not be poisoned");
    SqliteAccountRepository::new(db_guard.writer())
        .save(account)
        .expect("account fixture should be saved");
    SqliteFeedRepository::new(db_guard.writer())
        .save(feed)
        .expect("feed fixture should be saved");
    db_guard
        .writer()
        .execute(
            "INSERT INTO sync_state (account_id, scope_key, last_error, error_count) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![account.id.as_ref(), scope_key, "earlier failure", 2],
        )
        .expect("sync_state fixture should be saved");
    scope_key
}

fn sync_state_rows(db: &Mutex<DbManager>, account: &Account) -> Vec<(String, i32, Option<String>)> {
    let db_guard = db.lock().expect("test db lock should not be poisoned");
    SqliteSyncStateRepository::new(db_guard.reader())
        .find_all_by_account(&account.id)
        .expect("sync_state rows should be readable")
        .into_iter()
        .map(|state| (state.scope_key, state.error_count, state.last_error))
        .collect()
}

fn credential_errors() -> [AppError; 2] {
    [
        AppError::from(DomainError::CredentialStore {
            failure: CredentialFailure::new(
                CredentialTarget::Password,
                CredentialFailureCause::NotAllowed,
            ),
            message: "dummy credential store failure".to_string(),
        }),
        AppError::from(DomainError::Keychain(
            "dummy needs authorization".to_string(),
        )),
    ]
}

#[tokio::test]
async fn freshrss_feed_sync_classifies_credential_session_failures_as_credential() {
    for error in credential_errors() {
        let db = Mutex::new(DbManager::new_in_memory().expect("in-memory db should open"));
        let account =
            test_sync_command_account("feed-credential-dummy", ProviderKind::FreshRss, false);
        let feed = freshrss_feed(&account);
        seed_failing_feed_state(&db, &account, &feed);

        let failure = sync_feed_with_session_result(
            &db,
            &account,
            &feed,
            Err(SessionError::Credential(error)),
        )
        .await
        .expect_err("a credential failure should fail the feed sync");

        let failure = failure.to_account_sync_error(&account);
        assert_eq!(failure.action_owner, Some(SyncIssueOwner::Credential));
        assert_eq!(failure.reason, None);
    }
}

#[tokio::test]
async fn freshrss_feed_sync_credential_failure_leaves_sync_state_untouched() {
    let db = Mutex::new(DbManager::new_in_memory().expect("in-memory db should open"));
    let account =
        test_sync_command_account("feed-credential-state-dummy", ProviderKind::FreshRss, false);
    let feed = freshrss_feed(&account);
    let scope_key = seed_failing_feed_state(&db, &account, &feed);
    let before = sync_state_rows(&db, &account);
    assert_eq!(
        before,
        vec![(scope_key, 2, Some("earlier failure".to_string()))]
    );

    for error in credential_errors() {
        sync_feed_with_session_result(&db, &account, &feed, Err(SessionError::Credential(error)))
            .await
            .expect_err("a credential failure should fail the feed sync");
    }

    assert_eq!(sync_state_rows(&db, &account), before);
}

#[tokio::test]
async fn freshrss_feed_sync_keeps_network_session_failures_with_the_scheduler() {
    let db = Mutex::new(DbManager::new_in_memory().expect("in-memory db should open"));
    let account = test_sync_command_account("feed-network-dummy", ProviderKind::FreshRss, false);
    let feed = freshrss_feed(&account);
    seed_failing_feed_state(&db, &account, &feed);

    let failure = sync_feed_with_session_result(
        &db,
        &account,
        &feed,
        Err(SessionError::Auth(AppError::from(DomainError::Network(
            "dummy offline".to_string(),
        )))),
    )
    .await
    .expect_err("a network failure should fail the feed sync");

    assert_eq!(failure.owner(), SyncIssueOwner::Scheduler);
}

#[tokio::test]
async fn freshrss_account_sync_classifies_credential_session_failures_as_credential() {
    for error in credential_errors() {
        let db = Mutex::new(DbManager::new_in_memory().expect("in-memory db should open"));
        let account =
            test_sync_command_account("account-credential-dummy", ProviderKind::FreshRss, true);

        let failure = sync_freshrss_account_with_session_result(
            &db,
            &account,
            CredentialLookupMode::Background,
            LeaseOnFailure::Release,
            Instant::now(),
            Err(SessionError::Credential(error)),
        )
        .await
        .expect_err("a credential failure should fail the account sync");

        assert_eq!(
            failure.to_account_sync_error(&account).action_owner,
            Some(SyncIssueOwner::Credential)
        );
    }
}

#[test]
fn session_failure_owner_keeps_auth_and_configuration_failures_unchanged() {
    let needs_authorization = AppError::from(DomainError::Keychain("dummy lease".to_string()));
    let rejected_login = AppError::from(DomainError::Auth("dummy rejected".to_string()));

    for (error, owner) in [
        (
            SessionError::Auth(needs_authorization),
            SyncIssueOwner::Account,
        ),
        (
            SessionError::Auth(rejected_login),
            SyncIssueOwner::Credential,
        ),
        (SessionError::MissingServerUrl, SyncIssueOwner::Account),
    ] {
        assert_eq!(SyncFailure::from(error).owner(), owner);
    }
}

#[tokio::test]
async fn freshrss_feed_sync_only_reports_rejected_credentials_for_a_marked_client_login_401() {
    for (status, content_type, bad_token_header, body, expected_reason) in [
        (
            401,
            "text/plain; charset=UTF-8",
            Some("true"),
            "Unauthorized!",
            Some(AccountSyncFailureReason::CredentialsRejected),
        ),
        (
            401,
            "text/plain",
            None,
            "Gateway authorization required",
            None,
        ),
        (
            200,
            "text/html",
            None,
            "<html><title>Maintenance</title></html>",
            None,
        ),
    ] {
        let mut server = Server::new_async().await;
        let request = server
            .mock("POST", "/api/greader.php/accounts/ClientLogin")
            .with_status(status)
            .with_header("Content-Type", content_type)
            .with_body(body);
        let request = match bad_token_header {
            Some(value) => request.with_header("Google-Bad-Token", value),
            None => request,
        };
        let login = request.create_async().await;
        let account = Account {
            server_url: Some(server.url()),
            ..test_sync_command_account("feed-client-login-dummy", ProviderKind::FreshRss, false)
        };
        let feed = freshrss_feed(&account);
        let db = Mutex::new(DbManager::new_in_memory().expect("in-memory db should open"));

        let session = GReaderSession::establish_with_password(&account, "dummy-password").await;
        let failure = sync_feed_with_session_result(&db, &account, &feed, session)
            .await
            .expect_err("ClientLogin response should fail the feed sync")
            .to_account_sync_error(&account);

        assert_eq!(failure.action_owner, Some(SyncIssueOwner::Credential));
        assert_eq!(
            failure.reason, expected_reason,
            "ClientLogin returned HTTP {status}"
        );
        assert_eq!(
            serde_json::to_value(failure)
                .expect("sync failure should serialize")
                .get("reason"),
            expected_reason
                .map(|_| serde_json::json!("credentials_rejected"))
                .as_ref()
        );
        login.assert_async().await;
    }
}
