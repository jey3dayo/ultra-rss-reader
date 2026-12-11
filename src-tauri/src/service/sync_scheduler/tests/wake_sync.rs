use crate::commands::dto::WakeSyncAccountResult;
use crate::commands::sync_commands::ProviderSyncOutcome;

use super::super::scheduling::wait_for_scheduler_sync_guard;
use super::super::wake::{run_wake_accounts, select_wake_accounts};
use super::*;

fn save_account(db: &DbManager, name: &str, enabled: bool, wake: bool) -> Account {
    let mut account = test_account(300);
    account.id = AccountId(name.to_string());
    account.name = name.to_string();
    account.sync_enabled = enabled;
    account.sync_on_wake = wake;
    SqliteAccountRepository::new(db.writer())
        .save(&account)
        .unwrap();
    account
}

#[tokio::test]
async fn wake_sync_waits_for_the_shared_sync_slot() {
    let syncing = AtomicBool::new(false);
    let active_sync = acquire_scheduler_sync_guard(&syncing).unwrap();
    let wake = wait_for_scheduler_sync_guard(&syncing);
    tokio::pin!(wake);

    assert!(futures::poll!(&mut wake).is_pending());
    drop(active_sync);
    let wake_guard = tokio::time::timeout(Duration::from_secs(2), wake)
        .await
        .unwrap();

    assert!(acquire_scheduler_sync_guard(&syncing).is_none());
    drop(wake_guard);
    assert!(acquire_scheduler_sync_guard(&syncing).is_some());
}

#[tokio::test]
async fn wake_sync_runs_eligible_accounts_sequentially_and_maintains_scheduler_state() {
    let db = test_db();
    let first = save_account(&db, "first", true, true);
    let failing = save_account(&db, "middle", true, true);
    let last = save_account(&db, "third", true, true);
    let backoff = save_account(&db, "backoff", true, true);
    save_account(&db, "disabled", false, true);
    save_account(&db, "off", true, false);
    let retry_at = (chrono::Utc::now() + chrono::Duration::minutes(10)).to_rfc3339();
    let elapsed_retry = (chrono::Utc::now() - chrono::Duration::minutes(10)).to_rfc3339();
    insert_scheduler_sync_state(&db, &backoff.id, 2, Some(&retry_at));
    insert_scheduler_sync_state(&db, &first.id, 1, Some(&elapsed_retry));
    let db = Mutex::new(db);

    let (eligible, deferred) = select_wake_accounts(&db).unwrap();
    assert_eq!(
        deferred,
        [WakeSyncAccountResult::Backoff {
            account_id: backoff.id.0.clone(),
            retry_at: retry_at.clone(),
        }]
    );

    let mut schedules = HashMap::new();
    let previous_tick = Instant::now() - Duration::from_secs(600);
    refresh_account_schedules(&db, &mut schedules, &eligible, previous_tick);
    assert!(!select_scheduler_due_accounts(&db, &eligible, &schedules, Instant::now()).is_empty());
    let calls = Mutex::new(Vec::new());
    let batch = run_wake_accounts(&db, &mut schedules, &eligible, None, |account| {
        let calls = &calls;
        let failing_id = &failing.id;
        async move {
            calls.lock().unwrap().push((account.id.0.clone(), "start"));
            tokio::task::yield_now().await;
            calls.lock().unwrap().push((account.id.0.clone(), "finish"));
            if account.id == *failing_id {
                return Err(AppError::UserVisible {
                    message: "Provider unavailable".to_string(),
                });
            }
            Ok(ProviderSyncOutcome::default())
        }
    })
    .await;

    assert_eq!(
        calls.into_inner().unwrap(),
        [
            (first.id.0.clone(), "start"),
            (first.id.0.clone(), "finish"),
            (failing.id.0.clone(), "start"),
            (failing.id.0.clone(), "finish"),
            (last.id.0.clone(), "start"),
            (last.id.0.clone(), "finish"),
        ]
    );
    assert_eq!(
        batch.results,
        [
            WakeSyncAccountResult::Succeeded {
                account_id: first.id.0.clone(),
            },
            WakeSyncAccountResult::Failed {
                account_id: failing.id.0.clone(),
                message: "Provider unavailable".to_string(),
            },
            WakeSyncAccountResult::Succeeded {
                account_id: last.id.0.clone(),
            },
        ]
    );

    let now = Instant::now();
    assert!(select_scheduler_due_accounts(&db, &eligible, &schedules, now).is_empty());
    let db = db.lock().unwrap();
    let repository = SqliteSyncStateRepository::new(db.reader());
    let read = |account: &Account| {
        repository
            .get(&account.id, SyncStateScopeKey::scheduler())
            .unwrap()
            .unwrap()
    };
    let success = read(&first);
    assert!(success.last_success_at.is_some());
    assert_eq!(success.error_count, 0);
    assert_eq!(success.next_retry_at, None);
    let failure = read(&failing);
    assert_eq!(failure.error_count, 1);
    assert!(failure.next_retry_at.is_some());
    assert_eq!(read(&backoff).next_retry_at, Some(retry_at));
}
