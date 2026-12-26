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

struct AccessPlan {
    previous: Option<AccessSnapshot>,
    next: Option<CloudflareAccess>,
    inaccessible: bool,
    changing: bool,
}

struct PasswordPlan<'a> {
    value: Option<&'a str>,
    previous: Option<String>,
}

#[derive(Default)]
struct WriteState {
    password_attempted: bool,
    access_attempted: bool,
    access_written: bool,
}

fn snapshot_access(
    store: &impl AccountCredentialStore,
    id: &str,
    changing: bool,
) -> Result<(Option<AccessSnapshot>, bool), AppError> {
    match store.snapshot(id) {
        Ok(snapshot) => Ok((Some(snapshot), false)),
        // The write and its readback decide a replacement or removal; only the rollback needs the old value.
        Err(AccessStoreError::Unavailable) if changing => Ok((None, false)),
        // An entry another build created cannot be read, so it is deleted and recreated.
        Err(AccessStoreError::Inaccessible) if changing => Ok((None, true)),
        Err(error) => Err(store_error(error, AccessOperation::Read)),
    }
}

fn configured_access(
    snapshot: Option<&AccessSnapshot>,
) -> Result<Option<&CloudflareAccess>, AppError> {
    match snapshot {
        Some(snapshot) => snapshot
            .configured()
            .map_err(|error| store_error(error, AccessOperation::Read)),
        None => Ok(None),
    }
}

fn prepare_access(
    account: &Account,
    action: &CloudflareAccessArg,
    creating: bool,
    store: &impl AccountCredentialStore,
) -> Result<AccessPlan, AppError> {
    let id = account.id.as_ref();
    let changing = !matches!(action, CloudflareAccessArg::Keep {});
    let replacement = if changing {
        planned_access(account, action, None)?
    } else {
        None
    };
    let (previous, inaccessible) = if creating {
        (Some(AccessSnapshot::Missing), false)
    } else {
        snapshot_access(store, id, changing)?
    };
    let next = if changing {
        replacement
    } else {
        planned_access(account, action, configured_access(previous.as_ref())?)?
    };
    Ok(AccessPlan {
        previous,
        next,
        inaccessible,
        changing,
    })
}

fn prepare_password<'a>(
    account: &Account,
    password: Option<&'a str>,
    creating: bool,
    store: &impl AccountCredentialStore,
) -> Result<PasswordPlan<'a>, AppError> {
    let value = password
        .filter(|value| !value.is_empty())
        .filter(|_| account.kind == ProviderKind::FreshRss);
    if value.is_none() || creating {
        return Ok(PasswordPlan {
            value,
            previous: None,
        });
    }
    let id = account.id.as_ref();
    match store.password(id) {
        Ok(previous) => Ok(PasswordPlan { value, previous }),
        Err(error) if is_unreadable(&error) => {
            store.delete_password(id)?;
            Ok(PasswordPlan {
                value,
                previous: None,
            })
        }
        Err(error) => Err(error),
    }
}

fn write_planned_access(
    store: &impl AccountCredentialStore,
    id: &str,
    access: &mut AccessPlan,
    state: &mut WriteState,
) -> Result<(), AppError> {
    if access.inaccessible {
        let removed = store
            .remove(id)
            .map_err(|error| store_error(error, AccessOperation::Write));
        state.access_written = matches!(&removed, Err(error) if is_unverified(error));
        removed?;
        access.previous = Some(AccessSnapshot::Missing);
    }
    let written = write_access(store, id, access.next.as_ref());
    state.access_written = match &written {
        Ok(()) => true,
        Err(error) => is_unverified(error),
    };
    written
}

fn apply_credential_writes<T>(
    store: &impl AccountCredentialStore,
    id: &str,
    password: Option<&str>,
    access: &mut AccessPlan,
    state: &mut WriteState,
    persist_account: impl FnOnce() -> Result<T, AppError>,
) -> Result<T, AppError> {
    if let Some(password) = password {
        state.password_attempted = true;
        store.set_password(id, password)?;
    }
    if access.changing {
        state.access_attempted = true;
        write_planned_access(store, id, access, state)?;
    }
    persist_account()
}

fn restore_password(
    store: &impl AccountCredentialStore,
    id: &str,
    previous: &str,
) -> Result<(), AppError> {
    store.set_password(id, previous)?;
    if store.password(id)?.as_deref() == Some(previous) {
        Ok(())
    } else {
        Err(AppError::from(DomainError::Keychain(
            "Password rollback could not be verified.".into(),
        )))
    }
}

fn clear_password(store: &impl AccountCredentialStore, id: &str) -> Result<(), AppError> {
    store.delete_password(id)?;
    if store.password(id)?.is_none() {
        Ok(())
    } else {
        Err(AppError::from(DomainError::Keychain(
            "Password cleanup could not be verified.".into(),
        )))
    }
}

fn rollback_password(
    store: &impl AccountCredentialStore,
    id: &str,
    previous: Option<&str>,
) -> bool {
    match previous {
        Some(previous) => restore_password(store, id, previous).is_err(),
        None => clear_password(store, id).is_err(),
    }
}

fn rollback_access(
    store: &impl AccountCredentialStore,
    id: &str,
    access: &AccessPlan,
    written: bool,
) -> bool {
    match &access.previous {
        Some(snapshot) => restore_access(store, id, snapshot).is_err(),
        None => written,
    }
}

fn rollback_credentials(
    store: &impl AccountCredentialStore,
    id: &str,
    access: &AccessPlan,
    state: &WriteState,
    password_previous: Option<&str>,
    error: AppError,
) -> AppError {
    let access_failed =
        state.access_attempted && rollback_access(store, id, access, state.access_written);
    let password_failed =
        state.password_attempted && rollback_password(store, id, password_previous);
    rollback_error(
        error,
        password_failed,
        access.changing.then_some(access_failed),
    )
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
    let mut access = prepare_access(account, action, creating, store)?;
    let password = prepare_password(account, password, creating, store)?;
    let mut state = WriteState::default();
    match apply_credential_writes(
        store,
        id,
        password.value,
        &mut access,
        &mut state,
        persist_account,
    ) {
        Ok(value) => {
            #[cfg(any(target_os = "macos", test))]
            keyring_store::session_cache::grant_saved(
                account,
                password.value,
                prior_lease,
                access.next,
            );
            Ok(value)
        }
        Err(error) => Err(rollback_credentials(
            store,
            id,
            &access,
            &state,
            password.previous.as_deref(),
            error,
        )),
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
