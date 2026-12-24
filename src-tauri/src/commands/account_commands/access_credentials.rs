use serde::{Deserialize, Serialize};
use std::fmt;

use crate::commands::dto::{AppError, CredentialRollbackTarget};
use crate::domain::account::Account;
use crate::domain::error::{CredentialFailureCause, DomainError};
use crate::domain::provider::ProviderKind;
use crate::infra::keyring_store::{
    self,
    cloudflare_access::{
        AccessOperation, AccessSnapshot, AccessStoreError, CloudflareAccess, CloudflareAccessStore,
        OsCloudflareAccessStore,
    },
};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub enum CloudflareAccessArg {
    Keep {},
    Replace {
        #[serde(rename = "clientId")]
        client_id: String,
        #[serde(rename = "clientSecret")]
        client_secret: String,
    },
    Remove {},
}

impl Default for CloudflareAccessArg {
    fn default() -> Self {
        Self::Keep {}
    }
}

impl fmt::Debug for CloudflareAccessArg {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Keep {} => "CloudflareAccessArg::Keep",
            Self::Replace { .. } => "CloudflareAccessArg::Replace([redacted])",
            Self::Remove {} => "CloudflareAccessArg::Remove",
        })
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum CloudflareAccessMetadata {
    Loaded { client_id: Option<String> },
    AuthorizationRequired,
}

pub(super) trait AccountCredentialStore: CloudflareAccessStore {
    fn password(&self, id: &str) -> Result<Option<String>, AppError>;
    fn set_password(&self, id: &str, password: &str) -> Result<(), AppError>;
    fn delete_password(&self, id: &str) -> Result<(), AppError>;
}

pub(super) struct OsAccountCredentialStore;

impl CloudflareAccessStore for OsAccountCredentialStore {
    fn load(&self, id: &str) -> Result<Option<CloudflareAccess>, AccessStoreError> {
        OsCloudflareAccessStore.load(id)
    }
    fn save(&self, id: &str, access: &CloudflareAccess) -> Result<(), AccessStoreError> {
        OsCloudflareAccessStore.save(id, access)
    }
    fn remove(&self, id: &str) -> Result<(), AccessStoreError> {
        OsCloudflareAccessStore.remove(id)
    }
    fn snapshot(&self, id: &str) -> Result<AccessSnapshot, AccessStoreError> {
        OsCloudflareAccessStore.snapshot(id)
    }
    fn restore(&self, id: &str, snapshot: &AccessSnapshot) -> Result<(), AccessStoreError> {
        OsCloudflareAccessStore.restore(id, snapshot)
    }
}

impl AccountCredentialStore for OsAccountCredentialStore {
    fn password(&self, id: &str) -> Result<Option<String>, AppError> {
        keyring_store::get_optional_password(id).map_err(AppError::from)
    }
    fn set_password(&self, id: &str, password: &str) -> Result<(), AppError> {
        keyring_store::set_password(id, password).map_err(AppError::from)
    }
    fn delete_password(&self, id: &str) -> Result<(), AppError> {
        keyring_store::delete_password(id).map_err(AppError::from)
    }
}

fn store_error(error: AccessStoreError, operation: AccessOperation) -> AppError {
    DomainError::CredentialStore {
        failure: error.failure(operation),
        message: error.to_string(),
    }
    .into()
}

fn account_url(account: &Account) -> Result<&str, AppError> {
    account
        .server_url
        .as_deref()
        .ok_or_else(|| AppError::UserVisible {
            message: "Cloudflare Access requires an HTTPS FreshRSS server URL.".into(),
        })
}

#[cfg(any(target_os = "macos", test))]
fn cached_access_metadata(account: &Account) -> Result<CloudflareAccessMetadata, AppError> {
    match keyring_store::session_cache::get(account) {
        Ok(cached) => Ok(CloudflareAccessMetadata::Loaded {
            client_id: cached
                .access
                .as_ref()
                .map(|access| access.client_id().to_string()),
        }),
        Err(DomainError::Keychain(message)) if message == keyring_store::NEEDS_AUTH => {
            Ok(CloudflareAccessMetadata::AuthorizationRequired)
        }
        Err(error) => Err(error.into()),
    }
}

#[cfg(any(target_os = "macos", test))]
fn settings_metadata_reads_store(is_macos: bool, uses_file_store: bool) -> bool {
    !is_macos || uses_file_store
}

/// macOS reads the session lease, or the local file store when active, so that opening
/// settings never prompts for Keychain access.
pub(super) fn settings_access_metadata(
    account: &Account,
    store: &impl CloudflareAccessStore,
) -> Result<CloudflareAccessMetadata, AppError> {
    #[cfg(any(target_os = "macos", test))]
    if !settings_metadata_reads_store(
        cfg!(target_os = "macos"),
        keyring_store::uses_local_file_storage(),
    ) {
        return cached_access_metadata(account);
    }
    access_metadata(account, store)
}

pub(super) fn access_metadata(
    account: &Account,
    store: &impl CloudflareAccessStore,
) -> Result<CloudflareAccessMetadata, AppError> {
    if account.kind != ProviderKind::FreshRss {
        return Err(AppError::UserVisible {
            message: "Cloudflare Access is only supported for FreshRSS accounts.".into(),
        });
    }
    let access = store
        .load(account.id.as_ref())
        .map_err(|error| store_error(error, AccessOperation::Read))?;
    // Metadata permits settings recovery after a URL import changed the origin.
    Ok(CloudflareAccessMetadata::Loaded {
        client_id: access.map(|access| access.client_id().to_string()),
    })
}

fn planned_access(
    account: &Account,
    action: &CloudflareAccessArg,
    previous: Option<&CloudflareAccess>,
) -> Result<Option<CloudflareAccess>, AppError> {
    match action {
        CloudflareAccessArg::Keep {} => {
            if let Some(access) = previous {
                if account.kind != ProviderKind::FreshRss {
                    return Err(AppError::UserVisible {
                        message: "Remove Cloudflare Access before changing account provider."
                            .into(),
                    });
                }
                access.ensure_origin(account_url(account)?)?;
            }
            Ok(previous.cloned())
        }
        CloudflareAccessArg::Replace {
            client_id,
            client_secret,
        } => {
            if account.kind != ProviderKind::FreshRss {
                return Err(AppError::UserVisible {
                    message: "Cloudflare Access is only supported for FreshRSS accounts.".into(),
                });
            }
            Ok(Some(CloudflareAccess::new(
                client_id,
                client_secret,
                account_url(account)?,
            )?))
        }
        CloudflareAccessArg::Remove {} => Ok(None),
    }
}

fn write_access(
    store: &impl CloudflareAccessStore,
    id: &str,
    access: Option<&CloudflareAccess>,
) -> Result<(), AppError> {
    match access {
        Some(access) => store.save(id, access),
        None => store.remove(id),
    }
    .map_err(|error| store_error(error, AccessOperation::Write))
}

fn is_unverified(error: &AppError) -> bool {
    matches!(
        error,
        AppError::CredentialStore { credential_failure, .. }
            if credential_failure.cause == CredentialFailureCause::Unverified
    )
}

fn is_unreadable(error: &AppError) -> bool {
    matches!(
        error,
        AppError::CredentialStore { credential_failure, .. }
            if credential_failure.cause == CredentialFailureCause::Unreadable
    )
}

fn restore_access(
    store: &impl CloudflareAccessStore,
    id: &str,
    snapshot: &AccessSnapshot,
) -> Result<(), AppError> {
    store
        .restore(id, snapshot)
        .map_err(|error| store_error(error, AccessOperation::Write))?;
    let restored = store
        .snapshot(id)
        .map_err(|error| store_error(error, AccessOperation::Read))?;
    if &restored == snapshot {
        Ok(())
    } else {
        Err(store_error(
            AccessStoreError::Verification,
            AccessOperation::Write,
        ))
    }
}

fn rollback_error(
    original: AppError,
    password_failed: bool,
    access_rollback_failed: Option<bool>,
) -> AppError {
    let access_failed = access_rollback_failed.unwrap_or(false);
    if !password_failed && !access_failed {
        return original;
    }
    let message = format!(
        "{original} Credential rollback failed (FreshRSS password: {}; Cloudflare Access: {}). Recovery required: re-enter credentials or remove Access in account settings before reconnecting.",
        if password_failed { "failed" } else { "restored" },
        if access_failed { "failed" } else { "restored" },
    );
    let mut credential_rollback_targets = Vec::new();
    if password_failed {
        credential_rollback_targets.push(CredentialRollbackTarget::Password);
    }
    if access_failed {
        credential_rollback_targets.push(CredentialRollbackTarget::CloudflareAccess);
    }
    if credential_rollback_targets.is_empty() {
        return AppError::UserVisible { message };
    }
    AppError::UserVisibleCredentialRollback {
        message,
        credential_rollback_targets,
    }
}

/// Covers both failed writes and failed readback after a successful write.
pub(super) fn persist_account_credentials<T>(
    account: &Account,
    password: Option<&str>,
    action: &CloudflareAccessArg,
    creating: bool,
    store: &impl AccountCredentialStore,
    persist_account: impl FnOnce() -> Result<T, AppError>,
) -> Result<T, AppError> {
    let id = account.id.as_ref();
    #[cfg(any(target_os = "macos", test))]
    let prior_lease = keyring_store::session_cache::take_leased_password(id)?;
    let validated_replacement = if matches!(action, CloudflareAccessArg::Keep {}) {
        None
    } else {
        planned_access(account, action, None)?
    };
    let change_access = !matches!(action, CloudflareAccessArg::Keep {});
    let mut access_inaccessible = false;
    let mut previous_access = if creating {
        Some(AccessSnapshot::Missing)
    } else {
        match store.snapshot(id) {
            Ok(snapshot) => Some(snapshot),
            // The write and its readback decide a replacement or removal; only the rollback needs the old value.
            Err(AccessStoreError::Unavailable) if change_access => None,
            // An entry another build created cannot be read, so it is deleted and recreated.
            Err(AccessStoreError::Inaccessible) if change_access => {
                access_inaccessible = true;
                None
            }
            Err(error) => return Err(store_error(error, AccessOperation::Read)),
        }
    };
    let previous_configured = match &previous_access {
        Some(snapshot) if !change_access => snapshot
            .configured()
            .map_err(|error| store_error(error, AccessOperation::Read))?,
        _ => None,
    };
    let next_access = if change_access {
        validated_replacement
    } else {
        planned_access(account, action, previous_configured)?
    };
    let password = password
        .filter(|value| !value.is_empty())
        .filter(|_| account.kind == ProviderKind::FreshRss);
    let mut password_inaccessible = false;
    let previous_password = if password.is_some() && !creating {
        match store.password(id) {
            Ok(previous) => previous,
            Err(error) if is_unreadable(&error) => {
                password_inaccessible = true;
                None
            }
            Err(error) => return Err(error),
        }
    } else {
        None
    };
    if password_inaccessible {
        store.delete_password(id)?;
    }
    let mut password_attempted = false;
    let mut access_attempted = false;
    let mut access_written = false;
    let result = (|| {
        if let Some(password) = password {
            password_attempted = true;
            store.set_password(id, password)?;
        }
        if change_access {
            access_attempted = true;
            if access_inaccessible {
                let removed = store
                    .remove(id)
                    .map_err(|error| store_error(error, AccessOperation::Write));
                access_written = matches!(&removed, Err(error) if is_unverified(error));
                removed?;
                previous_access = Some(AccessSnapshot::Missing);
            }
            let written = write_access(store, id, next_access.as_ref());
            access_written = match &written {
                Ok(()) => true,
                Err(error) => is_unverified(error),
            };
            written?;
        }
        persist_account()
    })();
    match result {
        Ok(value) => {
            #[cfg(any(target_os = "macos", test))]
            keyring_store::session_cache::grant_saved(account, password, prior_lease, next_access);
            Ok(value)
        }
        Err(error) => {
            let access_failed = access_attempted
                && match &previous_access {
                    Some(snapshot) => restore_access(store, id, snapshot).is_err(),
                    None => access_written,
                };
            let password_failed = password_attempted
                && match previous_password.as_deref() {
                    Some(previous) => store
                        .set_password(id, previous)
                        .and_then(|()| {
                            if store.password(id)?.as_deref() == Some(previous) {
                                Ok(())
                            } else {
                                Err(AppError::from(DomainError::Keychain(
                                    "Password rollback could not be verified.".into(),
                                )))
                            }
                        })
                        .is_err(),
                    None => store
                        .delete_password(id)
                        .and_then(|()| {
                            if store.password(id)?.is_none() {
                                Ok(())
                            } else {
                                Err(AppError::from(DomainError::Keychain(
                                    "Password cleanup could not be verified.".into(),
                                )))
                            }
                        })
                        .is_err(),
                };
            Err(rollback_error(
                error,
                password_failed,
                change_access.then_some(access_failed),
            ))
        }
    }
}

pub(super) fn delete_account_credentials(
    id: &str,
    store: &impl AccountCredentialStore,
    delete_account: impl FnOnce() -> Result<(), AppError>,
) -> Result<(), AppError> {
    #[cfg(target_os = "macos")]
    keyring_store::session_cache::invalidate(id)?;
    let previous = store
        .snapshot(id)
        .map_err(|error| store_error(error, AccessOperation::Read))?;
    if let Err(error) = write_access(store, id, None) {
        let access_failed = restore_access(store, id, &previous).is_err();
        return Err(rollback_error(error, false, Some(access_failed)));
    }
    if let Err(error) = delete_account() {
        let access_failed = restore_access(store, id, &previous).is_err();
        return Err(rollback_error(error, false, Some(access_failed)));
    }
    if store.delete_password(id).is_err() {
        tracing::warn!("FreshRSS password cleanup failed after account deletion");
    }
    Ok(())
}

#[cfg(test)]
mod tests;
