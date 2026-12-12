use crate::service::sync_scheduler::exercise_first_wake_failure_retry;

use super::run_automatic_sync;

#[tokio::test]
async fn first_wake_failure_retries_only_the_requested_account_and_skips_automatic_sync() {
    exercise_first_wake_failure_retry(async |db, syncing, automatic_sync_enabled| {
        let automatic = run_automatic_sync(db, syncing, automatic_sync_enabled)
            .await
            .unwrap();
        assert!(!automatic.synced);
    })
    .await;
}
