use super::{keyring_service, os_keyring_failure, OsKeyringBackend};
use crate::domain::error::DomainResult;
use crate::infra::keyring_store::diagnostics::{
    keyring_failure_reason, log_keyring_error, KeyringOp,
};
use crate::infra::keyring_store::secret_backend::{credential_kind, SecretBackend, SecretEntry};

impl OsKeyringBackend {
    fn keyring_entry(entry: &SecretEntry, op: KeyringOp) -> DomainResult<keyring::Entry> {
        keyring::Entry::new(keyring_service(entry.kind), &entry.account_id).map_err(|error| {
            log_keyring_error(credential_kind(entry.kind), op, &error);
            os_keyring_failure(entry, "create-entry", keyring_failure_reason(&error))
        })
    }
}

impl SecretBackend for OsKeyringBackend {
    fn read(&self, entry: &SecretEntry) -> DomainResult<Option<String>> {
        let credential_kind = credential_kind(entry.kind);
        match Self::keyring_entry(entry, KeyringOp::Load)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => {
                log_keyring_error(credential_kind, KeyringOp::Load, &error);
                Err(os_keyring_failure(
                    entry,
                    "find",
                    keyring_failure_reason(&error),
                ))
            }
        }
    }

    fn write(&self, entry: &SecretEntry, value: &str) -> DomainResult<()> {
        let credential_kind = credential_kind(entry.kind);
        Self::keyring_entry(entry, KeyringOp::Save)?
            .set_password(value)
            .map_err(|error| {
                log_keyring_error(credential_kind, KeyringOp::Save, &error);
                os_keyring_failure(entry, "set", keyring_failure_reason(&error))
            })
    }

    fn delete(&self, entry: &SecretEntry) -> DomainResult<()> {
        let credential_kind = credential_kind(entry.kind);
        match Self::keyring_entry(entry, KeyringOp::Remove)?.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => {
                log_keyring_error(credential_kind, KeyringOp::Remove, &error);
                Err(os_keyring_failure(
                    entry,
                    "delete",
                    keyring_failure_reason(&error),
                ))
            }
        }
    }
}
