use std::sync::Mutex;
#[cfg(not(target_os = "macos"))]
use std::time::Duration;
use std::time::Instant;

use tracing::{info, warn};

use crate::domain::account::{Account, ConnectionVerificationStatus};
#[cfg(not(target_os = "macos"))]
use crate::domain::error::DomainError;
use crate::domain::error::DomainResult;
use crate::domain::feed::Feed;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::keyring_store::{self, CredentialLookupMode};
use crate::repository::account::AccountRepository;
use crate::service::app_error::{lock_db, AppError};

use super::account_failure::SyncFailure;
use super::failure_log::redacted_feed_host_class;
use super::provider_outcome::{ProviderSyncOutcome, ProviderSyncWarning};

mod account;
mod session;
mod state;
mod subscriptions;
mod unread;

#[cfg(test)]
pub(crate) mod test_fixtures;

use account::pending_remote_ids_by_axis;
#[cfg(test)]
pub(crate) use account::{
    apply_remote_state_with_protection, deleted_greader_folders_warning,
    dropped_pending_mutation_warning, pending_mutation_retry_warning,
    save_greader_folders_snapshot, sync_greader_account_entries,
    sync_greader_account_entries_with_max_pages, sync_greader_feed_entries,
    sync_greader_feed_entries_with_max_pages,
};
pub(crate) use account::{repair_greader_remote_state, sync_greader_account, sync_greader_feed};
#[cfg(any(target_os = "macos", test))]
pub(crate) use session::release_lease_after_connection_test;
pub(crate) use session::{GReaderSession, SessionError};

#[cfg(test)]
pub(crate) use state::{
    cursor_from_state, feed_scope_key, should_pull_remote_state, sync_state_timestamp_usec,
    update_latest_timestamp_usec,
};
#[cfg(test)]
pub(crate) use subscriptions::{
    delete_missing_greader_folders, delete_missing_greader_subscriptions,
    is_provider_managed_greader_feed,
    pending_mutation_ids_targeting_provider_managed_greader_feeds,
    resolve_greader_folder_sort_order, resolve_greader_subscription_folder_id,
    save_greader_subscriptions,
};
#[cfg(test)]
pub(crate) use unread::reconcile_greader_unread_counts;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LeaseOnFailure {
    Release,
    Keep,
}

pub(crate) async fn sync_freshrss_account(
    db: &Mutex<DbManager>,
    account: &Account,
    mode: CredentialLookupMode,
    lease_on_failure: LeaseOnFailure,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    let auth_started_at = Instant::now();
    let session_result = GReaderSession::establish_with_mode(account, mode).await;
    sync_freshrss_account_with_session_result(
        db,
        account,
        mode,
        lease_on_failure,
        auth_started_at,
        session_result,
    )
    .await
}

pub(crate) async fn sync_freshrss_account_with_session_result(
    db: &Mutex<DbManager>,
    account: &Account,
    mode: CredentialLookupMode,
    lease_on_failure: LeaseOnFailure,
    auth_started_at: Instant,
    session_result: Result<GReaderSession, SessionError>,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    let session = match session_result {
        Ok(session) => session,
        Err(error @ SessionError::MissingUsername) => {
            error.log_skip(account);
            return Ok(ProviderSyncOutcome::default());
        }
        Err(error) => return Err(error.into()),
    };
    info!(
        account_id = %account.id.as_ref(),
        phase = "auth",
        elapsed_ms = auth_started_at.elapsed().as_millis() as u64,
        "FreshRSS sync phase completed"
    );
    let outcome = sync_greader_account_and_confirm_connection(db, account, &session).await;
    #[cfg(target_os = "macos")]
    release_lease_after_failed_interactive_sync(
        mode,
        lease_on_failure,
        account,
        &session,
        &outcome,
    );
    #[cfg(not(target_os = "macos"))]
    let _ = (mode, lease_on_failure);
    outcome.map_err(SyncFailure::from)
}

pub(crate) async fn sync_greader_account_and_confirm_connection(
    db: &Mutex<DbManager>,
    account: &Account,
    session: &GReaderSession,
) -> Result<ProviderSyncOutcome, AppError> {
    let outcome = sync_greader_account(db, account, session).await;
    if outcome.is_ok() {
        confirm_connection_verified(db, account);
    }
    outcome
}

/// Sync success proves the credentials work; failure proves nothing.
fn confirm_connection_verified(db: &Mutex<DbManager>, account: &Account) {
    if account.connection_verification_status == ConnectionVerificationStatus::Verified {
        return;
    }
    let verified_at = chrono::Utc::now().to_rfc3339();
    let persisted = lock_db(db).and_then(|db_guard| {
        SqliteAccountRepository::new(db_guard.writer())
            .update_connection_verification(
                &account.id,
                ConnectionVerificationStatus::Verified,
                Some(&verified_at),
                None,
            )
            .map_err(AppError::from)
    });
    if let Err(error) = persisted {
        warn!(
            account_id = %account.id.as_ref(),
            "Failed to record verified connection after sync: {error}"
        );
    }
}

/// An explicit setup sync that fails must not leave behind the lease it granted, matching a failed connection test.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn release_lease_after_failed_interactive_sync<T>(
    mode: CredentialLookupMode,
    lease_on_failure: LeaseOnFailure,
    account: &Account,
    session: &GReaderSession,
    outcome: &Result<T, AppError>,
) {
    release_lease_after_connection_test(
        &account.id,
        mode == CredentialLookupMode::Interactive
            && lease_on_failure == LeaseOnFailure::Release
            && outcome.is_err(),
        session.lease_generation(),
    );
}

pub(crate) async fn sync_freshrss_feed(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &Feed,
    mode: CredentialLookupMode,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    let session_result = GReaderSession::establish_with_mode(account, mode).await;
    sync_feed_with_session_result(db, account, feed, session_result).await
}

pub(crate) async fn sync_feed_with_session_result(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &Feed,
    session_result: Result<GReaderSession, SessionError>,
) -> Result<ProviderSyncOutcome, SyncFailure> {
    let session = match session_result {
        Ok(session) => session,
        Err(error @ SessionError::MissingUsername) => {
            error.log_skip_with_context(account, "single-feed sync");
            return Ok(ProviderSyncOutcome::default());
        }
        Err(error) => return Err(error.into()),
    };
    Ok(sync_greader_feed(db, account, feed, &session).await?)
}

async fn get_greader_password(account: &Account) -> Result<String, AppError> {
    get_greader_password_with_reader(
        account.id.as_ref(),
        CredentialLookupMode::Background,
        |account_id| keyring_store::get_password_for_sync(&account_id),
    )
    .await
}

async fn get_greader_password_interactive(account: &Account) -> Result<String, AppError> {
    get_greader_password_with_reader(
        account.id.as_ref(),
        CredentialLookupMode::Interactive,
        |account_id| {
            keyring_store::get_password_for_sync_with_mode(
                &account_id,
                CredentialLookupMode::Interactive,
            )
        },
    )
    .await
}

pub(crate) async fn get_greader_password_with_reader<F>(
    account_id: &str,
    mode: CredentialLookupMode,
    read_password: F,
) -> Result<String, AppError>
where
    F: FnOnce(String) -> DomainResult<String> + Send + 'static,
{
    let account_id = account_id.to_string();
    #[cfg(target_os = "macos")]
    {
        keyring_store::read_for_sync(
            keyring_store::CredentialKind::FreshRssPassword,
            mode,
            move || read_password(account_id),
        )
        .await
        .map_err(AppError::from)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = mode;
        get_greader_password_with_timeout(account_id, Duration::from_secs(10), read_password).await
    }
}

#[cfg(not(target_os = "macos"))]
pub(crate) async fn get_greader_password_with_timeout<F>(
    account_id: String,
    timeout: Duration,
    read_password: F,
) -> Result<String, AppError>
where
    F: FnOnce(String) -> DomainResult<String> + Send + 'static,
{
    // Native calls retain their legacy caller cutoff; it does not cancel blocking work.
    tokio::time::timeout(timeout, tokio::task::spawn_blocking(move || read_password(account_id)))
        .await
        .map_err(|_| AppError::from(DomainError::Keychain(
            "Timed out reading password from the OS credential store. Unlock it or re-enter the account password, then try again.".into(),
        )))?
        .map_err(|error| AppError::from(DomainError::Keychain(format!(
            "Failed to read password from the OS credential store: {error}"
        ))))?
        .map_err(AppError::from)
}
