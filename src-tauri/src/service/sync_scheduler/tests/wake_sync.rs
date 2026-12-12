use std::cell::Cell;

use crate::commands::dto::WakeSyncAccountResult;
use crate::commands::sync_commands::ProviderSyncOutcome;
use crate::repository::account::AccountSyncSettingsUpdate;

use super::super::scheduling::{
    wait_for_scheduler_sync_guard, wait_for_scheduler_sync_guard_until,
};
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

fn wake_state(db: DbManager) -> SchedulerState {
    SchedulerState::new(Arc::new(Mutex::new(db)), Arc::default())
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

    assert!(matches!(error, WakeSyncError::Shutdown));
    assert_eq!(
        serde_json::to_value(AppError::from(error)).unwrap(),
        serde_json::json!({
            "type": "UserVisible",
            "message": "Wake sync interrupted by app shutdown"
        }),
    );
    assert!(acquire_scheduler_sync_guard(&state.syncing).is_none());
    drop(active_sync);
}

#[tokio::test]
async fn wake_sync_returns_a_retryable_error_when_the_shared_slot_wait_expires() {
    let syncing = AtomicBool::new(true);
    let shutdown = AtomicBool::new(false);

    let result = wait_for_scheduler_sync_guard(&syncing, &shutdown, Duration::ZERO)
        .await
        .map_err(AppError::from);

    let Err(error) = result else {
        panic!("wake sync should time out waiting for the shared slot");
    };
    assert_eq!(
        serde_json::to_value(error).unwrap(),
        serde_json::json!({
            "type": "Retryable",
            "message": "Wake sync timed out waiting for the current sync to finish"
        }),
    );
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
        let mut schedules = state.sync_schedules.lock().await;
        let previous_tick = Instant::now() - Duration::from_secs(600);
        refresh_account_schedules(&state.db, &mut schedules.accounts, &accounts, previous_tick);
        assert!(!select_scheduler_due_accounts(
            &state.db,
            &accounts,
            &schedules.accounts,
            Instant::now()
        )
        .is_empty());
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
    assert!(state.automatic_sync_enabled.load(Ordering::SeqCst));

    {
        let schedules = state.sync_schedules.lock().await;
        assert!(select_scheduler_due_accounts(
            &state.db,
            &accounts,
            &schedules.accounts,
            Instant::now()
        )
        .is_empty());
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
async fn first_wake_failure_retries_only_the_requested_account_when_automatic_sync_is_off() {
    let db = test_db();
    let account = save_account(&db, "wake", true, true);
    let other = save_account(&db, "other", true, false);
    let state = wake_state(db);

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
    assert!(!state.automatic_sync_enabled.load(Ordering::SeqCst));
    let automatic = crate::commands::sync_commands::run_automatic_sync(
        &state.db,
        &state.syncing,
        &state.automatic_sync_enabled,
    )
    .await
    .unwrap();
    assert!(!automatic.synced);

    let mut schedules = state.sync_schedules.lock().await;
    let now = Instant::now();
    let scheduled_retry = schedules
        .accounts
        .get(account.id.as_ref())
        .unwrap()
        .next_sync;
    let retry_at = backoff::persisted_retry_next_sync(&state.db, &account.id, now).unwrap();
    assert!(scheduled_retry > now);
    assert!(scheduled_retry.max(retry_at) - scheduled_retry.min(retry_at) < TICK_INTERVAL);

    refresh_account_schedules(
        &state.db,
        &mut schedules.accounts,
        std::slice::from_ref(&other),
        now - Duration::from_secs(600),
    );
    let accounts = scheduler_tick_accounts(
        &state.db,
        &mut schedules,
        state.automatic_sync_enabled.load(Ordering::SeqCst),
        now,
    )
    .unwrap();
    let due = select_due_accounts_for_tick(&accounts, &schedules.accounts, scheduled_retry, 1);
    assert_eq!(
        due.into_iter().map(|due| &due.id).collect::<Vec<_>>(),
        [&account.id]
    );

    let ordinary_accounts = scheduler_tick_accounts(&state.db, &mut schedules, true, now).unwrap();
    assert!(ordinary_accounts
        .iter()
        .any(|account| account.id == other.id));
}

#[tokio::test]
async fn a_fully_deferred_wake_registers_only_its_own_retries() {
    let db = test_db();
    let account = save_account(&db, "wake", true, true);
    let other = save_account(&db, "other", true, false);
    let retry_at = (chrono::Utc::now() + chrono::Duration::minutes(10)).to_rfc3339();
    insert_scheduler_sync_state(&db, &account.id, 1, Some(&retry_at));
    insert_scheduler_sync_state(&db, &other.id, 1, Some(&retry_at));
    let state = wake_state(db);

    let results = run_wake_sync_with(&state, None, |_| async {
        panic!("accounts in backoff should be deferred")
    })
    .await
    .unwrap();

    assert_eq!(
        results,
        [WakeSyncAccountResult::Backoff {
            account_id: account.id.0.clone(),
            retry_at,
        }]
    );
    assert!(!state.automatic_sync_enabled.load(Ordering::SeqCst));

    let mut schedules = state.sync_schedules.lock().await;
    let now = Instant::now();
    let accounts = scheduler_tick_accounts(
        &state.db,
        &mut schedules,
        state.automatic_sync_enabled.load(Ordering::SeqCst),
        now,
    )
    .unwrap();
    assert!(
        select_scheduler_due_accounts(&state.db, &accounts, &schedules.accounts, now).is_empty()
    );
    let retry_deadline = schedules
        .accounts
        .get(account.id.as_ref())
        .unwrap()
        .next_sync;
    let due =
        select_due_accounts_for_tick(&accounts, &schedules.accounts, retry_deadline, usize::MAX);
    assert_eq!(
        due.into_iter().map(|due| &due.id).collect::<Vec<_>>(),
        [&account.id]
    );
}

#[tokio::test]
async fn a_successful_wake_retry_keeps_its_account_scheduled_without_enabling_automatic_sync() {
    let db = test_db();
    let account = save_account(&db, "wake", true, true);
    let other = save_account(&db, "other", true, false);
    let retry_at = (chrono::Utc::now() + chrono::Duration::minutes(10)).to_rfc3339();
    insert_scheduler_sync_state(&db, &account.id, 1, Some(&retry_at));
    let state = wake_state(db);

    assert!(matches!(
        run_wake_sync_with(&state, None, |_| async {
            panic!("wake should be deferred")
        })
        .await
        .as_deref(),
        Ok([WakeSyncAccountResult::Backoff { .. }])
    ));

    {
        let db = state.db.lock().unwrap();
        let repo = SqliteSyncStateRepository::new(db.writer());
        let mut retry = repo
            .get(&account.id, SyncStateScopeKey::scheduler())
            .unwrap()
            .unwrap();
        retry.next_retry_at =
            Some((chrono::Utc::now() - chrono::Duration::minutes(1)).to_rfc3339());
        repo.save(&retry).unwrap();
    }
    let now = Instant::now();
    {
        let mut schedules = state.sync_schedules.lock().await;
        refresh_account_schedules(
            &state.db,
            &mut schedules.accounts,
            std::slice::from_ref(&other),
            now - account_interval(&other),
        );
    }

    let mut synced = Vec::new();
    let mut sync = |account: Account| {
        synced.push(account.id);
        std::future::ready(Ok(ProviderSyncOutcome::default()))
    };
    run_scheduler_tick_with(None, &state, now, &mut sync).await;
    run_scheduler_tick_with(None, &state, now, &mut sync).await;
    let next_sync = state.sync_schedules.lock().await.accounts[account.id.as_ref()].next_sync;
    assert!(next_sync >= now + account_interval(&account));
    run_scheduler_tick_with(None, &state, next_sync, &mut sync).await;

    assert_eq!(synced, [account.id.clone(), account.id]);
    assert!(!state.automatic_sync_enabled.load(Ordering::SeqCst));
}

#[tokio::test]
async fn wake_sync_rechecks_shutdown_after_waiting_for_the_schedule_book() {
    let db = test_db();
    save_account(&db, "wake", true, true);
    let state = wake_state(db);
    let schedules = state.sync_schedules.lock().await;
    let provider_started = AtomicBool::new(false);
    let wake = run_wake_sync_with(&state, None, |_| {
        provider_started.store(true, Ordering::SeqCst);
        async { Ok(ProviderSyncOutcome::default()) }
    });
    tokio::pin!(wake);

    assert!(futures::poll!(&mut wake).is_pending());
    assert_eq!(
        state.begin_shutdown_drain(false),
        MainWindowCloseDecision::BlockNativeOperationInFlight,
    );
    assert!(!state.shutdown_draining.load(Ordering::SeqCst));

    state.shutdown_draining.store(true, Ordering::SeqCst);
    drop(schedules);
    assert!(matches!(wake.await, Err(WakeSyncError::Shutdown)));
    assert!(!provider_started.load(Ordering::SeqCst));
}

#[tokio::test]
async fn wake_sync_does_not_take_a_slot_released_after_its_deadline() {
    let syncing = AtomicBool::new(true);
    let shutdown = AtomicBool::new(false);
    let wake = wait_for_scheduler_sync_guard(&syncing, &shutdown, Duration::from_millis(5));
    tokio::pin!(wake);

    assert!(futures::poll!(&mut wake).is_pending());
    tokio::time::sleep(Duration::from_millis(20)).await;
    syncing.store(false, Ordering::SeqCst);

    assert!(matches!(wake.await, Err(WakeSyncError::SlotTimedOut)));
    assert!(!syncing.load(Ordering::SeqCst));
}

#[tokio::test]
async fn wake_sync_releases_a_slot_acquired_after_its_deadline() {
    let syncing = AtomicBool::new(true);
    let shutdown = AtomicBool::new(false);
    let before_deadline = tokio::time::Instant::now();
    let deadline = before_deadline + Duration::from_millis(5);
    let clock = Cell::new(before_deadline);

    let result = wait_for_scheduler_sync_guard_until(&syncing, &shutdown, deadline, || {
        let sampled_at = clock.replace(deadline);
        if sampled_at < deadline {
            std::thread::scope(|scope| {
                scope.spawn(|| syncing.store(false, Ordering::SeqCst));
            });
        }
        sampled_at
    })
    .await;

    assert!(matches!(result, Err(WakeSyncError::SlotTimedOut)));
    assert!(!syncing.load(Ordering::SeqCst));
}
