use crate::commands::dto::WakeSyncAccountResult;
use crate::commands::sync_commands::ProviderSyncOutcome;
use crate::commands::AppState;
use crate::repository::account::AccountSyncSettingsUpdate;

use super::super::scheduling::wait_for_scheduler_sync_guard;
use super::super::wake::run_wake_sync_with;
use super::*;

fn save_account(db: &DbManager, name: &str, enabled: bool, wake: bool) -> Account {
    let mut account = test_account(300);
    account.id = AccountId(name.to_string());
    account.name = name.to_string();
    account.sync_on_startup = false;
    account.sync_enabled = enabled;
    account.sync_on_wake = wake;
    SqliteAccountRepository::new(db.writer())
        .save(&account)
        .unwrap();
    account
}

fn wake_state(db: DbManager) -> AppState {
    AppState {
        db: Mutex::new(db),
        syncing: Default::default(),
        shutdown_draining: Default::default(),
        automatic_sync_enabled: Default::default(),
        automatic_sync_notify: Default::default(),
        sync_schedules: Default::default(),
        startup_store_read_used: Default::default(),
        browser_webview: Default::default(),
    }
}

#[tokio::test]
async fn wake_sync_waits_for_the_shared_slot_and_holds_it_during_sync() {
    let db = test_db();
    let account = save_account(&db, "wake", true, true);
    let state = wake_state(db);
    let active_sync = acquire_scheduler_sync_guard(&state.syncing).unwrap();
    let wake = run_wake_sync_with(&state, None, |_| async {
        assert!(acquire_scheduler_sync_guard(&state.syncing).is_none());
        Ok(ProviderSyncOutcome::default())
    });
    tokio::pin!(wake);

    assert!(futures::poll!(&mut wake).is_pending());
    drop(active_sync);
    let results = tokio::time::timeout(Duration::from_secs(5), wake)
        .await
        .unwrap()
        .unwrap();

    assert_eq!(
        results,
        [WakeSyncAccountResult::Succeeded {
            account_id: account.id.0
        }]
    );
    assert!(acquire_scheduler_sync_guard(&state.syncing).is_some());
}

#[tokio::test]
async fn wake_sync_stops_waiting_when_shutdown_starts() {
    let state = wake_state(test_db());
    let active_sync = acquire_scheduler_sync_guard(&state.syncing).unwrap();
    let wake = run_wake_sync_with(&state, None, |_| async {
        panic!("wake sync must not start during shutdown")
    });
    tokio::pin!(wake);

    assert!(futures::poll!(&mut wake).is_pending());
    state.shutdown_draining.store(true, Ordering::SeqCst);
    let error = tokio::time::timeout(Duration::from_secs(5), wake)
        .await
        .unwrap()
        .expect_err("shutdown should interrupt waiting for the shared slot");

    assert!(matches!(error, AppError::UserVisible { .. }));
    assert!(acquire_scheduler_sync_guard(&state.syncing).is_none());
    drop(active_sync);
}

#[tokio::test]
async fn wake_sync_returns_a_retryable_error_when_the_shared_slot_wait_expires() {
    let syncing = AtomicBool::new(true);
    let shutdown = AtomicBool::new(false);

    let result = wait_for_scheduler_sync_guard(&syncing, &shutdown, Duration::ZERO).await;

    assert!(matches!(result, Err(AppError::Retryable { .. })));
    assert!(syncing.load(Ordering::SeqCst));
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
    let state = wake_state(db);
    let accounts = [first.clone(), failing.clone(), last.clone()];
    {
        let mut schedules = state.sync_schedules.0.lock().await;
        let previous_tick = Instant::now() - Duration::from_secs(600);
        refresh_account_schedules(&state.db, &mut schedules, &accounts, previous_tick);
        assert!(
            !select_scheduler_due_accounts(&state.db, &accounts, &schedules, Instant::now())
                .is_empty()
        );
    }
    let calls = Mutex::new(Vec::new());
    let results = run_wake_sync_with(&state, None, |account| {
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
    .await
    .unwrap();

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
        results,
        [
            WakeSyncAccountResult::Backoff {
                account_id: backoff.id.0.clone(),
                retry_at: retry_at.clone(),
            },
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

    {
        let schedules = state.sync_schedules.0.lock().await;
        assert!(
            select_scheduler_due_accounts(&state.db, &accounts, &schedules, Instant::now())
                .is_empty()
        );
    }
    let db = state.db.lock().unwrap();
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

#[tokio::test]
async fn wake_sync_skips_an_account_disabled_during_an_earlier_sync() {
    let db = test_db();
    let first = save_account(&db, "first", true, true);
    let later = save_account(&db, "later", true, true);
    let state = wake_state(db);
    let calls = Mutex::new(Vec::new());

    let results = run_wake_sync_with(&state, None, |account| {
        let state = &state;
        let first = &first;
        let later = &later;
        let calls = &calls;
        async move {
            if account.id == first.id {
                let db = state.db.lock().unwrap();
                SqliteAccountRepository::new(db.writer())
                    .update_sync_settings(
                        &later.id,
                        AccountSyncSettingsUpdate {
                            sync_enabled: false,
                            sync_interval_secs: later.sync_interval_secs,
                            sync_on_startup: later.sync_on_startup,
                            sync_on_wake: later.sync_on_wake,
                            keep_read_items_days: later.keep_read_items_days,
                        },
                    )
                    .unwrap();
            }
            calls.lock().unwrap().push(account.id);
            Ok(ProviderSyncOutcome::default())
        }
    })
    .await
    .unwrap();

    assert_eq!(calls.into_inner().unwrap(), [first.id.clone()]);
    assert_eq!(
        results,
        [WakeSyncAccountResult::Succeeded {
            account_id: first.id.0
        }]
    );
}

#[tokio::test]
async fn first_wake_failure_arms_the_scheduler_with_a_retry_when_startup_sync_is_off() {
    let db = test_db();
    let account = save_account(&db, "wake", true, true);
    let state = wake_state(db);
    assert!(!state.automatic_sync_enabled.load(Ordering::SeqCst));

    let results = run_wake_sync_with(&state, None, |_| async {
        Err(AppError::Retryable {
            message: "Provider unavailable".to_string(),
        })
    })
    .await
    .unwrap();

    assert_eq!(
        results,
        [WakeSyncAccountResult::Failed {
            account_id: account.id.0.clone(),
            message: "Provider unavailable".to_string(),
        }]
    );
    tokio::time::timeout(
        Duration::from_secs(2),
        wait_for_automatic_sync_enabled(
            &state.automatic_sync_enabled,
            &state.automatic_sync_notify,
        ),
    )
    .await
    .expect("the scheduler should wake up even when the first wake account fails");

    let schedules = state.sync_schedules.0.lock().await;
    let now = Instant::now();
    let scheduled_retry = schedules.get(account.id.as_ref()).unwrap().next_sync;
    let retry_at = backoff::persisted_retry_next_sync(&state.db, &account.id, now).unwrap();
    assert!(scheduled_retry > now);
    assert!(scheduled_retry.max(retry_at) - scheduled_retry.min(retry_at) < TICK_INTERVAL);
    let due = select_due_accounts_for_tick(
        std::slice::from_ref(&account),
        &schedules,
        scheduled_retry,
        1,
    );
    assert_eq!(
        due.into_iter().map(|due| &due.id).collect::<Vec<_>>(),
        [&account.id]
    );
}
