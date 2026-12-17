use tauri::{AppHandle, State};

use crate::commands::dto::{AccountDto, AppError};
use crate::commands::sync_providers::{GReaderSession, SessionError};
use crate::commands::AppState;
use crate::domain::account::{Account, ConnectionVerificationStatus};
use crate::domain::provider::ProviderKind;
use crate::domain::types::AccountId;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::repository::account::{AccountRepository, AccountSyncSettingsUpdate};
use crate::service::sync::account_settings::update_sync_settings;
#[cfg(test)]
pub(crate) use crate::service::sync::account_settings::validate_account_sync_settings;

mod access_credentials;
mod credentials;
use access_credentials::{
    persist_account_credentials, settings_access_metadata, OsAccountCredentialStore,
};
pub use access_credentials::{CloudflareAccessArg, CloudflareAccessMetadata};
mod validation;

pub(crate) use credentials::delete_account_with_sync_boundary;
#[cfg(test)]
pub(crate) use credentials::{
    delete_account_then_password, delete_account_with_sync_boundary_with_keyring,
    save_account_after_optional_password_with_keyring,
    update_account_credentials_after_optional_password_with_keyring,
};
pub(crate) use validation::{
    normalize_new_freshrss_server_url, normalize_updated_account_server_url, validate_account_name,
    validate_account_name_with_excluded_id, validate_add_account_args,
};

#[cfg(test)]
mod connection_probe_tests;
#[cfg(test)]
mod tests;

fn account_dto_from_repo(
    repo: &impl AccountRepository,
    account: Account,
) -> Result<AccountDto, AppError> {
    let folder_order_mode = repo.get_folder_order_mode(&account.id)?;
    Ok(AccountDto::from_account(account, folder_order_mode))
}

#[tauri::command]
pub fn list_accounts(state: State<'_, AppState>) -> Result<Vec<AccountDto>, AppError> {
    let db = crate::commands::lock_db(&state.db)?;
    let repo = SqliteAccountRepository::new(db.reader());
    let accounts = repo.find_all()?;
    let mut account_dtos = Vec::with_capacity(accounts.len());
    for account in accounts {
        let folder_order_mode = repo.get_folder_order_mode(&account.id)?;
        account_dtos.push(AccountDto::from_account(account, folder_order_mode));
    }
    Ok(account_dtos)
}

#[tauri::command]
pub async fn add_account(
    state: State<'_, AppState>,
    kind: String,
    name: String,
    server_url: Option<String>,
    username: Option<String>,
    password: Option<String>,
    cloudflare_access: Option<CloudflareAccessArg>,
) -> Result<AccountDto, AppError> {
    let provider_kind = validate_add_account_args(
        &kind,
        server_url.as_deref(),
        username.as_deref(),
        password.as_deref(),
    )?;

    let name = {
        let db = crate::commands::lock_db(&state.db)?;
        let repo = SqliteAccountRepository::new(db.reader());
        let accounts = repo.find_all()?;
        validate_account_name(&name, &accounts)?
    };

    let normalized_server_url = match provider_kind {
        ProviderKind::FreshRss => Some(normalize_new_freshrss_server_url(
            server_url.as_deref().unwrap_or_default(),
        )?),
        ProviderKind::Local => server_url,
        ProviderKind::Quarantined => None,
    };

    let account = Account {
        id: AccountId::new(),
        kind: provider_kind,
        name,
        server_url: normalized_server_url,
        username,
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    };

    let db = crate::commands::lock_db(&state.db)?;
    let repo = SqliteAccountRepository::new(db.writer());
    persist_account_credentials(
        &account,
        password.as_deref(),
        &cloudflare_access.unwrap_or_default(),
        true,
        &OsAccountCredentialStore,
        || repo.save(&account).map_err(AppError::from),
    )?;

    account_dto_from_repo(&repo, account)
}

#[tauri::command]
pub fn get_account_cloudflare_access(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<CloudflareAccessMetadata, AppError> {
    let account = {
        let db = crate::commands::lock_db(&state.db)?;
        let repo = SqliteAccountRepository::new(db.reader());
        repo.find_by_id(&AccountId(account_id))?
            .ok_or_else(|| AppError::UserVisible {
                message: "Account not found".into(),
            })?
    };
    settings_access_metadata(&account, &OsAccountCredentialStore)
}

#[tauri::command]
pub fn update_account_sync(
    state: State<'_, AppState>,
    account_id: String,
    sync_interval_secs: i64,
    sync_on_startup: bool,
    sync_on_wake: bool,
    keep_read_items_days: i64,
    sync_enabled: bool,
) -> Result<AccountDto, AppError> {
    let (account, folder_order_mode) = update_sync_settings(
        &state.db,
        &state.scheduler,
        &AccountId(account_id),
        AccountSyncSettingsUpdate {
            sync_enabled,
            sync_interval_secs,
            sync_on_startup,
            sync_on_wake,
            keep_read_items_days,
        },
    )?;
    Ok(AccountDto::from_account(account, folder_order_mode))
}

#[tauri::command]
pub async fn update_account_credentials(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
    server_url: Option<String>,
    username: Option<String>,
    password: Option<String>,
    cloudflare_access: Option<CloudflareAccessArg>,
) -> Result<AccountDto, AppError> {
    let db = state.db.clone();
    let syncing = state.syncing.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let id = AccountId(account_id);
        let _guard = crate::commands::start_database_maintenance(syncing.as_ref())?;

        let db = crate::commands::lock_db(&db)?;
        let repo = SqliteAccountRepository::new(db.writer());
        let current_account = repo.find_by_id(&id)?.ok_or_else(|| AppError::UserVisible {
            message: "Account not found".into(),
        })?;
        let server_url =
            normalize_updated_account_server_url(&current_account, server_url.as_deref())?;
        #[cfg(any(
            all(debug_assertions, feature = "local-mcp-preview"),
            feature = "local-mcp-direct"
        ))]
        let scope_changed =
            current_account.server_url != server_url || current_account.username != username;
        let mut planned_account = current_account;
        planned_account.server_url = server_url.clone();
        planned_account.username = username.clone();
        let account = persist_account_credentials(
            &planned_account,
            password.as_deref(),
            &cloudflare_access.unwrap_or_default(),
            false,
            &OsAccountCredentialStore,
            || {
                let transaction = db
                    .writer()
                    .unchecked_transaction()
                    .map_err(crate::domain::error::DomainError::from)?;
                let repo = SqliteAccountRepository::new(&transaction);
                repo.update_credentials(&id, server_url.as_deref(), username.as_deref())?;
                let account = repo.find_by_id(&id)?.ok_or_else(|| AppError::UserVisible {
                    message: "Account not found".into(),
                })?;
                transaction
                    .commit()
                    .map_err(crate::domain::error::DomainError::from)?;
                Ok(account)
            },
        )?;
        let response = account_dto_from_repo(&repo, account);
        drop(db);
        #[cfg(any(
            all(debug_assertions, feature = "local-mcp-preview"),
            feature = "local-mcp-direct"
        ))]
        if scope_changed {
            super::local_mcp::revoke_account(&app, id.as_ref());
        }
        #[cfg(not(any(
            all(debug_assertions, feature = "local-mcp-preview"),
            feature = "local-mcp-direct"
        )))]
        let _ = app;
        response
    })
    .await
    .map_err(|_| account_task_failed())?
}

#[tauri::command]
pub fn rename_account(
    state: State<'_, AppState>,
    account_id: String,
    name: String,
) -> Result<AccountDto, AppError> {
    let db = crate::commands::lock_db(&state.db)?;
    let repo = SqliteAccountRepository::new(db.writer());
    let id = AccountId(account_id);
    let all_accounts = repo.find_all()?;
    let name = validate_account_name_with_excluded_id(&name, &all_accounts, Some(&id))?;
    repo.rename(&id, &name)?;
    let account = repo.find_by_id(&id)?.ok_or_else(|| AppError::UserVisible {
        message: "Account not found".into(),
    })?;
    account_dto_from_repo(&repo, account)
}

#[tauri::command]
pub async fn test_account_connection(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountDto, AppError> {
    let id = AccountId(account_id);

    let (account, folder_order_mode) = {
        let db = crate::commands::lock_db(&state.db)?;
        let repo = SqliteAccountRepository::new(db.reader());
        let account = repo.find_by_id(&id)?.ok_or_else(|| AppError::UserVisible {
            message: "Account not found".into(),
        })?;
        let folder_order_mode = repo.get_folder_order_mode(&account.id)?;
        Ok::<_, AppError>((account, folder_order_mode))
    }?; // DB lock dropped

    if !matches!(account.kind, ProviderKind::FreshRss) {
        return Ok(AccountDto::from_account(account, folder_order_mode));
    }

    let session = GReaderSession::establish_interactive(&account).await;
    #[cfg(target_os = "macos")]
    let lease_generation = session
        .as_ref()
        .ok()
        .and_then(GReaderSession::lease_generation);
    let verification = verify_authenticated_freshrss_session(session).await;
    let verification = match verification {
        Err(error @ (SessionError::MissingUsername | SessionError::MissingServerUrl)) => {
            return Err(error.into_user_visible());
        }
        result => result,
    };
    #[cfg(target_os = "macos")]
    if verification.is_ok() {
        crate::commands::sync_commands::clear_scheduler_backoff(&state.db, &id)?;
    }
    let db = crate::commands::lock_db(&state.db)?;
    let repo = SqliteAccountRepository::new(db.writer());
    #[cfg(target_os = "macos")]
    release_lease_after_connection_test(&id, verification.is_err(), lease_generation);
    persist_connection_verification_result(&repo, &id, verification)?;
    let updated = repo.find_by_id(&id)?.ok_or_else(|| AppError::UserVisible {
        message: "Account not found".into(),
    })?;

    account_dto_from_repo(&repo, updated)
}

#[cfg(any(target_os = "macos", test))]
pub(crate) use crate::service::sync::freshrss::release_lease_after_connection_test;

async fn verify_authenticated_freshrss_session(
    session: Result<GReaderSession, SessionError>,
) -> Result<(), SessionError> {
    let session = session?;
    session
        .provider()
        .verify_api_access()
        .await
        .map_err(SessionError::Auth)
}

fn persist_connection_verification_result(
    repo: &impl AccountRepository,
    id: &AccountId,
    result: Result<(), SessionError>,
) -> Result<(), AppError> {
    match result {
        Ok(()) => {
            let verified_at = chrono::Utc::now().to_rfc3339();
            repo.update_connection_verification(
                id,
                ConnectionVerificationStatus::Verified,
                Some(&verified_at),
                None,
            )?;
            Ok(())
        }
        Err(error @ (SessionError::Auth(_) | SessionError::CredentialsRejected(_))) => {
            let error = error.into_user_visible();
            let error_message = error.to_string();
            repo.update_connection_verification(
                id,
                ConnectionVerificationStatus::Error,
                None,
                Some(&error_message),
            )?;
            Err(error)
        }
        Err(
            error @ (SessionError::MissingUsername
            | SessionError::MissingServerUrl
            | SessionError::Credential(_)),
        ) => Err(error.into_user_visible()),
    }
}

#[tauri::command]
pub async fn delete_account(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<(), AppError> {
    let db = state.db.clone();
    let syncing = state.syncing.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let id = AccountId(account_id);
        delete_account_with_sync_boundary(&db, syncing.as_ref(), id.clone())?;
        #[cfg(any(
            all(debug_assertions, feature = "local-mcp-preview"),
            feature = "local-mcp-direct"
        ))]
        super::local_mcp::revoke_account(&app, id.as_ref());
        #[cfg(not(any(
            all(debug_assertions, feature = "local-mcp-preview"),
            feature = "local-mcp-direct"
        )))]
        let _ = app;
        Ok(())
    })
    .await
    .map_err(|_| account_task_failed())?
}

fn account_task_failed() -> AppError {
    AppError::Retryable {
        message: "Could not finish updating account settings".to_string(),
    }
}
