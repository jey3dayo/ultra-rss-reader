use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use super::app_error::{lock_db, AppError};
use crate::domain::error::DomainError;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::daily;
use crate::infra::feed_tag_sync_files::exchange;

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

#[derive(Serialize)]
pub struct Outcome {
    account_id: String,
    failed: bool,
    rejected: usize,
    changed: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Setting {
    Choose,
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

fn run_one(db: &Mutex<DbManager>, account: &str) -> Result<(usize, bool), AppError> {
    let (ch, pending) = {
        let guard = lock_db(db)?;
        let conn = guard.reader();
        let ch = daily::channel(conn, account)?.ok_or_else(failed)?;
        let pending = daily::outbox(conn, &ch)?;
        (ch, pending)
    };
    let root = Path::new(ch.folder.as_ref().ok_or_else(failed)?);
    let scan = exchange(root, &ch.group, &ch.device, &pending)?;
    let guard = lock_db(db)?;
    let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
        .map_err(DomainError::from)?;
    let report = daily::reconcile(&tx, &ch, &scan.received, &pending)?;
    tx.commit().map_err(DomainError::from)?;
    Ok((scan.rejected, report.changed))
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
            let result = run_one(db, &account_id);
            let failed = result.is_err();
            let (rejected, changed) = result.unwrap_or_default();
            Outcome {
                account_id,
                failed,
                rejected,
                changed,
            }
        })
        .collect())
}
