use super::{keyring_service, os_keyring_failure, OsKeyringBackend};
use crate::domain::error::{DomainError, DomainResult};
use crate::infra::keyring_store::secret_backend::{SecretBackend, SecretEntry};

impl OsKeyringBackend {
    fn failure(
        entry: &SecretEntry,
        step: &str,
        error: security_framework::base::Error,
    ) -> DomainError {
        let reason = format!("os-status={}", error.code());
        let failure = os_keyring_failure(entry, step, &reason);
        tracing::warn!("{failure}");
        failure
    }

    fn keychain(
        entry: &SecretEntry,
    ) -> DomainResult<security_framework::os::macos::keychain::SecKeychain> {
        use security_framework::os::macos::keychain::{SecKeychain, SecPreferencesDomain};
        SecKeychain::default_for_domain(SecPreferencesDomain::User)
            .map_err(|error| Self::failure(entry, "get-default-keychain", error))
    }
}

impl SecretBackend for OsKeyringBackend {
    fn read(&self, entry: &SecretEntry) -> DomainResult<Option<String>> {
        use security_framework::os::macos::passwords::find_generic_password;
        let keychain = Self::keychain(entry)?;
        match find_generic_password(
            Some(&[keychain]),
            keyring_service(entry.kind),
            &entry.account_id,
        ) {
            Ok((value, _)) => String::from_utf8(value.to_vec())
                .map(Some)
                .map_err(|_| os_keyring_failure(entry, "find", "invalid-utf8")),
            Err(error) if error.code() == -25300 => Ok(None),
            Err(error) => Err(Self::failure(entry, "find", error)),
        }
    }

    fn write(&self, entry: &SecretEntry, value: &str) -> DomainResult<()> {
        Self::keychain(entry)?
            .set_generic_password(
                keyring_service(entry.kind),
                &entry.account_id,
                value.as_bytes(),
            )
            .map_err(|error| Self::failure(entry, "set", error))
    }

    fn delete(&self, entry: &SecretEntry) -> DomainResult<()> {
        use security_framework::os::macos::passwords::find_generic_password;
        let keychain = Self::keychain(entry)?;
        match find_generic_password(
            Some(&[keychain]),
            keyring_service(entry.kind),
            &entry.account_id,
        ) {
            Ok((_, item)) => {
                item.delete();
                if self.read(entry)?.is_some() {
                    return Err(os_keyring_failure(entry, "delete", "item-still-present"));
                }
                Ok(())
            }
            Err(error) if error.code() == -25300 => Ok(()),
            Err(error) => Err(Self::failure(entry, "find-for-delete", error)),
        }
    }
}
