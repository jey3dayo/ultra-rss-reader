use super::*;
use crate::commands::dto::AppError;
use crate::commands::sync_commands::account_sync::{
    release_lease_after_failed_interactive_sync, LeaseOnFailure, StartupCredentialPolicy,
};
use crate::commands::sync_providers::GReaderSession;
use crate::infra::keyring_store::session_cache::{get, invalidate, SessionCredentials};
use crate::infra::keyring_store::CredentialLookupMode;
use crate::infra::provider::greader::GReaderProvider;

fn granted_session(account: &Account) -> GReaderSession {
    let generation = invalidate(account.id.as_ref()).unwrap();
    GReaderSession::from_provider_for_tests(GReaderProvider::for_freshrss("https://example.com"))
        .grant_lease(
            account,
            generation,
            SessionCredentials {
                password: zeroize::Zeroizing::new("dummy-password".into()),
                access: None,
            },
        )
        .unwrap()
}

fn sync_failure() -> Result<(), AppError> {
    Err(AppError::UserVisible {
        message: "dummy sync failure".into(),
    })
}

#[test]
fn failed_interactive_setup_sync_releases_only_its_own_lease() {
    let account =
        test_sync_command_account("interactive-lease-dummy", ProviderKind::FreshRss, true);

    let session = granted_session(&account);
    release_lease_after_failed_interactive_sync(
        CredentialLookupMode::Background,
        LeaseOnFailure::Release,
        &account,
        &session,
        &sync_failure(),
    );
    assert!(
        get(&account).is_ok(),
        "background failure must not touch the lease"
    );

    release_lease_after_failed_interactive_sync(
        CredentialLookupMode::Interactive,
        LeaseOnFailure::Release,
        &account,
        &session,
        &Ok(()),
    );
    assert!(
        get(&account).is_ok(),
        "successful setup sync keeps its lease"
    );

    let stale = session;
    let _newer = granted_session(&account);
    release_lease_after_failed_interactive_sync(
        CredentialLookupMode::Interactive,
        LeaseOnFailure::Release,
        &account,
        &stale,
        &sync_failure(),
    );
    assert!(get(&account).is_ok(), "stale failure dropped a newer lease");

    let current = granted_session(&account);
    release_lease_after_failed_interactive_sync(
        CredentialLookupMode::Interactive,
        LeaseOnFailure::Release,
        &account,
        &current,
        &sync_failure(),
    );
    assert!(
        get(&account).is_err(),
        "failed setup sync left its lease behind"
    );
}

#[test]
fn failed_startup_sync_keeps_the_lease_its_login_granted() {
    let account =
        test_sync_command_account("startup-lease-kept-dummy", ProviderKind::FreshRss, true);
    let session = granted_session(&account);

    release_lease_after_failed_interactive_sync(
        CredentialLookupMode::Interactive,
        StartupCredentialPolicy::ReadStore.lease_on_failure(),
        &account,
        &session,
        &sync_failure(),
    );

    assert!(
        get(&account).is_ok(),
        "a sync failure after login must not drop the startup lease"
    );
}

#[test]
fn only_the_startup_read_policy_keeps_the_lease_after_a_failed_sync() {
    assert_eq!(
        StartupCredentialPolicy::ReadStore.lease_on_failure(),
        LeaseOnFailure::Keep
    );
    assert_eq!(
        StartupCredentialPolicy::Background.lease_on_failure(),
        LeaseOnFailure::Release
    );
}

#[test]
fn background_startup_policy_never_reads_the_credential_store() {
    let account =
        test_sync_command_account("startup-background-dummy", ProviderKind::FreshRss, true);

    invalidate(account.id.as_ref()).unwrap();
    assert_eq!(
        StartupCredentialPolicy::Background.mode_for(&account),
        CredentialLookupMode::Background
    );

    granted_session(&account);
    assert_eq!(
        StartupCredentialPolicy::Background.mode_for(&account),
        CredentialLookupMode::Background
    );
}

#[test]
fn read_store_policy_reads_the_credential_store_only_without_a_lease_on_macos() {
    let account =
        test_sync_command_account("startup-read-store-dummy", ProviderKind::FreshRss, true);

    invalidate(account.id.as_ref()).unwrap();
    let without_lease = StartupCredentialPolicy::ReadStore.mode_for(&account);
    #[cfg(target_os = "macos")]
    assert_eq!(
        without_lease,
        CredentialLookupMode::for_user_sync(account.id.as_ref()),
        "startup must resolve credentials like a user-initiated sync"
    );
    #[cfg(not(target_os = "macos"))]
    assert_eq!(without_lease, CredentialLookupMode::Background);

    granted_session(&account);
    assert_eq!(
        StartupCredentialPolicy::ReadStore.mode_for(&account),
        CredentialLookupMode::Background,
        "an existing lease means no credential store read"
    );
}

#[cfg(target_os = "macos")]
mod with_leased_login {
    use super::*;
    use crate::commands::sync_commands::account_sync::{
        sync_account, sync_account_with_lease_policy, sync_account_with_mode,
    };
    use crate::infra::keyring_store::session_cache::grant;
    use crate::infra::keyring_store::{uses_dev_credential_store, NEEDS_AUTH};

    async fn server_failing_after_login() -> mockito::ServerGuard {
        let mut server = Server::new_async().await;
        server
            .mock("POST", "/api/greader.php/accounts/ClientLogin")
            .with_body("Auth=dummy-auth\n")
            .create_async()
            .await;
        server
            .mock("GET", mockito::Matcher::Any)
            .with_status(500)
            .create_async()
            .await;
        server
    }

    fn leased_account(id: &str, server_url: &str) -> Account {
        let account = Account {
            server_url: Some(server_url.to_string()),
            ..test_sync_command_account(id, ProviderKind::FreshRss, true)
        };
        let generation = invalidate(account.id.as_ref()).unwrap();
        grant(
            &account,
            generation,
            SessionCredentials {
                password: zeroize::Zeroizing::new("leased-dummy-password".into()),
                access: None,
            },
        )
        .unwrap();
        account
    }

    #[tokio::test]
    async fn interactive_startup_sync_keeps_the_lease_when_a_later_sync_call_fails() {
        assert!(
            !uses_dev_credential_store(),
            "needs the Keychain lease path"
        );
        let server = server_failing_after_login().await;
        let account = leased_account("startup-keep-after-failure-dummy", &server.url());
        let db = Mutex::new(DbManager::new_in_memory().unwrap());

        sync_account_with_lease_policy(
            &db,
            &account,
            CredentialLookupMode::Interactive,
            StartupCredentialPolicy::ReadStore.lease_on_failure(),
        )
        .await
        .expect_err("the sync call after login should fail");

        assert!(get(&account).is_ok(), "startup sync dropped the lease");
    }

    #[tokio::test]
    async fn interactive_manual_sync_still_drops_the_lease_when_a_later_sync_call_fails() {
        assert!(
            !uses_dev_credential_store(),
            "needs the Keychain lease path"
        );
        let server = server_failing_after_login().await;
        let account = leased_account("manual-drop-after-failure-dummy", &server.url());
        let db = Mutex::new(DbManager::new_in_memory().unwrap());

        sync_account_with_mode(&db, &account, CredentialLookupMode::Interactive)
            .await
            .expect_err("the sync call after login should fail");

        assert!(get(&account).is_err(), "manual sync must keep dropping it");
    }

    #[tokio::test]
    async fn background_sync_without_a_lease_needs_authorization_without_reading_the_store() {
        let account =
            test_sync_command_account("background-no-lease-dummy", ProviderKind::FreshRss, true);
        invalidate(account.id.as_ref()).unwrap();
        let db = Mutex::new(DbManager::new_in_memory().unwrap());

        let error = sync_account(&db, &account)
            .await
            .expect_err("background work needs a lease");

        assert!(error.to_string().contains(NEEDS_AUTH), "{error}");
    }
}
