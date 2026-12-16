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
use crate::infra::feed_tag_sync_files::{exchange, publish_outbox};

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

#[derive(Serialize)]
pub struct Outcome {
    account_id: String,
    failed: bool,
    inbox_failed: bool,
    rejected: usize,
    changed: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Setting {
    Choose,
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

fn run_one(db: &Mutex<DbManager>, account: &str) -> Result<Outcome, AppError> {
    let (ch, pending) = {
        let guard = lock_db(db)?;
        let conn = guard.reader();
        let ch = daily::channel(conn, account)?.ok_or_else(failed)?;
        let pending = daily::outbox(conn, &ch)?;
        (ch, pending)
    };
    let root = Path::new(ch.folder.as_ref().ok_or_else(failed)?);
    let scan = exchange(root, &ch.group, &ch.device, &pending)?;
    let report = {
        let guard = lock_db(db)?;
        let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
            .map_err(DomainError::from)?;
        let report = daily::reconcile(&tx, &ch, &scan.received, &pending)?;
        tx.commit().map_err(DomainError::from)?;
        report
    };
    let (inbox_changed, inbox_failed) = inbox::run(db, &ch);
    let export_failed = inbox_changed && publish_inbox_changes(db, &ch, root).is_err();
    Ok(Outcome {
        account_id: account.to_owned(),
        failed: false,
        inbox_failed: inbox_failed || export_failed,
        rejected: scan.rejected,
        changed: report.changed || inbox_changed,
    })
}

fn publish_inbox_changes(
    db: &Mutex<DbManager>,
    ch: &daily::Channel,
    root: &Path,
) -> Result<(), AppError> {
    let pending = {
        let guard = lock_db(db)?;
        let conn = guard.reader();
        daily::outbox(conn, ch)?
    };
    publish_outbox(root, &ch.group, &ch.device, &pending)?;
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
            run_one(db, &account_id).unwrap_or(Outcome {
                account_id,
                failed: true,
                inbox_failed: false,
                rejected: 0,
                changed: false,
            })
        })
        .collect())
}
