mod inbox;

use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use super::app_error::{lock_db, AppError};
use crate::domain::error::DomainError;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::daily;
use crate::infra::db::sqlite_feed_tag::inbox as inbox_db;
use crate::infra::feed_tag_inbox_files::relative_directory;
use crate::infra::feed_tag_sync_files::{publish_outbox, scan, FolderIssue};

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
    inbox_folder: Option<String>,
    inbox_held: bool,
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
    let guard = lock_db(db)?;
    let conn = guard.reader();
    let channel = daily::channel(conn, account)?;
    let configured = channel.is_some();
    let enabled = channel.as_ref().is_some_and(|ch| ch.folder.is_some());
    let inbox_folder = match channel {
        Some(ch) => inbox_db::receiver(conn, account)?
            .map(|receiver| relative_directory(&ch.group, &receiver)),
        None => None,
    };
    let inbox_held =
        enabled && inbox_folder.is_some() && inbox_db::held_for_private(conn, account)?;
    Ok(Status {
        configured,
        enabled,
        inbox_folder,
        inbox_held,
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

pub(crate) fn configure(
    db: &Mutex<DbManager>,
    account: &str,
    setting: Setting,
    path: Option<String>,
) -> Result<(), AppError> {
    let _io = IO.lock().map_err(|_| failed())?;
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
    Ok(())
}

pub(crate) fn reconcile_subscriptions(
    db: &Mutex<DbManager>,
    account: &str,
) -> Result<(), AppError> {
    let guard = lock_db(db)?;
    let Some(ch) = daily::channel(guard.reader(), account)? else {
        return Ok(());
    };
    if ch.folder.is_some() {
        let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
            .map_err(DomainError::from)?;
        daily::reconcile(&tx, &ch, &[], &[])?;
        tx.commit().map_err(DomainError::from)?;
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
    let scan = scan(root, &original.group)?;
    outcome.rejected = scan.rejected;
    let ch = {
        let guard = lock_db(db)?;
        let incoming = daily::unseen(guard.reader(), &original, scan.received)?;
        if incoming.is_empty() {
            original.clone()
        } else {
            let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
                .map_err(DomainError::from)?;
            let (active, changed) = daily::receive_batch(&tx, &original, &incoming)?;
            tx.commit().map_err(DomainError::from)?;
            outcome.changed = changed;
            active
        }
    };
    flush_outbox(db, &ch, root)?;
    let (changed, failed) = inbox::run(db, &ch);
    let export_failed = changed && flush_outbox(db, &ch, root).is_err();
    outcome.changed |= changed;
    outcome.inbox_failed = failed || export_failed;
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
    if !pending.is_empty() {
        publish_outbox(root, &ch.group, &ch.device, &pending)?;
        let guard = lock_db(db)?;
        let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
            .map_err(DomainError::from)?;
        daily::acknowledge(&tx, ch, &pending)?;
        tx.commit().map_err(DomainError::from)?;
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
