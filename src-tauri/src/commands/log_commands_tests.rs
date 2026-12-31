use std::path::Path;

use super::{
    append_notification_history_entry, build_notification_history_entry,
    clear_notification_history_file, diagnostics_size_policy, ensure_log_dir,
    log_dir_error_message, log_dir_opener_app_arg, log_dir_opener_arg, log_dir_privacy_checklist,
    normalize_notification_history_context, read_diagnostics_batch_is_valid,
    read_notification_history_entries, record_read_diagnostics_batch, reserve_diagnostics_budget,
    rotate_notification_history_lines, ReadDiagnosticsBatchSizeCalc,
};
use crate::commands::dto::{
    NotificationHistorySeverity, ReadDiagnosticEventArg, ReadDiagnosticOutcomeArg,
    NOTIFICATION_HISTORY_LIST_MAX_ENTRIES, NOTIFICATION_HISTORY_MAX_BYTES,
};
use crate::tests::collapse_whitespace;
use std::sync::atomic::AtomicU64;

fn assert_user_visible_recovery_message(result: Result<(), crate::commands::dto::AppError>) {
    match result {
        Err(crate::commands::dto::AppError::UserVisible { message }) => {
            assert_eq!(message, "Check OS permissions and try again.");
        }
        other => panic!("expected user-visible error, got {other:?}"),
    }
}

#[test]
fn log_dir_errors_keep_only_recovery_copy() {
    for action in ["resolve", "create", "open"] {
        let message = log_dir_error_message(action, "permission denied");

        assert_eq!(message, "Check OS permissions and try again.");
        assert!(!message.contains("Failed to open log directory"));
        assert!(!message.contains("permission denied"));
        assert!(!message.contains("debug trace"));
        assert!(!message.contains("raw-key"));
        assert!(!message.contains("browser-geometry"));
        assert!(!message.contains("sync-error"));
    }
}

#[test]
fn log_dir_privacy_checklist_covers_sensitive_diagnostics() {
    let checklist = log_dir_privacy_checklist().join("\n");

    assert!(checklist.contains("app.log excerpt"));
    assert!(checklist.contains("account names"));
    assert!(checklist.contains("feed URLs"));
    assert!(checklist.contains("article URLs"));
    assert!(checklist.contains("local user paths"));
    assert!(checklist.contains("stale support/debug logs"));
    assert!(checklist.contains("support dumps"));
    assert!(checklist.contains("private, unencrypted"));
    assert!(checklist.contains("backup database files"));
    assert!(checklist.contains("OPML exports"));
    assert!(checklist.contains("subscription lists"));
}

#[test]
fn diagnostics_storage_boundary_contract_matches_support_docs() {
    let policy = diagnostics_size_policy();
    let incident_runbook = collapse_whitespace(include_str!("../../../docs/incident-runbook.md"));
    let privacy_doc = collapse_whitespace(include_str!("../../../docs/feed-content-privacy.md"));

    assert_eq!(policy.total_log_cap_bytes, 35_000_000);
    assert_eq!(policy.per_log_file_cap_bytes, 5_000_000);
    assert_eq!(policy.retention_days, 7);
    assert_eq!(policy.diagnostics_event_cap_bytes, 16 * 1024);
    assert_eq!(policy.diagnostics_ring_buffer_cap_bytes, 256 * 1024);
    assert_eq!(
        policy.emergency_truncation_marker,
        "[ultra-rss-reader:diagnostics-truncated]"
    );
    assert_eq!(
        policy.copy_failure_fallback,
        "Share a manually redacted app.log excerpt instead."
    );

    for required in [
        "35 MB",
        "5 MB",
        "7 days",
        "16 KiB",
        "256 KiB",
        "[ultra-rss-reader:diagnostics-truncated]",
        "manually redacted app.log excerpt",
        "over 2048 user-visible characters",
        "over 8192 UTF-8 bytes",
        "Newlines, carriage returns, tabs, and NUL/control characters are rejected",
        "Clipboard permission denial",
        "Browser storage quota exhaustion",
        "Preferences, sidebar expanded-folder state, command history, and debug diagnostics",
    ] {
        assert!(
            incident_runbook.contains(required) || privacy_doc.contains(required),
            "missing diagnostics size policy text: {required}"
        );
    }
}

#[test]
fn support_privacy_decisions_match_docs_contract() {
    let docs = [
        include_str!("../../../docs/incident-runbook.md"),
        include_str!("../../../docs/feed-content-privacy.md"),
    ]
    .join("\n")
    .split_whitespace()
    .collect::<Vec<_>>()
    .join(" ");

    for required in [
        "must not include a stable app or environment fingerprint by default",
        "explicit user consent and a redaction preview",
        "support dump generation must fail closed",
        "stale support/debug logs and support dumps",
        "Tooltips and `title` attributes must not reveal credentials, tokens, cookies, full local paths, or full private URLs",
        "do not save feed parser response samples in support-safe diagnostics",
        "Support-safe diagnostics may record only parse failure class",
        "must not persist raw response prefixes",
        "user-opt-in export after the support dump consent and redaction preview flow",
    ] {
        assert!(
            docs.contains(required),
            "missing support privacy contract text: {required}"
        );
    }
}

#[test]
fn log_dir_opener_arg_uses_exact_utf8_path_without_arguments() {
    let dir = Path::new("/tmp/Ultra RSS Reader Logs");

    assert_eq!(
        log_dir_opener_arg(dir).unwrap(),
        "/tmp/Ultra RSS Reader Logs"
    );
    assert_eq!(log_dir_opener_app_arg(), None);
}

#[cfg(unix)]
#[test]
fn log_dir_opener_arg_rejects_non_utf8_paths_instead_of_lossy_conversion() {
    use std::ffi::OsString;
    use std::os::unix::ffi::OsStringExt;
    use std::path::PathBuf;

    let path = PathBuf::from(OsString::from_vec(b"/tmp/ultra-rss-\xFF-logs".to_vec()));
    let result = log_dir_opener_arg(&path);

    match result {
        Err(crate::commands::dto::AppError::UserVisible { message }) => {
            assert_eq!(message, "Check OS permissions and try again.");
        }
        other => panic!("expected user-visible error, got {other:?}"),
    }
}

#[test]
fn ensure_log_dir_allows_existing_directory() {
    let temp_dir = tempfile::tempdir().unwrap();
    let log_dir = temp_dir.path().join("logs");

    ensure_log_dir(&log_dir).unwrap();
    ensure_log_dir(&log_dir).unwrap();

    assert!(log_dir.is_dir());
}

#[test]
fn ensure_log_dir_rejects_file_collision() {
    let temp_dir = tempfile::tempdir().unwrap();
    let log_dir = temp_dir.path().join("logs");
    std::fs::write(&log_dir, b"not a directory").unwrap();

    assert_user_visible_recovery_message(ensure_log_dir(&log_dir));
    assert!(log_dir.is_file());
}

#[cfg(unix)]
#[test]
fn ensure_log_dir_allows_symlink_to_existing_directory() {
    let temp_dir = tempfile::tempdir().unwrap();
    let target_dir = temp_dir.path().join("actual-logs");
    let log_dir = temp_dir.path().join("logs-link");
    std::fs::create_dir(&target_dir).unwrap();
    std::os::unix::fs::symlink(&target_dir, &log_dir).unwrap();

    ensure_log_dir(&log_dir).unwrap();

    assert!(log_dir.is_dir());
}

#[cfg(unix)]
#[test]
fn ensure_log_dir_rejects_symlink_to_file_collision() {
    let temp_dir = tempfile::tempdir().unwrap();
    let target_file = temp_dir.path().join("actual-log-file");
    let log_dir = temp_dir.path().join("logs-link");
    std::fs::write(&target_file, b"not a directory").unwrap();
    std::os::unix::fs::symlink(&target_file, &log_dir).unwrap();

    assert_user_visible_recovery_message(ensure_log_dir(&log_dir));
    assert!(log_dir.is_file());
}

fn scheduled_event(request_id: &str) -> ReadDiagnosticEventArg {
    ReadDiagnosticEventArg::Scheduled {
        request_id: request_id.to_string(),
        generation: 1,
        delay_ms: 300,
    }
}

#[test]
fn read_diagnostics_batch_is_valid_rejects_empty_batches_with_no_dropped_count() {
    assert!(!read_diagnostics_batch_is_valid(&[], 0, 0));
}

#[test]
fn read_diagnostics_batch_is_valid_accepts_empty_events_when_dropped_count_is_positive() {
    // A batch that carries only a suppressed-count report (every recent event was itself
    // dropped locally) must still be accepted so the count reaches app.log.
    assert!(read_diagnostics_batch_is_valid(&[], 3, 1));
}

#[test]
fn read_diagnostics_batch_is_valid_rejects_more_than_the_max_event_count() {
    let events: Vec<_> = (0..65).map(|_| scheduled_event("req-1")).collect();
    assert!(!read_diagnostics_batch_is_valid(&events, 0, 1));
}

#[test]
fn read_diagnostics_batch_is_valid_accepts_exactly_the_max_event_count() {
    let events: Vec<_> = (0..64).map(|_| scheduled_event("req-1")).collect();
    assert!(read_diagnostics_batch_is_valid(&events, 0, 1));
}

#[test]
fn read_diagnostics_batch_is_valid_rejects_oversized_serialized_batches() {
    let events = vec![scheduled_event("req-1")];
    assert!(!read_diagnostics_batch_is_valid(&events, 0, 16 * 1024 + 1));
    assert!(read_diagnostics_batch_is_valid(&events, 0, 16 * 1024));
}

#[test]
fn read_diagnostics_batch_is_valid_rejects_an_invalid_request_id() {
    let events = vec![scheduled_event("id with spaces")];
    assert!(!read_diagnostics_batch_is_valid(&events, 0, 1));
}

#[test]
fn reserve_diagnostics_budget_accepts_until_the_cap_then_rejects() {
    let budget = AtomicU64::new(0);
    assert!(reserve_diagnostics_budget(&budget, 100, 40));
    assert!(reserve_diagnostics_budget(&budget, 100, 40));
    // 80 + 40 = 120 > 100: rejected, and the counter must not have moved.
    assert!(!reserve_diagnostics_budget(&budget, 100, 40));
    assert!(reserve_diagnostics_budget(&budget, 100, 20));
}

#[test]
fn reserve_diagnostics_budget_rejects_a_single_batch_larger_than_the_cap() {
    let budget = AtomicU64::new(0);
    assert!(!reserve_diagnostics_budget(&budget, 100, 101));
    // The cap itself is inclusive.
    assert!(reserve_diagnostics_budget(&budget, 100, 100));
}

#[test]
fn record_read_diagnostics_batch_rejects_an_empty_batch_without_logging() {
    let result = record_read_diagnostics_batch(vec![], 0);
    assert_user_visible_recovery_message_with(result, "Diagnostics batch rejected.");
}

#[test]
fn record_read_diagnostics_batch_rejects_an_invalid_request_id() {
    let result =
        record_read_diagnostics_batch(vec![scheduled_event("bad id; drop table articles")], 0);
    assert_user_visible_recovery_message_with(result, "Diagnostics batch rejected.");
}

#[test]
fn record_read_diagnostics_batch_accepts_a_small_valid_batch() {
    let result = record_read_diagnostics_batch(
        vec![scheduled_event("5b978598-36b8-4bd4-8ee4-1bf25f4773c2")],
        0,
    );
    assert!(result.is_ok());
}

#[test]
fn record_read_diagnostics_batch_accepts_an_empty_events_batch_carrying_only_a_dropped_count() {
    let result = record_read_diagnostics_batch(vec![], 5);
    assert!(result.is_ok());
}

#[test]
fn read_diagnostics_batch_size_calc_counts_the_dropped_count_field_itself() {
    // The size check must measure events + dropped_count together, the same shape the
    // command actually serializes, so a large dropped_count cannot silently ride along
    // uncounted.
    let events = vec![scheduled_event("req-1")];
    let without_drops = serde_json::to_vec(&ReadDiagnosticsBatchSizeCalc {
        events: &events,
        dropped_count: 0,
    })
    .unwrap();
    let with_drops = serde_json::to_vec(&ReadDiagnosticsBatchSizeCalc {
        events: &events,
        dropped_count: 4_000_000_000,
    })
    .unwrap();
    assert!(with_drops.len() > without_drops.len());
}

/// Canonical wire fixture shared with the frontend's
/// `read-state-diagnostics-batch-parity.node.test.ts`. `expectedBytes` in the fixture was
/// computed independently with Python's `json.dumps`, not with `ReadDiagnosticsBatchSizeCalc`
/// itself, so this test actually pins the `#[serde(rename_all = "camelCase")]` envelope
/// rename: reverting that attribute changes `serialized.len()` away from the fixture's fixed
/// number instead of trivially matching it.
const BATCH_PARITY_FIXTURE: &str =
    include_str!("../../../tests/fixtures/read-diagnostics/batch-parity.json");

#[test]
fn read_diagnostics_batch_size_calc_matches_the_canonical_wire_fixture_byte_counts() {
    let fixture: serde_json::Value =
        serde_json::from_str(BATCH_PARITY_FIXTURE).expect("fixture should be valid JSON");
    let cases = fixture["cases"]
        .as_array()
        .expect("fixture should have a cases array");
    assert!(!cases.is_empty(), "fixture should carry at least one case");

    for case in cases {
        let name = case["name"].as_str().expect("case should have a name");
        let wire = &case["wire"];
        let events: Vec<ReadDiagnosticEventArg> = serde_json::from_value(wire["events"].clone())
            .unwrap_or_else(|e| panic!("case {name}: events should deserialize: {e}"));
        let dropped_count = wire["droppedCount"]
            .as_u64()
            .unwrap_or_else(|| panic!("case {name}: droppedCount should be a u64"))
            as u32;
        let expected_bytes = case["expectedBytes"]
            .as_u64()
            .unwrap_or_else(|| panic!("case {name}: expectedBytes should be a u64"))
            as usize;

        let serialized = serde_json::to_vec(&ReadDiagnosticsBatchSizeCalc {
            events: &events,
            dropped_count,
        })
        .unwrap_or_else(|e| panic!("case {name}: batch should serialize: {e}"));

        assert_eq!(
            serialized.len(),
            expected_bytes,
            "case {name}: serialized byte count should match the independently-computed fixture value"
        );
    }
}

/// Documents a known, pre-existing asymmetry that is out of scope for the envelope-key-rename
/// fix above: the frontend's wire envelope omits `errorClass` entirely when it is `undefined`
/// (see `errorClass` in `recordAutoMarkSettled`, `read-state-diagnostics.ts`), but
/// `ReadDiagnosticEventArg::Settled.error_class` has no `skip_serializing_if`, so re-serializing
/// a deserialized `None` always re-emits an explicit `"errorClass":null`. The two sides'
/// measured byte counts for this specific shape are not expected to match, unlike the fixture
/// cases above where the key is present (as a value or as an explicit `null`) on both sides.
#[test]
fn read_diagnostics_batch_size_calc_reserializes_a_missing_error_class_as_explicit_null() {
    let settled_without_error_class = ReadDiagnosticEventArg::Settled {
        request_id: "88888888-8888-4888-8888-888888888888".to_string(),
        generation: 1,
        outcome: ReadDiagnosticOutcomeArg::Success,
        duration_ms: 10,
        saturated: false,
        error_class: None,
        stale_owner: false,
    };
    let events = vec![settled_without_error_class];

    let serialized = serde_json::to_vec(&ReadDiagnosticsBatchSizeCalc {
        events: &events,
        dropped_count: 0,
    })
    .unwrap();
    let as_text = String::from_utf8(serialized).unwrap();

    assert!(
        as_text.contains("\"errorClass\":null"),
        "re-serializing a missing errorClass should always produce an explicit null: {as_text}"
    );
}

fn assert_user_visible_recovery_message_with(
    result: Result<(), crate::commands::dto::AppError>,
    expected: &str,
) {
    match result {
        Err(crate::commands::dto::AppError::UserVisible { message }) => {
            assert_eq!(message, expected);
        }
        other => panic!("expected user-visible error, got {other:?}"),
    }
}

fn test_history_entry(
    severity: NotificationHistorySeverity,
    message: &str,
) -> super::NotificationHistoryEntryDto {
    build_notification_history_entry(severity, message, None, None)
        .expect("test entry should build")
}

#[test]
fn notification_history_severity_parse_accepts_only_warning_and_error() {
    assert_eq!(
        NotificationHistorySeverity::parse("warning"),
        Some(NotificationHistorySeverity::Warning)
    );
    assert_eq!(
        NotificationHistorySeverity::parse("error"),
        Some(NotificationHistorySeverity::Error)
    );
    assert_eq!(NotificationHistorySeverity::parse("info"), None);
    assert_eq!(NotificationHistorySeverity::parse("success"), None);
    assert_eq!(NotificationHistorySeverity::parse(""), None);
    assert_eq!(NotificationHistorySeverity::parse("ERROR"), None);
}

#[test]
fn notification_history_entry_trims_and_caps_message_and_context() {
    let entry = build_notification_history_entry(
        NotificationHistorySeverity::Error,
        "  sync failed  ",
        Some("  My Account  "),
        Some("   "),
    )
    .expect("entry should build");
    assert_eq!(entry.message, "sync failed");
    assert_eq!(entry.account_name.as_deref(), Some("My Account"));
    assert_eq!(entry.feed_title, None);
    assert!(!entry.recorded_at.is_empty());

    assert_eq!(normalize_notification_history_context(None), None);
    assert_eq!(normalize_notification_history_context(Some("")), None);
    assert_eq!(normalize_notification_history_context(Some("  ")), None);
    assert_eq!(
        normalize_notification_history_context(Some("feed")),
        Some("feed".to_string())
    );
}

#[test]
fn notification_history_entry_rejects_blank_message() {
    assert!(build_notification_history_entry(
        NotificationHistorySeverity::Warning,
        "   ",
        None,
        None,
    )
    .is_none());
}

#[test]
fn notification_history_append_and_read_roundtrip_newest_first() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    append_notification_history_entry(
        dir.path(),
        &test_history_entry(NotificationHistorySeverity::Warning, "first"),
    )
    .expect("append should succeed");
    append_notification_history_entry(
        dir.path(),
        &test_history_entry(NotificationHistorySeverity::Error, "second"),
    )
    .expect("append should succeed");

    let entries = read_notification_history_entries(dir.path()).expect("read should succeed");
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].message, "second");
    assert_eq!(entries[0].severity, NotificationHistorySeverity::Error);
    assert_eq!(entries[1].message, "first");
}

#[test]
fn notification_history_read_returns_empty_when_file_is_missing() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    assert!(read_notification_history_entries(dir.path())
        .expect("missing file should read as empty")
        .is_empty());
}

#[test]
fn notification_history_read_skips_malformed_lines() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    let path = dir.path().join("notification-history.jsonl");
    std::fs::write(
        &path,
        "not json\n{\"recorded_at\":\"2026-01-01T00:00:00+00:00\",\"severity\":\"error\",\"message\":\"kept\",\"account_name\":null,\"feed_title\":null}\n{\"severity\":\"info\",\"message\":\"dropped\"}\n",
    )
    .expect("fixture write should succeed");

    let entries = read_notification_history_entries(dir.path()).expect("read should succeed");
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].message, "kept");
}

#[test]
fn notification_history_read_caps_to_latest_entries() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    let mut content = String::new();
    for index in 0..(NOTIFICATION_HISTORY_LIST_MAX_ENTRIES + 5) {
        let entry = test_history_entry(
            NotificationHistorySeverity::Error,
            &format!("entry-{index}"),
        );
        content.push_str(&serde_json::to_string(&entry).expect("entry should serialize"));
        content.push('\n');
    }
    std::fs::write(dir.path().join("notification-history.jsonl"), content)
        .expect("fixture write should succeed");

    let entries = read_notification_history_entries(dir.path()).expect("read should succeed");
    assert_eq!(entries.len(), NOTIFICATION_HISTORY_LIST_MAX_ENTRIES);
    assert_eq!(
        entries[0].message,
        format!("entry-{}", NOTIFICATION_HISTORY_LIST_MAX_ENTRIES + 4)
    );
}

#[test]
fn notification_history_rotation_drops_oldest_lines_until_under_cap() {
    let lines: Vec<String> = (0..10).map(|index| format!("line-{index}\n")).collect();
    let rotated = rotate_notification_history_lines(lines, 25);
    // Each line is 8 bytes; 25 bytes keeps at most 3 lines, newest order preserved.
    assert_eq!(rotated, vec!["line-7\n", "line-8\n", "line-9\n"]);
}

#[test]
fn notification_history_rotation_keeps_single_line_over_cap() {
    let rotated = rotate_notification_history_lines(vec!["only\n".to_string()], 1);
    assert_eq!(rotated, vec!["only\n"]);
}

#[test]
fn notification_history_append_rotates_when_over_cap() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    let path = dir.path().join("notification-history.jsonl");
    let filler = "x".repeat((NOTIFICATION_HISTORY_MAX_BYTES - 100) as usize);
    std::fs::write(&path, format!("{filler}\n")).expect("fixture write should succeed");

    append_notification_history_entry(
        dir.path(),
        &test_history_entry(NotificationHistorySeverity::Error, "fresh"),
    )
    .expect("append should rotate and succeed");

    let entries = read_notification_history_entries(dir.path()).expect("read should succeed");
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].message, "fresh");
    assert!(
        std::fs::metadata(&path)
            .expect("metadata should be readable")
            .len()
            <= NOTIFICATION_HISTORY_MAX_BYTES
    );
}

#[test]
fn notification_history_read_returns_error_for_invalid_utf8() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    std::fs::write(
        dir.path().join("notification-history.jsonl"),
        [0xFF, 0xFE, 0xFD],
    )
    .expect("fixture write should succeed");

    let result = read_notification_history_entries(dir.path());
    assert!(
        result.is_err(),
        "non-missing read failure should propagate instead of reporting an empty history"
    );
}

#[test]
fn notification_history_append_preserves_existing_bytes_when_rotation_read_fails() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    let path = dir.path().join("notification-history.jsonl");
    let original: Vec<u8> = vec![0xFF; (NOTIFICATION_HISTORY_MAX_BYTES + 1) as usize];
    std::fs::write(&path, &original).expect("fixture write should succeed");

    let result = append_notification_history_entry(
        dir.path(),
        &test_history_entry(NotificationHistorySeverity::Error, "fresh"),
    );
    assert!(
        result.is_err(),
        "rotation must not proceed when the existing history cannot be read"
    );
    assert_eq!(
        std::fs::read(&path).expect("original bytes should still be readable"),
        original,
        "failed rotation must leave the existing history file untouched"
    );
}

#[test]
fn notification_history_clear_removes_entries() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    append_notification_history_entry(
        dir.path(),
        &test_history_entry(NotificationHistorySeverity::Error, "recorded"),
    )
    .expect("append should succeed");

    clear_notification_history_file(dir.path()).expect("clear should succeed");

    assert!(
        read_notification_history_entries(dir.path())
            .expect("read should succeed")
            .is_empty(),
        "cleared history should read back as empty"
    );
}

#[test]
fn notification_history_clear_succeeds_when_file_is_missing() {
    let dir = tempfile::tempdir().expect("tempdir should be created");

    clear_notification_history_file(dir.path()).expect("missing file should clear as a no-op");
}

#[test]
fn notification_history_clear_reports_user_visible_error_on_delete_failure() {
    let dir = tempfile::tempdir().expect("tempdir should be created");
    std::fs::create_dir(dir.path().join("notification-history.jsonl"))
        .expect("fixture directory should be created");

    assert_user_visible_recovery_message(clear_notification_history_file(dir.path()));
}
