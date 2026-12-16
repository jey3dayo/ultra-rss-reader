use std::path::Path;
use std::sync::Mutex;

use rusqlite::{Transaction, TransactionBehavior};

use super::{failed, lock_db, AppError, DbManager, DomainError};
use crate::infra::db::sqlite_feed_tag::{daily::Channel, inbox};
use crate::infra::feed_tag_inbox_files::Inbox;

pub(super) fn run(db: &Mutex<DbManager>, channel: &Channel) -> (bool, bool) {
    let mut changed = false;
    let result = receive(db, channel, &mut changed);
    (changed, result.unwrap_or(true))
}

fn receive(db: &Mutex<DbManager>, channel: &Channel, changed: &mut bool) -> Result<bool, AppError> {
    let Some(folder) = channel.folder.as_ref() else {
        return Ok(false);
    };
    let receiver = {
        let guard = lock_db(db)?;
        channel.check(guard.reader())?;
        inbox::receiver(guard.reader(), &channel.account)?
    };
    let Some(receiver) = receiver else {
        return Ok(false);
    };
    let folders = Inbox::open(Path::new(folder), &channel.group, &receiver)?;
    let mut failed_items = false;
    for item in folders.pending()? {
        let processed = (|| {
            let bytes = item.read()?;
            let guard = lock_db(db)?;
            let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
                .map_err(DomainError::from)?;
            let result = inbox::process(&tx, channel, &receiver, &item.id, &bytes)?;
            tx.commit().map_err(DomainError::from)?;
            Ok::<_, AppError>(result)
        })();
        match processed {
            Ok(processed) => {
                *changed |= processed.changed;
                failed_items |= folders.receipt(&item.id, &processed.receipt).is_err();
            }
            Err(_) => failed_items = true,
        }
    }
    let catalog = {
        let guard = lock_db(db)?;
        inbox::catalog(guard.reader(), channel, &receiver)?
    };
    folders.catalog(&serde_json::to_vec(&catalog).map_err(|_| failed())?)?;
    Ok(failed_items)
}
