mod inbox;

use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use super::app_error::{lock_db, AppError, AppErrorKind};
use super::sync_folder::{other_group_history_only, sync_folder_display_name};
use crate::domain::error::DomainError;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::daily;
use crate::infra::db::sqlite_feed_tag::inbox as inbox_db;
use crate::infra::feed_tag_inbox_files::relative_directory;
use crate::infra::feed_tag_sync_files::{
    publish_outbox, restore_missing, scan, validate_writable_folder, FolderIssue,
};

static IO: Mutex<()> = Mutex::new(());

pub(crate) fn failed() -> AppError {
    AppError::UserVisible {
        message: "Subscription tag sync failed".into(),
    }
}

#[derive(Serialize)]
pub struct Status {
    configured: bool,
    reconnect_required: bool,
    enabled: bool,
    changes: Vec<daily::PausedChange>,
    sync_folder_name: Option<String>,
    last_sync_at: Option<String>,
    outbox_count: usize,
    inbox_folder: Option<String>,
    inbox_held: bool,
    other_group_history_only: bool,
    report: daily::Report,
}

#[derive(Serialize, Default)]
pub struct Outcome {
    account_id: String,
    failed: bool,
    inbox_failed: bool,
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
    EnableInbox,
    DisableInbox,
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
    let (mut status, folder_group) = {
        let guard = lock_db(db)?;
        let conn = guard.reader();
        let channel = daily::channel(conn, account)?;
        let configured = channel.is_some();
        let reconnect_required = match &channel {
            Some(ch) => !ch.matches_account(conn)?,
            None => false,
        };
        let enabled = !reconnect_required && channel.as_ref().is_some_and(|ch| ch.folder.is_some());
        let inbox_folder = match &channel {
            Some(ch) if !reconnect_required => inbox_db::receiver(conn, account)?
                .map(|receiver| relative_directory(&ch.group, &receiver)),
            _ => None,
        };
        let inbox_held =
            enabled && inbox_folder.is_some() && inbox_db::held_for_private(conn, account)?;
        let saved_folder = if configured {
            daily::saved_folder(conn, account)?
        } else {
            None
        };
        let sync_folder_name = saved_folder.as_deref().and_then(sync_folder_display_name);
        let last_sync_at = if configured {
            daily::last_sync_at(conn, account)?
        } else {
            None
        };
        let outbox_count = if configured {
            daily::outbox_count(conn, account)?
        } else {
            0
        };
        let folder_group = if configured && !reconnect_required {
            saved_folder
                .as_deref()
                .zip(channel.as_ref().map(|ch| ch.group.as_str()))
                .map(|(folder, group)| (folder.to_owned(), group.to_owned()))
        } else {
            None
        };
        let status = Status {
            configured,
            reconnect_required,
            enabled,
            sync_folder_name,
            last_sync_at,
            outbox_count,
            inbox_folder,
            inbox_held,
            other_group_history_only: false,
            changes: if configured && !enabled && !reconnect_required {
                daily::paused_changes(conn, account)?
            } else {
                Vec::new()
            },
            report: if enabled {
                daily::inspect(conn, account)?
            } else {
                daily::Report::default()
            },
        };
        (status, folder_group)
    };
    if let Some((folder, group)) = folder_group {
        status.other_group_history_only = other_group_history_only(Path::new(&folder), &group);
    }
    Ok(status)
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
    let scanned = scan(source_path, &channel.group).map_err(folder_error)?;
    if scanned.rejected > 0 {
        return Err(AppError::UserVisibleWithKind {
            message: "Some sync history could not be recovered from the original folder".into(),
            kind: AppErrorKind::FeedTagSyncIncompleteHistory,
        });
    }
    let pending = {
        let guard = lock_db(db)?;
        daily::compare_folder(guard.reader(), &channel, scanned.received)?.incoming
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
    let disabling = matches!(setting, Setting::DisableInbox);
    let _io = if disabling {
        None
    } else {
        Some(IO.lock().map_err(|_| failed())?)
    };
    if matches!(setting, Setting::Choose | Setting::ChangeFolder) {
        let folder = path.as_deref().ok_or_else(failed)?;
        validate_writable_folder(Path::new(folder)).map_err(folder_error)?;
    }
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
        Setting::EnableInbox | Setting::DisableInbox => {
            let ch = daily::channel(&tx, account)?.ok_or_else(failed)?;
            inbox_db::configure(&tx, &ch, matches!(setting, Setting::EnableInbox))?;
        }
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
    drop(guard);
    if disabling {
        inbox::finish_delivery(account)?;
    }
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
    let (ch, missing) = {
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
            daily::mark_synced(&tx, account)?;
            tx.commit().map_err(DomainError::from)?;
            outcome.changed = changed;
            ch
        } else {
            original.clone()
        };
        if let Some(issue) = issue {
            return Err(issue);
        }
        (ch, delta.missing)
    };
    flush_outbox(db, &ch, root)?;
    let (changed, failed) = inbox::run(db, &ch);
    outcome.changed |= changed;
    outcome.inbox_failed = failed;
    if changed {
        mark_synced(db, account)?;
    }
    let published = if changed {
        flush_outbox(db, &ch, root)
    } else {
        Ok(())
    };
    let restored = if missing.is_empty() {
        Ok(())
    } else {
        restore_missing(root, &ch.group, &missing)
    };
    published.and(restored)?;
    if !missing.is_empty() {
        mark_synced(db, account)?;
    }
    Ok(())
}

fn mark_synced(db: &Mutex<DbManager>, account: &str) -> Result<(), FolderIssue> {
    let guard = lock_db(db)?;
    let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
        .map_err(DomainError::from)?;
    daily::mark_synced(&tx, account)?;
    tx.commit().map_err(DomainError::from)?;
    Ok(())
}

fn flush_outbox(
    db: &Mutex<DbManager>,
    ch: &daily::Channel,
    root: &Path,
) -> Result<(), FolderIssue> {
    let pending = {
        let guard = lock_db(db)?;
        daily::outbox(guard.reader(), ch)?
    };
    if pending.is_empty() {
        return Ok(());
    }
    publish_outbox(root, &ch.group, &pending)?;
    let guard = lock_db(db)?;
    let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
        .map_err(DomainError::from)?;
    daily::acknowledge(&tx, ch, &pending)?;
    daily::mark_synced(&tx, ch.account.as_str())?;
    tx.commit().map_err(DomainError::from)?;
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
