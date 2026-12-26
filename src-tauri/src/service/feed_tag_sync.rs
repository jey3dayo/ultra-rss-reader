use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Connection, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use super::app_error::{lock_db, AppError, AppErrorKind};
use super::sync_folder::{other_group_history_only, sync_folder_display_name};
use crate::domain::error::DomainError;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::daily;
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
    sync_folder_path: Option<String>,
    last_sync_at: Option<String>,
    outbox_count: usize,
    other_group_history_only: bool,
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

struct StatusSnapshot {
    configured: bool,
    reconnect_required: bool,
    enabled: bool,
    saved_folder: Option<String>,
    last_sync_at: Option<String>,
    outbox_count: usize,
    folder_group: Option<(String, String)>,
}

fn query_if_configured<T, E: Into<AppError>>(
    configured: bool,
    load: impl FnOnce() -> Result<T, E>,
    default: T,
) -> Result<T, AppError> {
    if configured {
        load().map_err(Into::into)
    } else {
        Ok(default)
    }
}

fn needs_reconnect(conn: &Connection, channel: Option<&daily::Channel>) -> Result<bool, AppError> {
    match channel {
        Some(ch) => Ok(!ch.matches_account(conn)?),
        None => Ok(false),
    }
}

fn resolve_folder_group(
    enabled: bool,
    saved_folder: Option<&str>,
    channel: Option<&daily::Channel>,
) -> Option<(String, String)> {
    if !enabled {
        return None;
    }
    let folder = saved_folder?;
    let group = channel?.group.as_str();
    Some((folder.to_owned(), group.to_owned()))
}

fn read_status_snapshot(conn: &Connection, account: &str) -> Result<StatusSnapshot, AppError> {
    let channel = daily::channel(conn, account)?;
    let configured = channel.is_some();
    let reconnect_required = needs_reconnect(conn, channel.as_ref())?;
    let enabled = !reconnect_required && channel.as_ref().is_some_and(|ch| ch.folder.is_some());
    let saved_folder =
        query_if_configured(configured, || daily::saved_folder(conn, account), None)?;
    let last_sync_at =
        query_if_configured(configured, || daily::last_sync_at(conn, account), None)?;
    let outbox_count = query_if_configured(configured, || daily::outbox_count(conn, account), 0)?;
    let folder_group = resolve_folder_group(enabled, saved_folder.as_deref(), channel.as_ref());
    Ok(StatusSnapshot {
        configured,
        reconnect_required,
        enabled,
        saved_folder,
        last_sync_at,
        outbox_count,
        folder_group,
    })
}

fn paused_changes(
    conn: &Connection,
    account: &str,
    snapshot: &StatusSnapshot,
) -> Result<Vec<daily::PausedChange>, AppError> {
    if snapshot.configured && !snapshot.enabled && !snapshot.reconnect_required {
        Ok(daily::paused_changes(conn, account)?)
    } else {
        Ok(Vec::new())
    }
}

fn status_report(
    conn: &Connection,
    account: &str,
    enabled: bool,
) -> Result<daily::Report, AppError> {
    if enabled {
        Ok(daily::inspect(conn, account)?)
    } else {
        Ok(daily::Report::default())
    }
}

pub(crate) fn status(db: &Mutex<DbManager>, account: &str) -> Result<Status, AppError> {
    let (mut status, folder_group) = {
        let guard = lock_db(db)?;
        let conn = guard.reader();
        let snapshot = read_status_snapshot(conn, account)?;
        let changes = paused_changes(conn, account, &snapshot)?;
        let report = status_report(conn, account, snapshot.enabled)?;
        let status = Status {
            configured: snapshot.configured,
            reconnect_required: snapshot.reconnect_required,
            enabled: snapshot.enabled,
            sync_folder_name: snapshot
                .saved_folder
                .as_deref()
                .and_then(sync_folder_display_name),
            sync_folder_path: snapshot.saved_folder,
            last_sync_at: snapshot.last_sync_at,
            outbox_count: snapshot.outbox_count,
            other_group_history_only: false,
            changes,
            report,
        };
        (status, snapshot.folder_group)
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
    let _io = IO.lock().map_err(|_| failed())?;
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
    if missing.is_empty() {
        Ok(())
    } else {
        restore_missing(root, &ch.group, &missing)
    }?;
    if outcome.rejected == 0 {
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
