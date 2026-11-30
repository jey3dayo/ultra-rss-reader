use super::{
    build_mark_article_read_failure_log_fields, classify_mark_article_read_timing,
    classify_sqlite_error_code, DiagnosticRateLimiter, MarkArticleReadStage, RateLimitDecision,
    ReadDbErrorClass, ReadDiagnosticContext, ReadDiagnosticSource, LOCK_WAIT_WARN_THRESHOLD_MS,
    TOTAL_WARN_THRESHOLD_MS, TRANSACTION_WARN_THRESHOLD_MS,
};
use crate::commands::dto::ReadDiagnosticContextArg;
use std::time::{Duration, Instant};

#[test]
fn from_arg_uses_the_supplied_valid_request_id_and_source() {
    let context =
        ReadDiagnosticContext::from_arg_or_backend_generated(Some(ReadDiagnosticContextArg {
            request_id: "5b978598-36b8-4bd4-8ee4-1bf25f4773c2".to_string(),
            source: "auto".to_string(),
        }));

    assert_eq!(context.request_id, "5b978598-36b8-4bd4-8ee4-1bf25f4773c2");
    assert_eq!(context.source, ReadDiagnosticSource::Auto);
}

#[test]
fn from_arg_treats_unknown_source_strings_as_manual() {
    let context =
        ReadDiagnosticContext::from_arg_or_backend_generated(Some(ReadDiagnosticContextArg {
            request_id: "req-1".to_string(),
            source: "something-else".to_string(),
        }));

    assert_eq!(context.source, ReadDiagnosticSource::Manual);
}

#[test]
fn from_arg_falls_back_to_backend_generated_when_request_id_is_invalid() {
    let context =
        ReadDiagnosticContext::from_arg_or_backend_generated(Some(ReadDiagnosticContextArg {
            request_id: "id with spaces".to_string(),
            source: "auto".to_string(),
        }));

    assert_eq!(context.source, ReadDiagnosticSource::Manual);
    assert_ne!(context.request_id, "id with spaces");
    assert!(!context.request_id.is_empty());
}

#[test]
fn from_arg_falls_back_to_backend_generated_when_absent() {
    let context = ReadDiagnosticContext::from_arg_or_backend_generated(None);

    assert_eq!(context.source, ReadDiagnosticSource::Manual);
    assert!(!context.request_id.is_empty());
}

#[test]
fn stage_as_str_covers_all_five_stages_with_stable_names() {
    assert_eq!(MarkArticleReadStage::Lock.as_str(), "lock");
    assert_eq!(MarkArticleReadStage::UpdateRead.as_str(), "update_read");
    assert_eq!(
        MarkArticleReadStage::RecalculateCount.as_str(),
        "recalculate_count"
    );
    assert_eq!(
        MarkArticleReadStage::QueueMutation.as_str(),
        "queue_mutation"
    );
    assert_eq!(MarkArticleReadStage::Commit.as_str(), "commit");
}

#[test]
fn backend_generated_context_is_manual_and_random() {
    let a = ReadDiagnosticContext::backend_generated();
    let b = ReadDiagnosticContext::backend_generated();

    assert_eq!(a.source, ReadDiagnosticSource::Manual);
    assert_ne!(a.request_id, b.request_id);
    assert!(!a.request_id.is_empty());
}

#[test]
fn classify_sqlite_error_code_maps_known_sqlite_codes() {
    use rusqlite::ffi;

    let busy = rusqlite::Error::SqliteFailure(ffi::Error::new(ffi::SQLITE_BUSY), None);
    assert_eq!(
        classify_sqlite_error_code(busy.sqlite_error_code()),
        ReadDbErrorClass::Busy
    );

    let locked = rusqlite::Error::SqliteFailure(ffi::Error::new(ffi::SQLITE_LOCKED), None);
    assert_eq!(
        classify_sqlite_error_code(locked.sqlite_error_code()),
        ReadDbErrorClass::Locked
    );

    let constraint = rusqlite::Error::SqliteFailure(ffi::Error::new(ffi::SQLITE_CONSTRAINT), None);
    assert_eq!(
        classify_sqlite_error_code(constraint.sqlite_error_code()),
        ReadDbErrorClass::Constraint
    );

    assert_eq!(
        classify_sqlite_error_code(rusqlite::Error::QueryReturnedNoRows.sqlite_error_code()),
        ReadDbErrorClass::Other
    );
}

#[test]
fn timing_classification_uses_named_thresholds_as_the_boundary() {
    let just_under = classify_mark_article_read_timing(
        Duration::from_millis(LOCK_WAIT_WARN_THRESHOLD_MS - 1),
        Duration::from_millis(TRANSACTION_WARN_THRESHOLD_MS - 1),
    );
    assert!(!just_under.any());

    let lock_only = classify_mark_article_read_timing(
        Duration::from_millis(LOCK_WAIT_WARN_THRESHOLD_MS),
        Duration::ZERO,
    );
    assert!(lock_only.lock_wait_slow);
    assert!(!lock_only.transaction_slow);
    assert!(lock_only.any());

    let transaction_only = classify_mark_article_read_timing(
        Duration::ZERO,
        Duration::from_millis(TRANSACTION_WARN_THRESHOLD_MS),
    );
    assert!(transaction_only.transaction_slow);
    assert!(transaction_only.any());

    // The total threshold (1000ms) is larger than the sum of the lock-wait (100ms) and
    // transaction (250ms) thresholds, so any input that trips `total_slow` necessarily also
    // trips at least one of the other two flags; this only pins the boundary for `total_slow`
    // itself, not exclusivity.
    let total_only = classify_mark_article_read_timing(
        Duration::from_millis(TOTAL_WARN_THRESHOLD_MS / 2),
        Duration::from_millis(TOTAL_WARN_THRESHOLD_MS / 2),
    );
    assert!(total_only.total_slow);
    assert!(
        !classify_mark_article_read_timing(
            Duration::from_millis(TOTAL_WARN_THRESHOLD_MS / 2 - 1),
            Duration::from_millis(TOTAL_WARN_THRESHOLD_MS / 2 - 1),
        )
        .total_slow
    );
}

#[test]
fn failure_log_fields_report_lock_contention_even_when_the_transaction_fails_fast() {
    // Regression: a failure log must fold lock_wait into its timing classification. Before the
    // fix, a failed transaction only ever logged its own (short) elapsed time, so a slow lock
    // wait followed by a fast transaction failure looked like "just a fast failure" instead of
    // a lock-contention failure.
    let long_lock_wait = Duration::from_millis(LOCK_WAIT_WARN_THRESHOLD_MS + 50);
    let fast_transaction_failure = Duration::from_millis(10);

    let fields = build_mark_article_read_failure_log_fields(
        MarkArticleReadStage::QueueMutation,
        ReadDbErrorClass::Other,
        long_lock_wait,
        fast_transaction_failure,
    );

    assert!(fields.lock_wait_slow, "long lock wait must be flagged slow");
    assert!(!fields.transaction_slow);
    assert_eq!(fields.lock_wait_ms, long_lock_wait.as_millis() as u64);
    assert_eq!(
        fields.transaction_ms,
        fast_transaction_failure.as_millis() as u64
    );
    assert_eq!(
        fields.total_ms,
        (long_lock_wait + fast_transaction_failure).as_millis() as u64
    );
    assert_eq!(fields.stage, "queue_mutation");
    assert_eq!(fields.error_class, "other");
}

#[test]
fn failure_log_fields_do_not_fabricate_transaction_time_when_only_the_lock_failed() {
    // When lock acquisition itself fails, no transaction was ever attempted; transaction_ms
    // must be exactly zero, not some nonzero placeholder.
    let fields = build_mark_article_read_failure_log_fields(
        MarkArticleReadStage::Lock,
        ReadDbErrorClass::Other,
        Duration::from_millis(5),
        Duration::ZERO,
    );

    assert_eq!(fields.transaction_ms, 0);
    assert_eq!(fields.total_ms, 5);
    assert_eq!(fields.stage, "lock");
}

#[test]
fn rate_limiter_emits_first_sighting_then_suppresses_within_window() {
    let mut limiter = DiagnosticRateLimiter::new(Duration::from_millis(10_000));
    let t0 = Instant::now();

    assert_eq!(limiter.observe("commit", t0), RateLimitDecision::Emit);
    assert_eq!(
        limiter.observe("commit", t0 + Duration::from_millis(1)),
        RateLimitDecision::Suppress
    );
    assert_eq!(
        limiter.observe("commit", t0 + Duration::from_millis(9_999)),
        RateLimitDecision::Suppress
    );
}

#[test]
fn rate_limiter_reports_suppressed_count_after_the_window_elapses() {
    let mut limiter = DiagnosticRateLimiter::new(Duration::from_millis(10_000));
    let t0 = Instant::now();

    assert_eq!(limiter.observe("slow", t0), RateLimitDecision::Emit);
    assert_eq!(
        limiter.observe("slow", t0 + Duration::from_millis(1)),
        RateLimitDecision::Suppress
    );
    assert_eq!(
        limiter.observe("slow", t0 + Duration::from_millis(2)),
        RateLimitDecision::Suppress
    );
    assert_eq!(
        limiter.observe("slow", t0 + Duration::from_millis(10_000)),
        RateLimitDecision::EmitWithSuppressedCount(2)
    );
    // The window resets from the emission above.
    assert_eq!(
        limiter.observe("slow", t0 + Duration::from_millis(10_001)),
        RateLimitDecision::Suppress
    );
}

#[test]
fn rate_limiter_tracks_kinds_independently() {
    let mut limiter = DiagnosticRateLimiter::new(Duration::from_millis(10_000));
    let t0 = Instant::now();

    assert_eq!(limiter.observe("lock", t0), RateLimitDecision::Emit);
    assert_eq!(limiter.observe("commit", t0), RateLimitDecision::Emit);
    assert_eq!(
        limiter.observe("lock", t0 + Duration::from_millis(1)),
        RateLimitDecision::Suppress
    );
    assert_eq!(
        limiter.observe("commit", t0 + Duration::from_millis(1)),
        RateLimitDecision::Suppress
    );
}
