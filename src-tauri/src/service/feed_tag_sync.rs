use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use super::app_error::{lock_db, AppError, AppErrorKind};
use crate::domain::error::DomainError;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::daily;
use crate::infra::feed_tag_sync_files::{publish_outbox, restore_missing, scan, FolderIssue};

static IO: Mutex<()> = Mutex::new(());

pub(crate) fn failed() -> AppError {
    AppError::UserVisible {
        message: "Subscription tag sync failed".into(),
    }
}

#[derive(Serialize)]
pub struct Status {
    configured: bool,
    enabled: bool,
    changes: Vec<daily::PausedChange>,
    report: daily::Report,
}

#[derive(Serialize, Default)]
pub struct Outcome {
    account_id: String,
    failed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<FolderIssue>,
    rejected: usize,
    changed: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Setting {
    Choose,
    ChangeFolder,
    Disconnect,
    Pause,
    Resume {
        reviewed: Vec<String>,
        selected: Vec<String>,
    },
    Merge {
        first: String,
        second: String,
        name: String,
    },
}

pub(crate) fn status(db: &Mutex<DbManager>, account: &str) -> Result<Status, AppError> {
    let guard = lock_db(db)?;
    let conn = guard.reader();
    let channel = daily::channel(conn, account)?;
    let configured = channel.is_some();
    let enabled = channel.is_some_and(|ch| ch.folder.is_some());
    Ok(Status {
        configured,
        enabled,
        changes: if configured && !enabled {
            daily::paused_changes(conn, account)?
        } else {
            Vec::new()
        },
        report: if enabled {
            daily::inspect(conn, account)?
        } else {
            daily::Report::default()
        },
    })
}

fn folder_error(issue: FolderIssue) -> AppError {
    AppError::UserVisibleWithKind {
        message: "Could not transfer subscription tag sync history".into(),
        kind: match issue {
            FolderIssue::Limit => AppErrorKind::FeedTagSyncLimit,
            FolderIssue::DownloadPending => AppErrorKind::FeedTagSyncDownloadPending,
            FolderIssue::UnsupportedFolder => AppErrorKind::FeedTagSyncUnsupportedFolder,
            FolderIssue::Unavailable => AppErrorKind::FeedTagSyncFolderUnavailable,
        },
    }
}

fn carry_unseen_files(
    db: &Mutex<DbManager>,
    account: &str,
    destination: &str,
) -> Result<(), AppError> {
    let channel = {
        let guard = lock_db(db)?;
        let channel = daily::channel(guard.reader(), account)?.ok_or_else(failed)?;
        channel.check(guard.reader())?;
        channel
    };
    let Some(source) = channel.folder.as_deref() else {
        return Ok(());
    };
    let source_path = Path::new(source);
    if source == destination
        || !source_path
            .try_exists()
            .map_err(|_| folder_error(FolderIssue::Unavailable))?
    {
        return Ok(());
    }
    let mut scanned = scan(source_path, &channel.group).map_err(folder_error)?;
    let pending = {
        let guard = lock_db(db)?;
        let delta = daily::compare_folder(
            guard.reader(),
            &channel,
            std::mem::take(&mut scanned.received),
        )?;
        if scanned.has_unrecoverable_history(&delta.missing) {
            return Err(AppError::UserVisibleWithKind {
                message: "Some sync history could not be recovered from the original folder".into(),
                kind: AppErrorKind::FeedTagSyncIncompleteHistory,
            });
        }
        delta.incoming
    };
    if !pending.is_empty() {
        publish_outbox(Path::new(destination), &channel.group, &pending).map_err(folder_error)?;
    }
    Ok(())
}

pub(crate) fn configure(
    db: &Mutex<DbManager>,
    account: &str,
    setting: Setting,
    path: Option<String>,
) -> Result<(), AppError> {
    let _io = IO.lock().map_err(|_| failed())?;
    if matches!(setting, Setting::ChangeFolder) {
        carry_unseen_files(db, account, path.as_deref().ok_or_else(failed)?)?;
    }
    let guard = lock_db(db)?;
    let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
        .map_err(DomainError::from)?;
    match setting {
        Setting::Choose => daily::join(&tx, account, path.as_deref().ok_or_else(failed)?)?,
        Setting::ChangeFolder => {
            daily::change_folder(&tx, account, path.as_deref().ok_or_else(failed)?)?
        }
        Setting::Disconnect => daily::disconnect(&tx, account)?,
        Setting::Pause => daily::pause(&tx, account)?,
        Setting::Resume { reviewed, selected } => {
            daily::resume(&tx, account, &reviewed, &selected)?
        }
        Setting::Merge {
            first,
            second,
            name,
        } => {
            daily::confirm_merge(&tx, account, first, second, name)?;
        }
    }
    tx.commit().map_err(DomainError::from)?;
    Ok(())
}

impl From<AppError> for FolderIssue {
    fn from(_: AppError) -> Self {
        Self::Unavailable
    }
}

fn run_one(db: &Mutex<DbManager>, account: &str, outcome: &mut Outcome) -> Result<(), FolderIssue> {
    let original = {
        let guard = lock_db(db)?;
        let ch = daily::channel(guard.reader(), account)?.ok_or_else(failed)?;
        ch.check(guard.reader())?;
        ch
    };
    let root = Path::new(original.folder.as_ref().ok_or_else(failed)?);
    let (received, issue) = match scan(root, &original.group) {
        Ok(scan) => {
            outcome.rejected = scan.rejected;
            (scan.received, None)
        }
        Err(issue) => (Vec::new(), Some(issue)),
    };
    let (ch, missing, pending) = {
        let guard = lock_db(db)?;
        let delta = if issue.is_none() {
            daily::compare_folder(guard.reader(), &original, received)?
        } else {
            Default::default()
        };
        let ch = if !delta.incoming.is_empty() || daily::needs_apply(guard.reader(), account)? {
            let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
                .map_err(DomainError::from)?;
            let (ch, changed) = daily::receive_batch(&tx, &original, &delta.incoming)?;
            tx.commit().map_err(DomainError::from)?;
            outcome.changed = changed;
            ch
        } else {
            original.clone()
        };
        if let Some(issue) = issue {
            return Err(issue);
        }
        let pending = daily::outbox(guard.reader(), &ch)?;
        (ch, delta.missing, pending)
    };
    if !pending.is_empty() {
        publish_outbox(root, &ch.group, &pending)?;
        let guard = lock_db(db)?;
        let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
            .map_err(DomainError::from)?;
        daily::acknowledge(&tx, &ch, &pending)?;
        tx.commit().map_err(DomainError::from)?;
    }
    if !missing.is_empty() {
        restore_missing(root, &ch.group, &missing)?;
    }
    Ok(())
}

pub(crate) fn run(db: &Mutex<DbManager>) -> Result<Vec<Outcome>, AppError> {
    let _io = IO.lock().map_err(|_| failed())?;
    let accounts = {
        let guard = lock_db(db)?;
        daily::active_accounts(guard.reader())?
    };
    Ok(accounts
        .into_iter()
        .map(|account_id| {
            let mut outcome = Outcome::default();
            outcome.reason = run_one(db, &account_id, &mut outcome).err();
            outcome.failed = outcome.reason.is_some();
            outcome.account_id = account_id;
            outcome
        })
        .collect())
}

#[cfg(test)]
mod tests;
