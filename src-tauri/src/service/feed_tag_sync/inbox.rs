use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex, Weak};

use rusqlite::{Transaction, TransactionBehavior};

use super::{failed, lock_db, AppError, DbManager, DomainError};
use crate::infra::db::sqlite_feed_tag::{daily::Channel, inbox};
use crate::infra::feed_tag_inbox_files::Inbox;

static DELIVERIES: Mutex<BTreeMap<String, Weak<Mutex<()>>>> = Mutex::new(BTreeMap::new());

fn delivery_for(account: &str) -> Result<Arc<Mutex<()>>, AppError> {
    let mut active = DELIVERIES.lock().map_err(|_| failed())?;
    active.retain(|_, delivery| delivery.strong_count() > 0);
    if let Some(delivery) = active.get(account).and_then(Weak::upgrade) {
        return Ok(delivery);
    }
    let delivery = Arc::new(Mutex::new(()));
    active.insert(account.to_owned(), Arc::downgrade(&delivery));
    Ok(delivery)
}

pub(super) fn finish_delivery(account: &str) -> Result<(), AppError> {
    // The receiver was already revoked in SQLite; drain only its previously authorized output.
    drop(delivery_for(account)?.lock().map_err(|_| failed())?);
    Ok(())
}

pub(super) fn run(db: &Mutex<DbManager>, channel: &Channel) -> (bool, bool) {
    let mut changed = false;
    let result = receive(db, channel, &mut changed);
    (changed, result.unwrap_or(true))
}

fn receive(db: &Mutex<DbManager>, channel: &Channel, changed: &mut bool) -> Result<bool, AppError> {
    let Some(folder) = channel.folder.as_ref() else {
        return Ok(false);
    };
    let delivery = delivery_for(&channel.account)?;
    let (receiver, folders) = {
        let _delivery = delivery.lock().map_err(|_| failed())?;
        let receiver = {
            let guard = lock_db(db)?;
            channel.check(guard.reader())?;
            inbox::receiver(guard.reader(), &channel.account)?
        };
        let Some(receiver) = receiver else {
            return Ok(false);
        };
        let folders = Inbox::open(Path::new(folder), &channel.group, &receiver)?;
        (receiver, folders)
    };
    let mut failed_items = false;
    for item in folders.pending()? {
        let bytes = match item.read() {
            Ok(bytes) => bytes,
            Err(_) => {
                failed_items = true;
                continue;
            }
        };
        let _delivery = delivery.lock().map_err(|_| failed())?;
        let processed = (|| {
            let guard = lock_db(db)?;
            let tx = Transaction::new_unchecked(guard.writer(), TransactionBehavior::Immediate)
                .map_err(DomainError::from)?;
            let result = inbox::process(&tx, channel, &receiver, &item.id, &bytes)?;
            tx.commit().map_err(DomainError::from)?;
            Ok::<_, AppError>(result)
        })();
        match processed {
            Ok(None) => continue,
            Ok(Some(processed)) => {
                *changed |= processed.changed;
                failed_items |= folders.receipt(&item.id, &processed.receipt).is_err();
            }
            Err(_) => failed_items = true,
        }
    }
    let _delivery = delivery.lock().map_err(|_| failed())?;
    let catalog = {
        let guard = lock_db(db)?;
        if inbox::receiver(guard.reader(), &channel.account)?.as_deref() != Some(&receiver) {
            return Ok(failed_items);
        }
        inbox::catalog(guard.reader(), channel, &receiver)?
    };
    folders.catalog(&serde_json::to_vec(&catalog).map_err(|_| failed())?)?;
    Ok(failed_items)
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};
    use std::{fs, path::PathBuf};
    use uuid::Uuid;

    use super::super::{configure, status, FolderIssue, Outcome, Setting};
    use super::*;
    use crate::infra::db::sqlite_feed_tag::daily;
    use crate::infra::db::test_fixtures::AccountFixture;

    fn fixture(root: &Path) -> Mutex<DbManager> {
        let manager = DbManager::new_in_memory().unwrap();
        AccountFixture::local("a").insert(manager.writer());
        manager.writer().execute(
            "UPDATE accounts SET kind='FreshRss',server_url='https://example.test',username='fixture'",
            [],
        ).unwrap();
        let db = Mutex::new(manager);
        configure(
            &db,
            "a",
            Setting::Choose,
            Some(root.to_str().unwrap().into()),
        )
        .unwrap();
        db
    }

    fn run_account(db: &Mutex<DbManager>) -> Outcome {
        let mut outcomes = super::super::run(db).unwrap();
        assert_eq!(outcomes.len(), 1);
        outcomes.pop().unwrap()
    }

    fn enable(db: &Mutex<DbManager>, root: &Path) -> PathBuf {
        configure(db, "a", Setting::EnableInbox, None).unwrap();
        let outcome = run_account(db);
        assert!(!outcome.failed && !outcome.inbox_failed);
        root.join(status(db, "a").unwrap().inbox_folder.unwrap())
    }

    #[test]
    fn disabling_intake_does_not_wait_for_another_accounts_delivery_or_folder_exchange() {
        let temp = tempfile::tempdir().unwrap();
        let db = fixture(temp.path());
        configure(&db, "a", Setting::EnableInbox, None).unwrap();
        std::thread::scope(|threads| {
            let exchange = super::super::IO.lock().unwrap();
            let other_delivery = delivery_for("b").unwrap();
            let writing_other_account = other_delivery.lock().unwrap();
            let (done, result) = std::sync::mpsc::channel();
            let db = &db;
            threads.spawn(move || {
                let _ = done.send(configure(db, "a", Setting::DisableInbox, None));
            });
            let disabled = result.recv_timeout(std::time::Duration::from_secs(3));
            drop(writing_other_account);
            drop(exchange);
            disabled.unwrap().unwrap();
        });
        assert!(inbox::receiver(db.lock().unwrap().reader(), "a")
            .unwrap()
            .is_none());
    }

    fn submit(folder: &Path, id: &str, name: &str) {
        let request = json!({
            "version": 1,
            "receiver_id": folder.file_name().unwrap().to_str().unwrap(),
            "request_id": id,
            "mode": "apply",
            "tags": [{"id": Uuid::new_v4().to_string(), "name": name}],
            "assignments": [],
        });
        fs::write(
            folder.join("inbox").join(format!("{id}.json")),
            request.to_string(),
        )
        .unwrap();
    }

    fn result(folder: &Path, id: &str) -> Value {
        let bytes = fs::read(folder.join("results").join(format!("{id}.json"))).unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[test]
    fn run_one_publishes_additions_but_never_replays_an_id_at_a_new_receiver() {
        let temp = tempfile::tempdir().unwrap();
        let db = fixture(temp.path());
        let folder = enable(&db, temp.path());
        let id = Uuid::new_v4().to_string();
        submit(&folder, &id, "Comic");
        let outcome = run_account(&db);
        assert!(outcome.changed && !outcome.failed && !outcome.inbox_failed);
        assert_eq!(result(&folder, &id)["status"], "applied");
        let group = folder.parent().unwrap().parent().unwrap();
        let device = fs::read_dir(group.join("ops"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        assert!(device.join("00000001.json").is_file());

        fs::remove_file(folder.join("results").join(format!("{id}.json"))).unwrap();
        submit(&folder, &id, "Replacement");
        let skipped = run_account(&db);
        assert!(!skipped.changed && !skipped.failed && !skipped.inbox_failed);
        assert!(!folder.join("results").join(format!("{id}.json")).exists());

        configure(&db, "a", Setting::DisableInbox, None).unwrap();
        let next = enable(&db, temp.path());
        assert_ne!(folder, next);
        submit(&next, &id, "Reused");
        let refused = run_account(&db);
        assert!(!refused.changed && !refused.failed && !refused.inbox_failed);
        let receipt = result(&next, &id);
        assert_eq!(receipt["status"], "invalid");
        assert_eq!(
            receipt["receiver_id"],
            next.file_name().unwrap().to_str().unwrap()
        );
    }

    #[test]
    fn inbox_receipt_succeeds_when_the_generated_operation_cannot_be_published() {
        let temp = tempfile::tempdir().unwrap();
        let db = fixture(temp.path());
        let folder = enable(&db, temp.path());
        let ch = daily::channel(db.lock().unwrap().reader(), "a")
            .unwrap()
            .unwrap();
        let blocked = folder
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .join("ops")
            .join(&ch.device)
            .join("00000001.json");
        fs::create_dir_all(&blocked).unwrap();
        let id = Uuid::new_v4().to_string();
        submit(&folder, &id, "Comic");

        let outcome = run_account(&db);
        assert!(outcome.changed && outcome.failed && !outcome.inbox_failed);
        assert!(matches!(outcome.reason, Some(FolderIssue::Unavailable)));
        assert_eq!(result(&folder, &id)["status"], "applied");

        fs::remove_dir(&blocked).unwrap();
        let retried = run_account(&db);
        assert!(!retried.changed && !retried.failed && !retried.inbox_failed);
        assert!(blocked.is_file());
    }

    #[test]
    fn changing_the_folder_requires_a_new_opt_in_before_exporting_the_catalog() {
        let temp = tempfile::tempdir().unwrap();
        let db = fixture(temp.path());
        let old = enable(&db, temp.path());
        let next = tempfile::tempdir().unwrap();
        configure(
            &db,
            "a",
            Setting::ChangeFolder,
            Some(next.path().to_str().unwrap().into()),
        )
        .unwrap();
        assert!(!run_account(&db).failed);
        assert!(status(&db, "a").unwrap().inbox_folder.is_none());
        assert!(!next
            .path()
            .join(old.strip_prefix(temp.path()).unwrap())
            .exists());
    }

    #[test]
    fn run_one_skips_oversized_and_non_file_requests_before_counting_the_batch() {
        let temp = tempfile::tempdir().unwrap();
        let db = fixture(temp.path());
        let folder = enable(&db, temp.path());
        let inbox = folder.join("inbox");
        for i in 1..=1024 {
            let name = format!("{}.json", Uuid::from_u128(i));
            fs::create_dir(inbox.join(name)).unwrap();
        }
        let large = inbox.join(format!("{}.json", Uuid::from_u128(1025)));
        fs::File::create(large)
            .unwrap()
            .set_len(crate::domain::feed_tag::inbox::MAX_REQUEST_BYTES + 1)
            .unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(
            folder.join("catalog.json"),
            inbox.join(format!("{}.json", Uuid::from_u128(1026))),
        )
        .unwrap();
        let id = Uuid::from_u128(1027).to_string();
        submit(&folder, &id, "Comic");
        let outcome = run_account(&db);
        assert!(outcome.changed && !outcome.failed && !outcome.inbox_failed);
        assert_eq!(result(&folder, &id)["status"], "applied");
        assert_eq!(fs::read_dir(folder.join("results")).unwrap().count(), 1);
        let repeated = run_account(&db);
        assert!(!repeated.changed && !repeated.failed && !repeated.inbox_failed);
    }

    #[test]
    fn run_one_skips_a_full_batch_of_existing_receipts_and_isolates_inbox_errors() {
        let temp = tempfile::tempdir().unwrap();
        let db = fixture(temp.path());
        let folder = enable(&db, temp.path());
        for _ in 0..1024 {
            let name = format!("{}.json", Uuid::new_v4());
            fs::write(folder.join("inbox").join(&name), b"{}").unwrap();
            fs::write(folder.join("results").join(&name), b"{}").unwrap();
        }
        let id = Uuid::new_v4().to_string();
        submit(&folder, &id, "Comic");
        let outcome = run_account(&db);
        assert!(outcome.changed && !outcome.failed && !outcome.inbox_failed);
        assert_eq!(result(&folder, &id)["status"], "applied");
        let count: i64 = db
            .lock()
            .unwrap()
            .reader()
            .query_row("SELECT count(*) FROM feed_tag_inbox_requests", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 1);

        fs::rename(folder.join("results"), folder.join("previous")).unwrap();
        fs::write(folder.join("results"), b"not a directory").unwrap();
        let failed = run_account(&db);
        assert!(!failed.failed && failed.inbox_failed);
    }
}
