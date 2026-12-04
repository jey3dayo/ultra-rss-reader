use super::*;
use crate::commands::sync_commands::account_sync::{StartupCredentialPolicy, StartupSyncFlags};
use crate::infra::log_capture_test_support::{child_scenario, run_in_isolated_process};

const STARTUP_LOG_SENTINEL: &str = "startup-log-secret-sentinel";

#[tokio::test]
async fn startup_completion_log_includes_finish_callback_warning() {
    if child_scenario().is_some() {
        let db =
            Mutex::new(DbManager::new_in_memory().expect("startup log database should initialize"));
        let poison_result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = db.lock().expect("startup log database should lock");
            panic!("poison startup log database lock");
        }));
        assert!(poison_result.is_err());

        let mut repair_only_account =
            test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
        repair_only_account.username = None;
        let outcome = run_startup_sync_and_repair(
            &db,
            StartupSyncFlags {
                syncing: &AtomicBool::new(false),
                store_read_used: &AtomicBool::new(false),
            },
            None,
            Vec::new(),
            vec![repair_only_account],
            Vec::new(),
            |outcome| {
                record_startup_remote_state_repair_complete(&db, &mut outcome.sync_result);
                if let Some(warning) = outcome.sync_result.warnings.last_mut() {
                    warning.account_id = STARTUP_LOG_SENTINEL.to_string();
                    warning.account_name = STARTUP_LOG_SENTINEL.to_string();
                    warning.message = STARTUP_LOG_SENTINEL.to_string();
                    warning.detail = AccountSyncWarningDetail::StartupRepairMarkerFailed {
                        message: STARTUP_LOG_SENTINEL.to_string(),
                    };
                }
            },
        )
        .await
        .expect("repair-only startup run should finish");

        assert_eq!(outcome.sync_result.warnings.len(), 1);
        assert!(outcome.sync_result.synced);
        return;
    }

    let lines = run_in_isolated_process(
        module_path!(),
        "startup_completion_log_includes_finish_callback_warning",
        "emit",
    );
    assert_eq!(
        lines,
        [
            "event=sync-warning trigger=startup provider=freshrss warning_kind=generic warning_detail=startup_repair_marker_failed",
            "event=sync-completed trigger=startup provider=all total=1 succeeded=1 failed=0 warnings=1",
        ]
    );
    assert!(lines
        .iter()
        .all(|line| !line.contains(STARTUP_LOG_SENTINEL)));
}

#[tokio::test]
async fn run_full_sync_skips_when_already_syncing() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(true); // already syncing

    let result = run_full_sync(&db, &syncing).await;

    assert!(result.is_ok());
    let sync_result = result.unwrap();
    assert!(!sync_result.synced, "should skip when sync in progress");
}

/// The startup remote-state repair loop must be gated by the same `syncing`
/// guard as manual/scheduler syncs, checked *before* the repair loop starts
/// (not only around the later `run_sync_for_accounts_*` call). See
/// `.claude/rules/remote-state-reconciliation.md`.
#[tokio::test]
async fn run_startup_sync_and_repair_skips_repair_when_sync_already_in_progress() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    // Simulate a manual/scheduler sync already holding the guard.
    let syncing = AtomicBool::new(true);
    let repair_only_account =
        test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
    let warnings = vec![AccountSyncWarning {
        account_id: "local-account".to_string(),
        account_name: "Local".to_string(),
        kind: AccountSyncWarningKind::Generic,
        message: "warn".to_string(),
        retry_at: None,
        retry_in_seconds: None,
        detail: AccountSyncWarningDetail::LocalAccountSyncOperationFailed {
            operation: "import".to_string(),
            message: "warn".to_string(),
        },
    }];

    let outcome = run_startup_sync_and_repair(
        &db,
        StartupSyncFlags {
            syncing: &syncing,
            store_read_used: &AtomicBool::new(false),
        },
        None,
        Vec::new(),
        vec![repair_only_account],
        warnings.clone(),
        |_| {},
    )
    .await
    .expect("startup sync/repair helper should not error when guard is contended");

    assert!(
        !outcome.sync_result.synced,
        "startup repair should not run while another sync holds the guard"
    );
    assert_eq!(outcome.sync_result.total, 0);
    assert_eq!(outcome.sync_result.succeeded, 0);
    assert!(
        outcome.sync_result.failed.is_empty(),
        "repair loop must not have executed at all: {:?}",
        outcome.sync_result.failed
    );
    assert!(
        outcome.repaired_account_ids.is_empty(),
        "no account should be reported as repaired when the guard was contended"
    );
    assert_eq!(
        outcome.sync_result.warnings.len(),
        warnings.len(),
        "local import warnings should still be surfaced on the skipped path"
    );
    assert!(
        syncing.load(Ordering::SeqCst),
        "the other sync's guard must remain held; the skipped startup path must not touch it"
    );
}

#[tokio::test]
async fn run_startup_sync_and_repair_holds_guard_during_repair_and_releases_after() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);
    let mut repair_only_account =
        test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
    // No username: `repair_greader_remote_state` returns `Ok(())` without
    // any network/keyring call, keeping this test hermetic while still
    // exercising the guarded repair path end to end.
    repair_only_account.username = None;

    let outcome = run_startup_sync_and_repair(
        &db,
        StartupSyncFlags {
            syncing: &syncing,
            store_read_used: &AtomicBool::new(false),
        },
        None,
        Vec::new(),
        vec![repair_only_account.clone()],
        Vec::new(),
        |_| {},
    )
    .await
    .expect("repair-only startup pass should succeed");

    assert_eq!(
        outcome.repaired_account_ids,
        vec![repair_only_account.id.as_ref().to_string()]
    );
    assert!(outcome.sync_result.synced);
    assert_eq!(outcome.sync_result.total, 1);
    assert_eq!(outcome.sync_result.succeeded, 1);
    assert!(
        !syncing.load(Ordering::SeqCst),
        "guard must be released after the startup repair completes"
    );
}

#[tokio::test]
async fn sync_account_returns_error_when_freshrss_server_url_is_missing() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let mut account =
        test_sync_command_account("missing-server-url", ProviderKind::FreshRss, false);
    account.server_url = None;

    let error = sync_account(&db, &account)
        .await
        .expect_err("missing FreshRSS server URL should fail sync");

    assert!(matches!(
        error,
        crate::commands::dto::AppError::UserVisible { message }
            if message == "FreshRSS server URL is required"
    ));
}

#[tokio::test]
async fn startup_repair_reports_missing_freshrss_server_url_as_failure() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);
    let mut account =
        test_sync_command_account("missing-server-url-repair", ProviderKind::FreshRss, false);
    account.server_url = None;

    let outcome = run_startup_sync_and_repair(
        &db,
        StartupSyncFlags {
            syncing: &syncing,
            store_read_used: &AtomicBool::new(false),
        },
        None,
        Vec::new(),
        vec![account],
        Vec::new(),
        |_| {},
    )
    .await
    .expect("missing server URL should be reported in the repair result");

    assert!(outcome.repaired_account_ids.is_empty());
    assert_eq!(outcome.sync_result.failed.len(), 1);
    assert_eq!(
        outcome.sync_result.failed[0].message,
        "FreshRSS server URL is required"
    );
    assert!(!syncing.load(Ordering::SeqCst));
}

#[tokio::test]
async fn run_full_sync_skips_while_database_maintenance_is_reserved() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);
    let _maintenance_guard =
        start_database_maintenance(&syncing).expect("maintenance should reserve sync guard");

    let result = run_full_sync(&db, &syncing)
        .await
        .expect("sync should skip instead of failing");

    assert!(!result.synced);
    assert_eq!(result.total, 0);
}

#[tokio::test]
async fn run_full_sync_resets_flag_after_completion() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);

    let result = run_full_sync(&db, &syncing).await;

    assert!(result.is_ok());
    assert!(
        !syncing.load(Ordering::SeqCst),
        "syncing flag should be reset after sync"
    );
}

#[tokio::test]
async fn run_full_sync_returns_sync_result() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);

    let result = run_full_sync(&db, &syncing).await.unwrap();

    assert!(result.synced);
    assert_eq!(result.total, 0); // no accounts in empty DB
    assert_eq!(result.succeeded, 0);
    assert!(result.failed.is_empty());
    assert!(result.warnings.is_empty());
}

#[tokio::test]
async fn run_full_sync_quarantines_invalid_account_rows_like_account_list() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);

    {
        let db_guard = db.lock().unwrap();
        db_guard
            .writer()
            .execute(
                "INSERT INTO accounts (id, kind, name) VALUES (?1, ?2, ?3)",
                rusqlite::params!["invalid-provider-account", "InvalidProvider", "Invalid"],
            )
            .unwrap();
    }

    let result = run_full_sync(&db, &syncing)
        .await
        .expect("invalid account rows should be quarantined from sync");

    assert!(result.synced);
    assert_eq!(result.total, 0);
    assert_eq!(result.succeeded, 0);
    assert!(result.failed.is_empty());
    assert!(result.warnings.is_empty());
}

#[tokio::test]
async fn run_full_sync_excludes_sync_disabled_accounts() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);

    {
        let db_guard = db.lock().unwrap();
        db_guard
            .writer()
            .execute(
                "INSERT INTO accounts (id, kind, name) VALUES (?1, ?2, ?3)",
                rusqlite::params!["enabled-account", "Local", "Enabled"],
            )
            .unwrap();
        db_guard
            .writer()
            .execute(
                "INSERT INTO accounts (id, kind, name, sync_enabled) VALUES (?1, ?2, ?3, 0)",
                rusqlite::params!["disabled-account", "Local", "Disabled"],
            )
            .unwrap();
    }

    let result = run_full_sync(&db, &syncing)
        .await
        .expect("full sync should run");

    assert_eq!(result.total, 1);
    assert!(result
        .failed
        .iter()
        .all(|failure| failure.account_id != "disabled-account"));
}

fn startup_selector_account(
    id: &str,
    kind: ProviderKind,
    sync_on_startup: bool,
    sync_enabled: bool,
) -> Account {
    Account {
        id: AccountId(id.to_string()),
        kind,
        name: id.to_string(),
        server_url: None,
        username: None,
        sync_interval_secs: 3600,
        sync_on_startup,
        sync_on_wake: false,
        sync_enabled,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    }
}

#[test]
fn select_startup_sync_accounts_excludes_sync_disabled_accounts() {
    let accounts = vec![
        startup_selector_account("startup-on", ProviderKind::FreshRss, true, true),
        startup_selector_account("startup-off", ProviderKind::FreshRss, false, true),
        startup_selector_account("disabled", ProviderKind::FreshRss, true, false),
    ];

    let selected = select_startup_sync_accounts(&accounts);

    assert_eq!(selected.len(), 1);
    assert_eq!(selected[0].id.as_ref(), "startup-on");
}

#[test]
fn select_startup_repair_only_accounts_excludes_sync_disabled_accounts() {
    let accounts = vec![
        startup_selector_account("repair-target", ProviderKind::FreshRss, false, true),
        startup_selector_account("startup-on", ProviderKind::FreshRss, true, true),
        startup_selector_account("disabled", ProviderKind::FreshRss, false, false),
        startup_selector_account("local", ProviderKind::Local, false, true),
    ];

    let selected = select_startup_repair_only_accounts(&accounts);

    assert_eq!(selected.len(), 1);
    assert_eq!(selected[0].id.as_ref(), "repair-target");
}
#[test]
fn prioritize_startup_sync_accounts_moves_preferred_account_to_the_front() {
    let account_a = Account {
        id: AccountId("acc-1".to_string()),
        kind: ProviderKind::Local,
        name: "Local".to_string(),
        server_url: None,
        username: None,
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    };
    let account_b = Account {
        id: AccountId("acc-2".to_string()),
        kind: ProviderKind::FreshRss,
        name: "FreshRSS".to_string(),
        server_url: Some("https://example.com".to_string()),
        username: Some("user".to_string()),
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    };

    let prioritized =
        prioritize_startup_sync_accounts(vec![account_a.clone(), account_b.clone()], Some("acc-2"));

    assert_eq!(
        prioritized
            .iter()
            .map(|account| account.id.as_ref())
            .collect::<Vec<_>>(),
        vec!["acc-2", "acc-1"]
    );
}

#[test]
fn prioritize_startup_sync_accounts_keeps_original_order_when_preferred_account_is_missing() {
    let account_a = Account {
        id: AccountId("acc-1".to_string()),
        kind: ProviderKind::Local,
        name: "Local".to_string(),
        server_url: None,
        username: None,
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    };
    let account_b = Account {
        id: AccountId("acc-2".to_string()),
        kind: ProviderKind::FreshRss,
        name: "FreshRSS".to_string(),
        server_url: Some("https://example.com".to_string()),
        username: Some("user".to_string()),
        sync_interval_secs: 3600,
        sync_on_startup: true,
        sync_on_wake: false,
        sync_enabled: true,
        keep_read_items_days: 30,
        connection_verification_status: ConnectionVerificationStatus::Unverified,
        connection_verified_at: None,
        connection_verification_error: None,
    };

    let prioritized = prioritize_startup_sync_accounts(
        vec![account_a.clone(), account_b.clone()],
        Some("acc-missing"),
    );

    assert_eq!(
        prioritized
            .iter()
            .map(|account| account.id.as_ref())
            .collect::<Vec<_>>(),
        vec!["acc-1", "acc-2"]
    );
}
fn sync_result_with_failed_ids(failed_ids: &[&str]) -> SyncResult {
    SyncResult {
        synced: true,
        total: failed_ids.len(),
        succeeded: 0,
        failed: failed_ids
            .iter()
            .map(|id| AccountSyncError {
                account_id: id.to_string(),
                account_name: id.to_string(),
                action_owner: None,
                message: "failed".to_string(),
            })
            .collect(),
        warnings: Vec::new(),
    }
}

#[test]
fn startup_remote_state_repair_complete_allows_repair_only_success_with_normal_sync_failure() {
    let startup_account = test_sync_command_account("startup-fresh", ProviderKind::FreshRss, true);
    let repair_only_account =
        test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
    let sync_result = sync_result_with_failed_ids(&["startup-fresh"]);

    assert!(startup_remote_state_repair_succeeded(
        &[startup_account],
        &[repair_only_account],
        &["repair-only-fresh".to_string()],
        &sync_result,
    ));
}

#[test]
fn startup_remote_state_repair_complete_allows_repair_only_success_with_mixed_provider_failure() {
    let startup_account = test_sync_command_account("startup-local", ProviderKind::Local, true);
    let repair_only_account =
        test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
    let sync_result = sync_result_with_failed_ids(&["startup-local"]);

    assert!(startup_remote_state_repair_succeeded(
        &[startup_account],
        &[repair_only_account],
        &["repair-only-fresh".to_string()],
        &sync_result,
    ));
}

#[test]
fn startup_remote_state_repair_complete_allows_startup_freshrss_success_with_local_failure() {
    let startup_fresh = test_sync_command_account("startup-fresh", ProviderKind::FreshRss, true);
    let startup_local = test_sync_command_account("startup-local", ProviderKind::Local, true);
    let sync_result = sync_result_with_failed_ids(&["startup-local"]);

    assert!(startup_remote_state_repair_succeeded(
        &[startup_fresh, startup_local],
        &[],
        &[],
        &sync_result,
    ));
}

#[tokio::test]
async fn startup_remote_state_repair_is_not_complete_when_the_sync_guard_was_contended() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(true);
    let startup_account = test_sync_command_account("startup-fresh", ProviderKind::FreshRss, true);

    let outcome = run_startup_sync_and_repair(
        &db,
        StartupSyncFlags {
            syncing: &syncing,
            store_read_used: &AtomicBool::new(false),
        },
        None,
        vec![startup_account.clone()],
        Vec::new(),
        Vec::new(),
        |_| {},
    )
    .await
    .unwrap();

    assert!(!startup_remote_state_repair_succeeded(
        &[startup_account],
        &[],
        &outcome.repaired_account_ids,
        &outcome.sync_result,
    ));
}

#[test]
fn startup_remote_state_repair_complete_requires_repair_only_success() {
    let repair_only_account =
        test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
    let sync_result = sync_result_with_failed_ids(&[]);

    assert!(!startup_remote_state_repair_succeeded(
        &[],
        &[repair_only_account],
        &[],
        &sync_result,
    ));
}

#[test]
fn startup_remote_state_repair_marker_failure_is_reported_as_result_warning() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let mut result = SyncResult {
        synced: true,
        total: 1,
        succeeded: 1,
        failed: Vec::new(),
        warnings: Vec::new(),
    };

    let poison_result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _guard = db.lock().unwrap();
        panic!("poison startup repair marker db lock");
    }));
    assert!(poison_result.is_err());

    record_startup_remote_state_repair_complete(&db, &mut result);

    assert!(result.synced);
    assert_eq!(result.succeeded, 1);
    assert!(result.failed.is_empty());
    assert_eq!(result.warnings.len(), 1);
    assert_eq!(result.warnings[0].account_id, "startup");
    assert_eq!(result.warnings[0].account_name, "Startup sync");
    assert_eq!(
        result.warnings[0].kind,
        crate::commands::dto::AccountSyncWarningKind::Generic
    );
    assert!(result.warnings[0]
        .message
        .contains("completion marker could not be saved"));
    assert!(matches!(
        &result.warnings[0].detail,
        AccountSyncWarningDetail::StartupRepairMarkerFailed { message }
            if result.warnings[0].message.contains(message.as_str())
    ));
}

#[test]
fn startup_sync_enables_automatic_sync_after_any_startup_run_even_with_repair_only_failure() {
    let startup_account = test_sync_command_account("startup-local", ProviderKind::Local, true);
    let repair_only_account =
        test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
    let result = SyncResult {
        synced: true,
        total: 2,
        succeeded: 1,
        failed: vec![AccountSyncError {
            account_id: "repair-only-fresh".to_string(),
            account_name: "repair-only-fresh".to_string(),
            action_owner: None,
            message: "repair failed".to_string(),
        }],
        warnings: Vec::new(),
    };

    assert!(should_enable_automatic_sync_after_startup(
        &result,
        &[startup_account],
        &[repair_only_account],
    ));
}

#[test]
fn startup_sync_keeps_automatic_sync_disabled_for_repair_only_run() {
    let repair_only_account =
        test_sync_command_account("repair-only-fresh", ProviderKind::FreshRss, false);
    let result = SyncResult {
        synced: true,
        total: 1,
        succeeded: 1,
        failed: Vec::new(),
        warnings: Vec::new(),
    };

    assert!(!should_enable_automatic_sync_after_startup(
        &result,
        &[],
        &[repair_only_account],
    ));
}

#[test]
fn map_account_sync_status_includes_last_success_at() {
    let account_id = AccountId::new();
    let status = map_account_sync_status(Some(SyncState {
        account_id,
        scope_key: SyncStateScopeKey::scheduler().as_string(),
        timestamp_usec: None,
        continuation: None,
        etag: None,
        last_modified: None,
        last_success_at: Some("2026-04-16T12:34:00Z".to_string()),
        last_error: Some("old error".to_string()),
        error_count: 2,
        next_retry_at: Some("2026-04-16T12:40:00Z".to_string()),
    }));

    assert_eq!(
        status.last_success_at.as_deref(),
        Some("2026-04-16T12:34:00Z")
    );
    assert_eq!(status.last_error.as_deref(), Some("old error"));
    assert_eq!(status.error_count, 2);
    assert_eq!(
        status.next_retry_at.as_deref(),
        Some("2026-04-16T12:40:00Z")
    );
}

#[test]
fn map_account_sync_status_reports_not_waiting_for_credential_access() {
    let status = map_account_sync_status(None);
    assert!(!status.waiting_for_credential_access);

    let json = serde_json::to_string(&status).expect("DTO should serialize");
    assert!(json.contains(r#""waiting_for_credential_access":false"#));
}

fn startup_policy_after(used: &AtomicBool, accounts: &[Account]) -> StartupCredentialPolicy {
    crate::commands::sync_commands::account_sync::startup_credential_policy(used, accounts)
}

#[test]
fn only_the_first_startup_batch_with_accounts_reads_the_credential_store() {
    let used = AtomicBool::new(false);
    let accounts = [test_sync_command_account(
        "startup-once",
        ProviderKind::FreshRss,
        true,
    )];

    assert_eq!(
        startup_policy_after(&used, &accounts),
        StartupCredentialPolicy::ReadStore
    );
    assert_eq!(
        startup_policy_after(&used, &accounts),
        StartupCredentialPolicy::Background
    );
    assert_eq!(
        startup_policy_after(&used, &accounts),
        StartupCredentialPolicy::Background
    );
}

#[test]
fn a_startup_run_without_accounts_to_sync_leaves_the_credential_store_read_unused() {
    let used = AtomicBool::new(false);

    assert_eq!(
        startup_policy_after(&used, &[]),
        StartupCredentialPolicy::Background
    );
    assert!(!used.load(Ordering::SeqCst));
    assert_eq!(
        startup_policy_after(
            &used,
            &[test_sync_command_account(
                "startup-later",
                ProviderKind::FreshRss,
                true
            )]
        ),
        StartupCredentialPolicy::ReadStore
    );
}

#[tokio::test]
async fn a_contended_startup_run_leaves_the_credential_store_read_unused() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let used = AtomicBool::new(false);

    run_startup_sync_and_repair(
        &db,
        StartupSyncFlags {
            syncing: &AtomicBool::new(true),
            store_read_used: &used,
        },
        None,
        vec![test_sync_command_account(
            "startup-contended",
            ProviderKind::FreshRss,
            true,
        )],
        Vec::new(),
        Vec::new(),
        |_| {},
    )
    .await
    .unwrap();

    assert!(!used.load(Ordering::SeqCst));
}

#[tokio::test]
async fn a_repair_only_startup_run_leaves_the_credential_store_read_unused() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let used = AtomicBool::new(false);
    let mut repair_only =
        test_sync_command_account("startup-repair-only-unused", ProviderKind::FreshRss, false);
    repair_only.username = None;

    run_startup_sync_and_repair(
        &db,
        StartupSyncFlags {
            syncing: &AtomicBool::new(false),
            store_read_used: &used,
        },
        None,
        Vec::new(),
        vec![repair_only],
        Vec::new(),
        |_| {},
    )
    .await
    .unwrap();

    assert!(!used.load(Ordering::SeqCst));
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn startup_repair_only_accounts_stay_background_and_report_needs_authorization() {
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let repair_only = test_sync_command_account(
        "startup-repair-only-background",
        ProviderKind::FreshRss,
        false,
    );
    crate::infra::keyring_store::session_cache::invalidate(repair_only.id.as_ref()).unwrap();

    let outcome = run_startup_sync_and_repair(
        &db,
        StartupSyncFlags {
            syncing: &AtomicBool::new(false),
            store_read_used: &AtomicBool::new(false),
        },
        None,
        Vec::new(),
        vec![repair_only],
        Vec::new(),
        |_| {},
    )
    .await
    .unwrap();

    assert!(outcome.repaired_account_ids.is_empty());
    assert_eq!(outcome.sync_result.failed.len(), 1);
    assert!(outcome.sync_result.failed[0]
        .message
        .contains(crate::infra::keyring_store::NEEDS_AUTH));
}

/// The Cloudflare Access read is the first credential store read of an Interactive attempt, so
/// stubbing it to fail proves the store path was taken without touching the real Keychain.
#[cfg(target_os = "macos")]
#[tokio::test]
async fn startup_sync_reads_the_credential_store_once_then_stays_background() {
    use crate::infra::keyring_store::cloudflare_access::{
        test_support::SyncAccessGuard, AccessStoreError,
    };
    use crate::infra::keyring_store::session_cache::invalidate;
    use crate::infra::keyring_store::{uses_dev_credential_store, NEEDS_AUTH};

    assert!(
        !uses_dev_credential_store(),
        "needs the Keychain lease path"
    );
    let account =
        test_sync_command_account("startup-store-read-once", ProviderKind::FreshRss, true);
    invalidate(account.id.as_ref()).unwrap();
    let _store_read = SyncAccessGuard::new(account.id.as_ref(), Err(AccessStoreError::Unavailable));
    let db = Mutex::new(DbManager::new_in_memory().unwrap());
    let syncing = AtomicBool::new(false);
    let used = AtomicBool::new(false);

    let mut failure_messages = Vec::new();
    for _ in 0..2 {
        let outcome = run_startup_sync_and_repair(
            &db,
            StartupSyncFlags {
                syncing: &syncing,
                store_read_used: &used,
            },
            None,
            vec![account.clone()],
            Vec::new(),
            Vec::new(),
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(outcome.sync_result.failed.len(), 1);
        failure_messages.push(outcome.sync_result.failed[0].message.clone());
    }

    assert!(used.load(Ordering::SeqCst));
    assert!(
        failure_messages[0].contains("OS keyring is unavailable")
            && !failure_messages[0].contains(NEEDS_AUTH),
        "the first startup sync should have tried the credential store: {}",
        failure_messages[0]
    );
    assert!(
        failure_messages[1].contains(NEEDS_AUTH),
        "later startup syncs stay Background: {}",
        failure_messages[1]
    );
}
