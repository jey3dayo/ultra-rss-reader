use super::storage_mode::{self, CredentialStorage};
use super::CredentialKind;
use crate::domain::error::{DomainError, DomainResult};

mod local_file;
mod migration;
mod os_keyring;

pub(crate) use local_file::LocalFileBackend;
pub(crate) use migration::{migrate_secrets, MigrationReport};
pub(crate) use os_keyring::OsKeyringBackend;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SecretKind {
    FreshRssPassword,
    CloudflareAccess,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SecretEntry {
    pub(crate) kind: SecretKind,
    pub(crate) account_id: String,
}

pub(crate) trait SecretBackend {
    fn read(&self, entry: &SecretEntry) -> DomainResult<Option<String>>;
    fn write(&self, entry: &SecretEntry, value: &str) -> DomainResult<()>;
    fn delete(&self, entry: &SecretEntry) -> DomainResult<()>;
}

fn credential_kind(kind: SecretKind) -> CredentialKind {
    match kind {
        SecretKind::FreshRssPassword => CredentialKind::FreshRssPassword,
        SecretKind::CloudflareAccess => CredentialKind::CloudflareAccess,
    }
}

pub(crate) fn backend_for(storage: CredentialStorage) -> DomainResult<Box<dyn SecretBackend>> {
    match storage {
        CredentialStorage::OsKeychain => Ok(Box::new(OsKeyringBackend)),
        CredentialStorage::LocalFile => {
            let path = storage_mode::local_credentials_path().ok_or_else(|| {
                DomainError::Keychain("Credential storage is not initialized".to_string())
            })?;
            Ok(Box::new(LocalFileBackend::new(path)))
        }
    }
}
