use super::dev_store_file::{read_dev_store, validate_dev_credential_account_id, write_dev_store};
use super::dev_store_lock::{delete_dev_password_at_path, with_dev_store_lock};
use super::diagnostics::{log_keyring_access_failed, log_keyring_error, CredentialKind, KeyringOp};
use crate::domain::error::{DomainError, DomainResult};
use std::path::Path;
use zeroize::Zeroizing;

#[cfg(debug_assertions)]
const SERVICE: &str = "ultra-rss-reader-raindrop-dev";
#[cfg(not(debug_assertions))]
const SERVICE: &str = "ultra-rss-reader-raindrop";
const ACCOUNT: &str = "personal-token";
const DEV_STORE_KEY: &str = "raindrop:personal-token";

pub(crate) fn read() -> DomainResult<Option<Zeroizing<String>>> {
    read_with_dev_path(super::dev_store_path::platform_dev_credentials_path().as_deref())
}

pub(crate) fn write(token: &str) -> DomainResult<()> {
    write_with_dev_path(
        token,
        super::dev_store_path::platform_dev_credentials_path().as_deref(),
    )
}

pub(crate) fn remove() -> DomainResult<()> {
    remove_with_dev_path(super::dev_store_path::platform_dev_credentials_path().as_deref())
}

fn read_with_dev_path(dev_path: Option<&Path>) -> DomainResult<Option<Zeroizing<String>>> {
    let _read_guard = super::credential_read_guard()?;
    if let Some(path) = dev_path {
        return read_dev_token(path);
    }
    let entry = keyring_entry(KeyringOp::Load)?;
    read_native_entry(&entry)
}

fn write_with_dev_path(token: &str, dev_path: Option<&Path>) -> DomainResult<()> {
    let _write_guard = super::credential_write_guard()?;
    if let Some(path) = dev_path {
        validate_dev_credential_account_id(DEV_STORE_KEY)?;
        with_dev_store_lock(path, || {
            let mut store = read_dev_store(path)?;
            store.insert(DEV_STORE_KEY.to_string(), token.to_string());
            write_dev_store(path, &store)
        })?;
        return verify_token_readback(Some(token), || read_dev_token(path));
    }
    let entry = keyring_entry(KeyringOp::Save)?;
    write_native_entry(token, &entry, || read_native_entry(&entry))
}

fn remove_with_dev_path(dev_path: Option<&Path>) -> DomainResult<()> {
    let _write_guard = super::credential_write_guard()?;
    if let Some(path) = dev_path {
        with_dev_store_lock(path, || delete_dev_password_at_path(path, DEV_STORE_KEY))?;
        return verify_token_readback(None, || read_dev_token(path));
    }
    let entry = keyring_entry(KeyringOp::Remove)?;
    remove_native_entry(&entry, || read_native_entry(&entry))
}

fn keyring_entry(op: KeyringOp) -> DomainResult<keyring::Entry> {
    keyring::Entry::new(SERVICE, ACCOUNT).map_err(|error| {
        log_keyring_error(CredentialKind::Raindrop, op, &error);
        DomainError::Keychain("Failed to access Raindrop token in OS keyring".into())
    })
}

fn read_dev_token(path: &Path) -> DomainResult<Option<Zeroizing<String>>> {
    let store = read_dev_store(path).inspect_err(|_| {
        log_keyring_access_failed(CredentialKind::Raindrop, KeyringOp::Load, "dev-store");
    })?;
    Ok(store.get(DEV_STORE_KEY).cloned().map(Zeroizing::new))
}

fn read_native_entry(entry: &keyring::Entry) -> DomainResult<Option<Zeroizing<String>>> {
    match entry.get_password() {
        Ok(token) => Ok(Some(Zeroizing::new(token))),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => {
            log_keyring_error(CredentialKind::Raindrop, KeyringOp::Load, &error);
            Err(DomainError::Keychain(
                "Failed to read Raindrop token from OS keyring".into(),
            ))
        }
    }
}

fn write_native_entry<F>(token: &str, entry: &keyring::Entry, read_back: F) -> DomainResult<()>
where
    F: FnOnce() -> DomainResult<Option<Zeroizing<String>>>,
{
    if let Err(error) = entry.set_password(token) {
        log_keyring_error(CredentialKind::Raindrop, KeyringOp::Save, &error);
        return Err(DomainError::Keychain(
            "Failed to save Raindrop token to OS keyring".into(),
        ));
    }
    verify_token_readback(Some(token), read_back)
}

fn remove_native_entry<F>(entry: &keyring::Entry, read_back: F) -> DomainResult<()>
where
    F: FnOnce() -> DomainResult<Option<Zeroizing<String>>>,
{
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => verify_token_readback(None, read_back),
        Err(error) => {
            log_keyring_error(CredentialKind::Raindrop, KeyringOp::Remove, &error);
            Err(DomainError::Keychain(
                "Failed to remove Raindrop token from OS keyring".into(),
            ))
        }
    }
}

fn verify_token_readback<F>(expected: Option<&str>, read_back: F) -> DomainResult<()>
where
    F: FnOnce() -> DomainResult<Option<Zeroizing<String>>>,
{
    let actual = match read_back() {
        Ok(actual) => actual,
        Err(_) => {
            log_keyring_access_failed(CredentialKind::Raindrop, KeyringOp::Verify, "read-failed");
            return Err(verification_error());
        }
    };
    let actual_token = actual.as_deref().map(String::as_str);
    let matches = match expected {
        Some(expected_token) => actual_token == Some(expected_token),
        None => actual_token.is_none(),
    };
    if matches {
        return Ok(());
    }
    let reason = match (expected, actual_token) {
        (Some(_), None) => "missing",
        _ => "mismatch",
    };
    log_keyring_access_failed(CredentialKind::Raindrop, KeyringOp::Verify, reason);
    Err(verification_error())
}

fn verification_error() -> DomainError {
    DomainError::Keychain("Failed to verify Raindrop token in credential store".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::{platform_info_for_kind, PlatformKind};
    use std::cell::Cell;

    const SENTINEL: &str = "secret-detail";

    fn mock_entry() -> keyring::Entry {
        keyring::Entry::new_with_credential(Box::new(keyring::mock::MockCredential::default()))
    }

    fn set_mock_error(entry: &keyring::Entry, reason: &str) {
        let mock = entry
            .get_credential()
            .downcast_ref::<keyring::mock::MockCredential>()
            .expect("injected entry should use the mock keyring");
        mock.set_error(keyring::Error::PlatformFailure(Box::new(
            std::io::Error::other(reason),
        )));
    }

    fn stored_json(path: &Path) -> serde_json::Value {
        serde_json::from_str(
            &std::fs::read_to_string(path).expect("dev store fixture should be readable"),
        )
        .expect("dev store fixture should contain valid JSON")
    }

    #[test]
    fn native_read_returns_none_on_no_entry_and_some_when_present() {
        let entry = mock_entry();
        assert!(read_native_entry(&entry)
            .expect("empty mock keyring should read as no entry")
            .is_none());

        entry
            .set_password("dummy-token")
            .expect("mock credential should accept a seeded token");
        let token = read_native_entry(&entry)
            .expect("seeded mock keyring should read")
            .expect("seeded token should be present");
        assert_eq!(token.as_str(), "dummy-token");
    }

    #[test]
    fn native_read_maps_platform_failure_to_keychain_error_without_leaking_detail() {
        let entry = mock_entry();
        set_mock_error(&entry, SENTINEL);

        let error = read_native_entry(&entry)
            .expect_err("platform failure should surface as a keychain error");
        assert!(matches!(error, DomainError::Keychain(_)));
        assert!(!error.to_string().contains(SENTINEL));
    }

    #[test]
    fn native_write_verifies_readback_and_rejects_mismatch_or_missing() {
        let entry = mock_entry();
        write_native_entry("dummy-token", &entry, || {
            Ok(Some(Zeroizing::new("dummy-token".to_string())))
        })
        .expect("matching readback should verify");

        let mismatch = write_native_entry("dummy-token", &entry, || {
            Ok(Some(Zeroizing::new("other-token".to_string())))
        })
        .expect_err("mismatched readback should fail verification");
        assert!(matches!(mismatch, DomainError::Keychain(_)));

        let missing = write_native_entry("dummy-token", &entry, || Ok(None))
            .expect_err("missing readback should fail verification");
        assert!(matches!(missing, DomainError::Keychain(_)));

        let failing_entry = mock_entry();
        failing_entry
            .set_password("old-token")
            .expect("mock credential should accept a seeded token");
        set_mock_error(&failing_entry, SENTINEL);
        let read_back_called = Cell::new(false);
        let write_error = write_native_entry("dummy-token", &failing_entry, || {
            read_back_called.set(true);
            Ok(None)
        })
        .expect_err("failed write should surface as a keychain error");
        assert!(matches!(write_error, DomainError::Keychain(_)));
        assert!(!write_error.to_string().contains(SENTINEL));
        assert!(
            !read_back_called.get(),
            "failed write should not attempt readback verification"
        );
    }

    #[test]
    fn native_remove_ignores_no_entry_and_rejects_remaining_entry() {
        let entry = mock_entry();
        remove_native_entry(&entry, || Ok(None))
            .expect("missing entry should be treated as already removed");

        let remaining = remove_native_entry(&entry, || {
            Ok(Some(Zeroizing::new("dummy-token".to_string())))
        })
        .expect_err("remaining readback should fail verification");
        assert!(matches!(remaining, DomainError::Keychain(_)));
    }

    #[test]
    fn dev_store_round_trips_and_isolates_raindrop_key_from_accounts() {
        let dir = tempfile::tempdir().expect("temp dir should be created");
        let path = dir.path().join("dev-credentials.json");
        std::fs::write(&path, r#"{"acc-1":"account-secret"}"#)
            .expect("dev store fixture should be writable");

        assert!(read_with_dev_path(Some(&path))
            .expect("missing raindrop key should read as none")
            .is_none());

        write_with_dev_path("dummy-raindrop-token", Some(&path))
            .expect("dev store write should verify");
        assert_eq!(
            read_with_dev_path(Some(&path))
                .expect("dev store read should succeed")
                .as_deref()
                .map(String::as_str),
            Some("dummy-raindrop-token")
        );
        let stored = stored_json(&path);
        assert_eq!(stored[DEV_STORE_KEY], "dummy-raindrop-token");
        assert_eq!(stored["acc-1"], "account-secret");

        remove_with_dev_path(Some(&path)).expect("dev store remove should verify");
        assert!(read_with_dev_path(Some(&path))
            .expect("removed raindrop key should read as none")
            .is_none());
        let stored = stored_json(&path);
        assert_eq!(stored["acc-1"], "account-secret");
        assert!(stored.get(DEV_STORE_KEY).is_none());
    }

    #[test]
    fn local_file_storage_mode_does_not_route_raindrop_into_local_credentials_json() {
        let mut info = platform_info_for_kind(PlatformKind::Macos);
        let env = |key: &str| match key {
            "DEV_CREDENTIALS" => Some("1".to_string()),
            "HOME" => Some("/nonexistent-dummy-home".to_string()),
            _ => None,
        };
        assert!(
            !info.capabilities.uses_dev_file_credentials,
            "platform_info_for_kind should start without dev file credentials"
        );
        assert_eq!(
            super::super::dev_store_path::dev_credentials_path_for_platform(&info, env),
            None,
            "local file mode must not route the raindrop token into credentials.json"
        );

        info.capabilities.uses_dev_file_credentials = true;
        let path = super::super::dev_store_path::dev_credentials_path_for_platform(&info, env)
            .expect("dev file credentials should resolve the dev store path");
        assert_eq!(
            path.file_name().and_then(|name| name.to_str()),
            Some("dev-credentials.json")
        );
    }
}
