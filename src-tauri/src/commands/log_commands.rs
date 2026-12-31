use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

use crate::commands::dto::{
    is_valid_read_diagnostic_request_id, AppError, NotificationHistoryEntryDto,
    NotificationHistorySeverity, ReadDiagnosticCancelReasonArg, ReadDiagnosticErrorClassArg,
    ReadDiagnosticEventArg, ReadDiagnosticOutcomeArg, ReadDiagnosticSkipReasonArg,
    NOTIFICATION_HISTORY_CONTEXT_MAX_CHARS, NOTIFICATION_HISTORY_FILE_NAME,
    NOTIFICATION_HISTORY_LIST_MAX_ENTRIES, NOTIFICATION_HISTORY_MAX_BYTES,
    NOTIFICATION_HISTORY_MESSAGE_MAX_CHARS, READ_DIAGNOSTICS_BATCH_MAX_BYTES,
    READ_DIAGNOSTICS_BATCH_MAX_EVENTS, READ_DIAGNOSTICS_SESSION_MAX_BYTES,
};

fn log_dir_error_message(_action: &str, _error: impl std::fmt::Display) -> String {
    "Check OS permissions and try again.".to_string()
}

#[cfg(test)]
fn log_dir_privacy_checklist() -> &'static [&'static str] {
    &[
        "Share only the relevant app.log excerpt.",
        "Remove account names, feed URLs, article URLs, and local user paths before sharing.",
        "Delete stale support/debug logs and support dumps after the incident is resolved.",
        "Do not share private, unencrypted backup database files unless explicitly requested for support.",
        "Treat OPML exports as private subscription lists because feed titles and URLs may be sensitive.",
    ]
}

fn ensure_log_dir(dir: &std::path::Path) -> Result<(), AppError> {
    std::fs::create_dir_all(dir).map_err(|e| AppError::UserVisible {
        message: log_dir_error_message("create", e),
    })
}

fn log_dir_opener_arg(dir: &std::path::Path) -> Result<String, AppError> {
    dir.to_str()
        .map(String::from)
        .ok_or_else(|| AppError::UserVisible {
            message: log_dir_error_message("open", "log directory path is not valid UTF-8"),
        })
}

fn log_dir_opener_app_arg() -> Option<String> {
    None
}

#[cfg(test)]
fn diagnostics_size_policy() -> DiagnosticsSizePolicy {
    DiagnosticsSizePolicy {
        total_log_cap_bytes: 35_000_000,
        per_log_file_cap_bytes: 5_000_000,
        retention_days: 7,
        diagnostics_event_cap_bytes: 16 * 1024,
        diagnostics_ring_buffer_cap_bytes: 256 * 1024,
        emergency_truncation_marker: "[ultra-rss-reader:diagnostics-truncated]",
        copy_failure_fallback: "Share a manually redacted app.log excerpt instead.",
    }
}

#[cfg(test)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct DiagnosticsSizePolicy {
    total_log_cap_bytes: u64,
    per_log_file_cap_bytes: u64,
    retention_days: u64,
    diagnostics_event_cap_bytes: usize,
    diagnostics_ring_buffer_cap_bytes: usize,
    emergency_truncation_marker: &'static str,
    copy_failure_fallback: &'static str,
}

#[tauri::command]
pub fn open_log_dir(app: tauri::AppHandle) -> Result<(), AppError> {
    let dir = app
        .path()
        .app_log_dir()
        .map_err(|e| AppError::UserVisible {
            message: log_dir_error_message("resolve", e),
        })?;

    ensure_log_dir(&dir)?;
    let opener_arg = log_dir_opener_arg(&dir)?;

    app.opener()
        .open_path(opener_arg, log_dir_opener_app_arg())
        .map_err(|e| AppError::UserVisible {
            message: log_dir_error_message("open", e),
        })?;

    Ok(())
}

const READ_DIAGNOSTICS_BATCH_REJECTED_MESSAGE: &str = "Diagnostics batch rejected.";

/// Cumulative bytes accepted from `record_read_diagnostics_batch` across this process's
/// lifetime. Deliberately process-global (not per-account or per-window) since diagnostics never
/// carry account-scoped data; a fresh app launch resets it.
static READ_DIAGNOSTICS_SESSION_BYTES_ACCEPTED: AtomicU64 = AtomicU64::new(0);

/// A batch is valid when it carries something worth accepting (events, a dropped count, or both),
/// stays within the count/byte caps, and every event id is well-formed. An empty-events batch
/// with `dropped_count > 0` is accepted so the suppressed count can still reach app.log even when
/// every recent event was itself dropped locally.
fn read_diagnostics_batch_is_valid(
    events: &[ReadDiagnosticEventArg],
    dropped_count: u32,
    serialized_bytes: usize,
) -> bool {
    (!events.is_empty() || dropped_count > 0)
        && events.len() <= READ_DIAGNOSTICS_BATCH_MAX_EVENTS
        && serialized_bytes <= READ_DIAGNOSTICS_BATCH_MAX_BYTES
        && events
            .iter()
            .all(|event| is_valid_read_diagnostic_request_id(event.request_id()))
}

/// Local-only helper for measuring the serialized size of a batch (events plus the dropped
/// count) the same way the caller will actually send it, without needing a real `events` +
/// `dropped_count` pair of arguments at every call site.
///
/// This reproduces the command args' camelCase wire envelope (`{ events, droppedCount }`, see
/// `recordReadDiagnosticsBatch` in `src/api/tauri-commands/system.ts`) purely to measure its
/// size; it is never returned as an IPC DTO, so `rename_all` here is a byte-count-parity
/// requirement, not a serialization-contract one. Without it, `dropped_count` serializes one byte
/// longer than the real `droppedCount` key the frontend measures and sends, so a batch the
/// frontend accepted as exactly at the cap is rejected here as one byte over.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadDiagnosticsBatchSizeCalc<'a> {
    events: &'a [ReadDiagnosticEventArg],
    dropped_count: u32,
}

/// Reserves `serialized_bytes` against `budget` if doing so would not exceed `cap`. Takes the
/// counter and cap as parameters so the accept/reject boundary (including "already at cap") can
/// be exercised against a fresh, test-local `AtomicU64` instead of the process-global counter,
/// which would otherwise race across parallel test threads.
fn reserve_diagnostics_budget(budget: &AtomicU64, cap: u64, serialized_bytes: u64) -> bool {
    budget
        .try_update(Ordering::SeqCst, Ordering::SeqCst, |accepted| {
            let next = accepted.saturating_add(serialized_bytes);
            (next <= cap).then_some(next)
        })
        .is_ok()
}

fn try_reserve_read_diagnostics_session_budget(serialized_bytes: u64) -> bool {
    reserve_diagnostics_budget(
        &READ_DIAGNOSTICS_SESSION_BYTES_ACCEPTED,
        READ_DIAGNOSTICS_SESSION_MAX_BYTES,
        serialized_bytes,
    )
}

fn read_diagnostic_skip_reason_str(reason: ReadDiagnosticSkipReasonArg) -> &'static str {
    match reason {
        ReadDiagnosticSkipReasonArg::AlreadyRead => "already_read",
        ReadDiagnosticSkipReasonArg::NotReading => "not_reading",
        ReadDiagnosticSkipReasonArg::PreferenceNever => "preference_never",
        ReadDiagnosticSkipReasonArg::ManualUnreadSuppressed => "manual_unread_suppressed",
        ReadDiagnosticSkipReasonArg::AlreadyRequested => "already_requested",
    }
}

fn read_diagnostic_cancel_reason_str(reason: ReadDiagnosticCancelReasonArg) -> &'static str {
    match reason {
        ReadDiagnosticCancelReasonArg::ArticleChanged => "article_changed",
        ReadDiagnosticCancelReasonArg::AccountChanged => "account_changed",
        ReadDiagnosticCancelReasonArg::PreferenceChanged => "preference_changed",
        ReadDiagnosticCancelReasonArg::EngagementChanged => "engagement_changed",
        ReadDiagnosticCancelReasonArg::EffectCleanup => "effect_cleanup",
    }
}

fn read_diagnostic_outcome_str(outcome: ReadDiagnosticOutcomeArg) -> &'static str {
    match outcome {
        ReadDiagnosticOutcomeArg::Success => "success",
        ReadDiagnosticOutcomeArg::Failure => "failure",
    }
}

fn read_diagnostic_error_class_str(
    error_class: Option<ReadDiagnosticErrorClassArg>,
) -> &'static str {
    match error_class {
        Some(ReadDiagnosticErrorClassArg::UserVisible) => "user_visible",
        Some(ReadDiagnosticErrorClassArg::Retryable) => "retryable",
        Some(ReadDiagnosticErrorClassArg::Unknown) | None => "unknown",
    }
}

fn log_read_diagnostic_event(event: &ReadDiagnosticEventArg) {
    match event {
        ReadDiagnosticEventArg::Scheduled {
            request_id,
            generation,
            delay_ms,
        } => {
            tracing::info!(
                target: "read_diagnostics",
                event = "scheduled",
                request_id = %request_id,
                generation,
                delay_ms,
                "auto-mark scheduled"
            );
        }
        ReadDiagnosticEventArg::Skipped {
            request_id,
            generation,
            reason,
        } => {
            tracing::info!(
                target: "read_diagnostics",
                event = "skipped",
                request_id = %request_id,
                generation,
                reason = read_diagnostic_skip_reason_str(*reason),
                "auto-mark skipped"
            );
        }
        ReadDiagnosticEventArg::Cancelled {
            request_id,
            generation,
            reason,
        } => {
            tracing::info!(
                target: "read_diagnostics",
                event = "cancelled",
                request_id = %request_id,
                generation,
                reason = read_diagnostic_cancel_reason_str(*reason),
                "auto-mark cancelled"
            );
        }
        ReadDiagnosticEventArg::Dispatched {
            request_id,
            generation,
            drift_ms,
            saturated,
        } => {
            tracing::info!(
                target: "read_diagnostics",
                event = "dispatched",
                request_id = %request_id,
                generation,
                drift_ms,
                saturated,
                "auto-mark dispatched"
            );
        }
        ReadDiagnosticEventArg::Settled {
            request_id,
            generation,
            outcome,
            duration_ms,
            saturated,
            error_class,
            stale_owner,
        } => {
            let outcome_str = read_diagnostic_outcome_str(*outcome);
            let error_class_str = read_diagnostic_error_class_str(*error_class);
            if matches!(outcome, ReadDiagnosticOutcomeArg::Failure) {
                tracing::warn!(
                    target: "read_diagnostics",
                    event = "settled",
                    request_id = %request_id,
                    generation,
                    outcome = outcome_str,
                    duration_ms,
                    saturated,
                    error_class = error_class_str,
                    stale_owner,
                    "auto-mark settled"
                );
            } else {
                tracing::info!(
                    target: "read_diagnostics",
                    event = "settled",
                    request_id = %request_id,
                    generation,
                    outcome = outcome_str,
                    duration_ms,
                    saturated,
                    error_class = error_class_str,
                    stale_owner,
                    "auto-mark settled"
                );
            }
        }
        ReadDiagnosticEventArg::PendingSlow {
            request_id,
            generation,
            elapsed_ms,
            saturated,
        } => {
            tracing::warn!(
                target: "read_diagnostics",
                event = "pending_slow",
                request_id = %request_id,
                generation,
                elapsed_ms,
                saturated,
                "auto-mark still pending"
            );
        }
    }
}

fn log_read_diagnostics_dropped_count(dropped_count: u32) {
    if dropped_count == 0 {
        return;
    }
    // A typed count, never free text: how many events this batch's sender could not keep (ring
    // eviction while full, a single event too large to ever fit, or a non-finite time value).
    tracing::warn!(
        target: "read_diagnostics",
        event = "dropped",
        dropped_count,
        "read diagnostics events dropped before send"
    );
}

/// Accepts a bounded batch of already-validated (frontend schema, then here) read-state
/// diagnostic events and forwards each to the existing `tracing`/tauri-plugin-log app.log sink.
/// Never touches the database and never affects any read/unread result; a rejected batch is
/// simply dropped, both here and by the frontend caller (which does not retry or await this
/// call). See `src/components/reader/hooks/article/read-state-diagnostics.ts` for the sender.
#[tauri::command]
pub fn record_read_diagnostics_batch(
    events: Vec<ReadDiagnosticEventArg>,
    dropped_count: u32,
) -> Result<(), AppError> {
    let serialized_bytes = serde_json::to_vec(&ReadDiagnosticsBatchSizeCalc {
        events: &events,
        dropped_count,
    })
    .map(|bytes| bytes.len())
    .unwrap_or(usize::MAX);

    if !read_diagnostics_batch_is_valid(&events, dropped_count, serialized_bytes) {
        return Err(AppError::UserVisible {
            message: READ_DIAGNOSTICS_BATCH_REJECTED_MESSAGE.to_string(),
        });
    }

    if !try_reserve_read_diagnostics_session_budget(serialized_bytes as u64) {
        return Err(AppError::UserVisible {
            message: READ_DIAGNOSTICS_BATCH_REJECTED_MESSAGE.to_string(),
        });
    }

    log_read_diagnostics_dropped_count(dropped_count);
    for event in &events {
        log_read_diagnostic_event(event);
    }

    Ok(())
}

fn notification_history_file_path(log_dir: &std::path::Path) -> std::path::PathBuf {
    log_dir.join(NOTIFICATION_HISTORY_FILE_NAME)
}

fn truncate_chars(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

fn normalize_notification_history_context(value: Option<&str>) -> Option<String> {
    let trimmed = value?.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(truncate_chars(
        trimmed,
        NOTIFICATION_HISTORY_CONTEXT_MAX_CHARS,
    ))
}

fn build_notification_history_entry(
    severity: NotificationHistorySeverity,
    message: &str,
    account_name: Option<&str>,
    feed_title: Option<&str>,
) -> Option<NotificationHistoryEntryDto> {
    let message = message.trim();
    if message.is_empty() {
        return None;
    }
    Some(NotificationHistoryEntryDto {
        recorded_at: chrono::Utc::now().to_rfc3339(),
        severity,
        message: truncate_chars(message, NOTIFICATION_HISTORY_MESSAGE_MAX_CHARS),
        account_name: normalize_notification_history_context(account_name),
        feed_title: normalize_notification_history_context(feed_title),
    })
}

fn serialize_notification_history_entry(entry: &NotificationHistoryEntryDto) -> Option<String> {
    serde_json::to_string(entry)
        .ok()
        .map(|line| format!("{line}\n"))
}

/// Drops oldest lines until the joined history fits `max_bytes`, always keeping
/// at least the newest line. Lines are expected to include their trailing newline.
fn rotate_notification_history_lines(lines: Vec<String>, max_bytes: u64) -> Vec<String> {
    let mut kept = lines;
    let mut total: u64 = kept.iter().map(|line| line.len() as u64).sum();
    while kept.len() > 1 && total > max_bytes {
        let removed = kept.remove(0);
        total = total.saturating_sub(removed.len() as u64);
    }
    kept
}

fn append_notification_history_entry(
    log_dir: &std::path::Path,
    entry: &NotificationHistoryEntryDto,
) -> Result<(), AppError> {
    let line =
        serialize_notification_history_entry(entry).ok_or_else(|| AppError::UserVisible {
            message: log_dir_error_message(
                "record",
                "notification history entry serialization failed",
            ),
        })?;
    ensure_log_dir(log_dir)?;
    let path = notification_history_file_path(log_dir);
    let current_size = std::fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    if current_size + line.len() as u64 <= NOTIFICATION_HISTORY_MAX_BYTES {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|e| AppError::UserVisible {
                message: log_dir_error_message("record", e),
            })?;
        return file
            .write_all(line.as_bytes())
            .map_err(|e| AppError::UserVisible {
                message: log_dir_error_message("record", e),
            });
    }
    let existing = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => {
            return Err(AppError::UserVisible {
                message: log_dir_error_message("record", e),
            });
        }
    };
    let mut lines: Vec<String> = existing.lines().map(|line| format!("{line}\n")).collect();
    lines.push(line);
    let rotated = rotate_notification_history_lines(lines, NOTIFICATION_HISTORY_MAX_BYTES);
    std::fs::write(&path, rotated.concat()).map_err(|e| AppError::UserVisible {
        message: log_dir_error_message("record", e),
    })
}

fn read_notification_history_entries(
    log_dir: &std::path::Path,
) -> Result<Vec<NotificationHistoryEntryDto>, AppError> {
    let content = match std::fs::read_to_string(notification_history_file_path(log_dir)) {
        Ok(content) => content,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => {
            return Err(AppError::UserVisible {
                message: log_dir_error_message("read", e),
            });
        }
    };
    let mut entries: Vec<NotificationHistoryEntryDto> = content
        .lines()
        .filter_map(|line| serde_json::from_str(line).ok())
        .collect();
    entries.reverse();
    entries.truncate(NOTIFICATION_HISTORY_LIST_MAX_ENTRIES);
    Ok(entries)
}

fn clear_notification_history_file(log_dir: &std::path::Path) -> Result<(), AppError> {
    match std::fs::remove_file(notification_history_file_path(log_dir)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(AppError::UserVisible {
            message: log_dir_error_message("clear", e),
        }),
    }
}

/// Records one warning/error toast in the local notification history. The
/// frontend calls this fire-and-forget from the toast funnel; recording never
/// surfaces to the user and never changes the toast itself.
#[tauri::command]
pub fn record_notification_history_entry(
    app: tauri::AppHandle,
    severity: String,
    message: String,
    account_name: Option<String>,
    feed_title: Option<String>,
) -> Result<(), AppError> {
    let Some(severity) = NotificationHistorySeverity::parse(&severity) else {
        return Err(AppError::UserVisible {
            message: "Notification history only accepts warning or error.".to_string(),
        });
    };
    let Some(entry) = build_notification_history_entry(
        severity,
        &message,
        account_name.as_deref(),
        feed_title.as_deref(),
    ) else {
        return Err(AppError::UserVisible {
            message: "Notification history entry requires a message.".to_string(),
        });
    };
    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|e| AppError::UserVisible {
            message: log_dir_error_message("resolve", e),
        })?;
    append_notification_history_entry(&log_dir, &entry)
}

#[tauri::command]
pub fn list_notification_history(
    app: tauri::AppHandle,
) -> Result<Vec<NotificationHistoryEntryDto>, AppError> {
    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|e| AppError::UserVisible {
            message: log_dir_error_message("resolve", e),
        })?;
    read_notification_history_entries(&log_dir)
}

#[tauri::command]
pub fn clear_notification_history(app: tauri::AppHandle) -> Result<(), AppError> {
    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|e| AppError::UserVisible {
            message: log_dir_error_message("resolve", e),
        })?;
    clear_notification_history_file(&log_dir)
}

#[cfg(test)]
#[path = "log_commands_tests.rs"]
mod tests;
