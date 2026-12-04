use std::sync::{atomic::AtomicBool, Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use tauri::State;

use crate::commands::dto::AppError;
use crate::commands::sync_providers::{GReaderSession, SessionError};
use crate::commands::AppState;
use crate::domain::account::Account;
use crate::domain::error::DomainError;
use crate::domain::feed::Feed;
use crate::domain::provider::ProviderKind;
use crate::domain::types::{FeedId, FolderId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::keyring_store::CredentialLookupMode;
use crate::infra::provider::traits::FeedProvider;
use crate::repository::feed::FeedRepository;

use super::super::{
    load_delete_feed_account, load_feed_for_delete, lock_db,
    UPDATE_FEED_FOLDER_TARGET_VALIDATION_MESSAGE,
};

#[tauri::command]
pub async fn update_feed_folder(
    state: State<'_, AppState>,
    feed_id: String,
    folder_id: Option<String>,
) -> Result<(), AppError> {
    update_feed_folder_with_remote_sync_boundary(
        &state.db,
        state.syncing.as_ref(),
        feed_id,
        folder_id,
    )
    .await
}

pub(crate) async fn update_feed_folder_with_remote_sync_boundary(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    feed_id: String,
    folder_id: Option<String>,
) -> Result<(), AppError> {
    update_feed_folder_with_session(
        db,
        syncing,
        feed_id,
        folder_id,
        |account, mode| async move { GReaderSession::establish_with_mode(&account, mode).await },
    )
    .await
}

pub(in crate::commands::feed_commands) async fn update_feed_folder_with_session<F, Fut>(
    db: &Mutex<DbManager>,
    syncing: &AtomicBool,
    feed_id: String,
    folder_id: Option<String>,
    establish_session: F,
) -> Result<(), AppError>
where
    F: FnOnce(Account, CredentialLookupMode) -> Fut,
    Fut: std::future::Future<Output = Result<GReaderSession, SessionError>>,
{
    let _guard = crate::commands::start_database_maintenance(syncing)?;
    let feed_id_typed = FeedId(feed_id.clone());
    let feed = {
        let db = lock_db(db)?;
        load_feed_for_delete(&db, &feed_id_typed)?
    };
    let account = {
        let db = lock_db(db)?;
        load_delete_feed_account(&db, &feed.account_id)?
    };

    if matches!(account.kind, ProviderKind::FreshRss) {
        if let Some(remote_id) = feed.remote_id.clone() {
            let (add_label, remove_label) = {
                let db = lock_db(db)?;
                resolve_folder_edit_labels(&db, &feed, folder_id.as_deref())?
            };
            if add_label.is_some() || remove_label.is_some() {
                let session = establish_session(account, CredentialLookupMode::Interactive)
                    .await
                    .map_err(SessionError::into_user_visible)?;
                session
                    .provider()
                    .edit_subscription(
                        &remote_id,
                        None,
                        add_label.as_deref(),
                        remove_label.as_deref(),
                    )
                    .await?;
            }
        }
    }

    let db = lock_db(db)?;
    update_feed_folder_in_db(&db, feed_id, folder_id)
}

fn lookup_folder_name(db: &DbManager, folder_id: &str) -> Result<String, AppError> {
    db.reader()
        .query_row(
            "SELECT name FROM folders WHERE id = ?1",
            params![folder_id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| AppError::UserVisible {
            message: format!("Failed to resolve folder name: {error}"),
        })?
        .ok_or_else(|| AppError::UserVisible {
            message: "Folder not found".to_string(),
        })
}

fn resolve_folder_edit_labels(
    db: &DbManager,
    feed: &Feed,
    new_folder_id: Option<&str>,
) -> Result<(Option<String>, Option<String>), AppError> {
    validate_update_feed_folder_target(db.reader(), &feed.id.0, new_folder_id)?;

    let add_label = match new_folder_id {
        Some(folder_id) => Some(lookup_folder_name(db, folder_id)?),
        None => None,
    };
    let remove_label = match feed.folder_id.as_ref() {
        Some(old_folder_id) if Some(old_folder_id.0.as_str()) != new_folder_id => {
            Some(lookup_folder_name(db, &old_folder_id.0)?)
        }
        _ => None,
    };
    Ok((add_label, remove_label))
}

pub(crate) fn update_feed_folder_in_db(
    db: &DbManager,
    feed_id: String,
    folder_id: Option<String>,
) -> Result<(), AppError> {
    let tx = db
        .writer()
        .unchecked_transaction()
        .map_err(DomainError::from)?;
    validate_update_feed_folder_target(&tx, &feed_id, folder_id.as_deref())?;
    let repo = SqliteFeedRepository::new(&tx);
    let fid = folder_id.as_ref().map(|id| FolderId(id.clone()));
    if let Err(error) = repo.update_folder(&FeedId(feed_id.clone()), fid.as_ref()) {
        return Err(classify_update_feed_folder_error(
            &tx,
            &feed_id,
            folder_id.as_deref(),
            error,
        ));
    }
    tx.commit().map_err(DomainError::from)?;
    Ok(())
}

pub(crate) fn classify_update_feed_folder_error(
    conn: &Connection,
    feed_id: &str,
    folder_id: Option<&str>,
    error: DomainError,
) -> AppError {
    let is_target_validation_error = matches!(
        &error,
        DomainError::Validation(message)
            if message == UPDATE_FEED_FOLDER_TARGET_VALIDATION_MESSAGE
    );
    if !is_target_validation_error {
        return error.into();
    }

    match validate_update_feed_folder_target(conn, feed_id, folder_id) {
        Ok(()) => error.into(),
        Err(classified_error) => classified_error,
    }
}

fn validate_update_feed_folder_target(
    conn: &Connection,
    feed_id: &str,
    folder_id: Option<&str>,
) -> Result<(), AppError> {
    let feed_repo = SqliteFeedRepository::new(conn);
    let feed = feed_repo
        .find_by_id(&FeedId(feed_id.to_string()))?
        .ok_or_else(|| AppError::UserVisible {
            message: "Feed not found".to_string(),
        })?;

    let Some(folder_id) = folder_id else {
        return Ok(());
    };

    let folder_account_id = conn
        .query_row(
            "SELECT account_id FROM folders WHERE id = ?1",
            params![folder_id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| AppError::UserVisible {
            message: format!("Failed to validate target folder: {error}"),
        })?;

    match folder_account_id {
        None => Err(AppError::UserVisible {
            message: "Folder not found".to_string(),
        }),
        Some(folder_account_id) if folder_account_id != feed.account_id.0 => {
            Err(AppError::UserVisible {
                message: "Folder belongs to another account".to_string(),
            })
        }
        Some(_) => Ok(()),
    }
}
