// Local-only diagnostics for `mark_article_read`, added to narrow down reports of
// auto-mark-as-read never completing. This module intentionally never logs article,
// feed, or account identifiers, raw error messages, or SQL: only enum-shaped
// classifications, durations in milliseconds, and an opaque per-request id supplied
// by the frontend (or generated here for callers that do not supply one).
//
// The 100ms / 250ms / 1000ms thresholds below are provisional operating values picked
// to catch outliers without being derived from measured production latency; treat them
// as diagnostic tuning knobs, not an SLO.
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::commands::dto::{is_valid_read_diagnostic_request_id, ReadDiagnosticContextArg};

/// Lock-wait warning threshold, in milliseconds. Provisional operating value (see module docs).
pub(crate) const LOCK_WAIT_WARN_THRESHOLD_MS: u64 = 100;
/// Transaction-duration warning threshold, in milliseconds. Provisional operating value.
pub(crate) const TRANSACTION_WARN_THRESHOLD_MS: u64 = 250;
/// Total (lock wait + transaction) warning threshold, in milliseconds. Provisional operating value.
pub(crate) const TOTAL_WARN_THRESHOLD_MS: u64 = 1000;

/// Minimum gap between repeated backend diagnostic emissions of the same kind before they
/// collapse into a periodic count summary, in milliseconds. Mirrors the frontend sink's own
/// flush cadence (see `src/components/reader/hooks/article/read-state-diagnostics.ts`) so both
/// sides describe "how often can this class of event resurface" with the same number.
pub(crate) const BACKEND_DIAGNOSTIC_SUMMARY_WINDOW_MS: u64 = 10_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ReadDiagnosticSource {
    Auto,
    Manual,
}

impl ReadDiagnosticSource {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            ReadDiagnosticSource::Auto => "auto",
            ReadDiagnosticSource::Manual => "manual",
        }
    }
}

#[derive(Debug, Clone)]
pub(crate) struct ReadDiagnosticContext {
    pub(crate) request_id: String,
    pub(crate) source: ReadDiagnosticSource,
}

impl ReadDiagnosticContext {
    /// Backend-generated context for manual (or otherwise context-less) callers, so every
    /// `mark_article_read` invocation is identifiable in logs even without a frontend request id.
    pub(crate) fn backend_generated() -> Self {
        Self {
            request_id: uuid::Uuid::new_v4().to_string(),
            source: ReadDiagnosticSource::Manual,
        }
    }

    /// Converts a frontend-supplied context, falling back to a backend-generated one when the
    /// argument is absent or its request id fails validation. This never fails and never logs
    /// the rejected raw value; an unrecognized `source` string is treated as manual.
    pub(crate) fn from_arg_or_backend_generated(arg: Option<ReadDiagnosticContextArg>) -> Self {
        match arg {
            Some(arg) if is_valid_read_diagnostic_request_id(&arg.request_id) => Self {
                request_id: arg.request_id,
                source: if arg.source == "auto" {
                    ReadDiagnosticSource::Auto
                } else {
                    ReadDiagnosticSource::Manual
                },
            },
            _ => Self::backend_generated(),
        }
    }
}

/// The five stages `mark_article_read_with_conn` moves through. The `SELECT feed_id` lookup
/// that precedes `recalculate_unread_count` is folded into `RecalculateCount` (it exists only to
/// feed that call), and the outer mutex acquisition plus the (rare) failure to open the
/// transaction are folded into `Lock` (both are "could not get exclusive access to the DB" cases).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MarkArticleReadStage {
    Lock,
    UpdateRead,
    RecalculateCount,
    QueueMutation,
    Commit,
}

impl MarkArticleReadStage {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            MarkArticleReadStage::Lock => "lock",
            MarkArticleReadStage::UpdateRead => "update_read",
            MarkArticleReadStage::RecalculateCount => "recalculate_count",
            MarkArticleReadStage::QueueMutation => "queue_mutation",
            MarkArticleReadStage::Commit => "commit",
        }
    }
}

/// Safe (non-message) classification of a failure at a `mark_article_read` stage. Built from the
/// SQLite error code where one is available, never from the error's `Display` text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ReadDbErrorClass {
    Busy,
    Locked,
    Constraint,
    Other,
}

impl ReadDbErrorClass {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            ReadDbErrorClass::Busy => "busy",
            ReadDbErrorClass::Locked => "locked",
            ReadDbErrorClass::Constraint => "constraint",
            ReadDbErrorClass::Other => "other",
        }
    }
}

pub(crate) fn classify_sqlite_error_code(code: Option<rusqlite::ErrorCode>) -> ReadDbErrorClass {
    match code {
        Some(rusqlite::ErrorCode::DatabaseBusy) => ReadDbErrorClass::Busy,
        Some(rusqlite::ErrorCode::DatabaseLocked) => ReadDbErrorClass::Locked,
        Some(rusqlite::ErrorCode::ConstraintViolation) => ReadDbErrorClass::Constraint,
        _ => ReadDbErrorClass::Other,
    }
}

/// Pure timing classification: which of the three provisional thresholds this operation tripped.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) struct MarkArticleReadTimingWarning {
    pub(crate) lock_wait_slow: bool,
    pub(crate) transaction_slow: bool,
    pub(crate) total_slow: bool,
}

impl MarkArticleReadTimingWarning {
    pub(crate) fn any(&self) -> bool {
        self.lock_wait_slow || self.transaction_slow || self.total_slow
    }
}

pub(crate) fn classify_mark_article_read_timing(
    lock_wait: Duration,
    transaction: Duration,
) -> MarkArticleReadTimingWarning {
    let total = lock_wait + transaction;
    MarkArticleReadTimingWarning {
        lock_wait_slow: lock_wait >= Duration::from_millis(LOCK_WAIT_WARN_THRESHOLD_MS),
        transaction_slow: transaction >= Duration::from_millis(TRANSACTION_WARN_THRESHOLD_MS),
        total_slow: total >= Duration::from_millis(TOTAL_WARN_THRESHOLD_MS),
    }
}

/// Decision returned by `DiagnosticRateLimiter::observe` for a given event kind at a given time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RateLimitDecision {
    /// First sighting of this kind (or the summary window has elapsed): emit normally.
    Emit,
    /// Emit, and also report how many occurrences were suppressed since the last emission.
    EmitWithSuppressedCount(u32),
    /// Suppress. A future call (after the window elapses) will report the accumulated count.
    Suppress,
}

#[derive(Debug, Clone, Copy)]
struct RateLimiterEntry {
    window_start: Instant,
    suppressed_since_emit: u32,
}

/// Collapses repeated occurrences of the same diagnostic kind within `window` into a single
/// emission followed by a periodic suppressed-count summary, so a burst of identical
/// failures/warnings cannot flood app.log. Pure and clock-injectable: production code supplies
/// `Instant::now()`, tests supply arithmetic on a fixed `Instant`.
pub(crate) struct DiagnosticRateLimiter {
    window: Duration,
    entries: HashMap<&'static str, RateLimiterEntry>,
}

impl DiagnosticRateLimiter {
    pub(crate) fn new(window: Duration) -> Self {
        Self {
            window,
            entries: HashMap::new(),
        }
    }

    pub(crate) fn observe(&mut self, kind: &'static str, now: Instant) -> RateLimitDecision {
        match self.entries.get_mut(kind) {
            None => {
                self.entries.insert(
                    kind,
                    RateLimiterEntry {
                        window_start: now,
                        suppressed_since_emit: 0,
                    },
                );
                RateLimitDecision::Emit
            }
            Some(entry) => {
                if now.duration_since(entry.window_start) >= self.window {
                    let suppressed = entry.suppressed_since_emit;
                    entry.window_start = now;
                    entry.suppressed_since_emit = 0;
                    if suppressed > 0 {
                        RateLimitDecision::EmitWithSuppressedCount(suppressed)
                    } else {
                        RateLimitDecision::Emit
                    }
                } else {
                    entry.suppressed_since_emit = entry.suppressed_since_emit.saturating_add(1);
                    RateLimitDecision::Suppress
                }
            }
        }
    }
}

fn backend_diagnostic_rate_limiter() -> &'static Mutex<DiagnosticRateLimiter> {
    static LIMITER: OnceLock<Mutex<DiagnosticRateLimiter>> = OnceLock::new();
    LIMITER.get_or_init(|| {
        Mutex::new(DiagnosticRateLimiter::new(Duration::from_millis(
            BACKEND_DIAGNOSTIC_SUMMARY_WINDOW_MS,
        )))
    })
}

fn observe_backend_diagnostic(kind: &'static str) -> RateLimitDecision {
    match backend_diagnostic_rate_limiter().lock() {
        Ok(mut limiter) => limiter.observe(kind, Instant::now()),
        // A poisoned rate limiter must not block or fail the read mutation; fail open to "emit".
        Err(_) => RateLimitDecision::Emit,
    }
}

/// Pure (no I/O, no clock read) computation of everything `log_mark_article_read_failure` would
/// log for a given stage/error/timing combination. Kept separate from the actual `tracing::warn!`
/// call so the wiring -- in particular "a long lock wait combined with a fast transaction failure
/// still reports lock_wait_slow=true" -- is directly unit-testable with injected `Duration`
/// values, without needing a tracing subscriber to capture output.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct MarkArticleReadFailureLogFields {
    pub(crate) stage: &'static str,
    pub(crate) error_class: &'static str,
    pub(crate) lock_wait_ms: u64,
    pub(crate) transaction_ms: u64,
    pub(crate) total_ms: u64,
    pub(crate) lock_wait_slow: bool,
    pub(crate) transaction_slow: bool,
    pub(crate) total_slow: bool,
}

pub(crate) fn build_mark_article_read_failure_log_fields(
    stage: MarkArticleReadStage,
    error_class: ReadDbErrorClass,
    lock_wait: Duration,
    transaction_elapsed: Duration,
) -> MarkArticleReadFailureLogFields {
    let warning = classify_mark_article_read_timing(lock_wait, transaction_elapsed);
    let total = lock_wait + transaction_elapsed;
    MarkArticleReadFailureLogFields {
        stage: stage.as_str(),
        error_class: error_class.as_str(),
        lock_wait_ms: lock_wait.as_millis() as u64,
        transaction_ms: transaction_elapsed.as_millis() as u64,
        total_ms: total.as_millis() as u64,
        lock_wait_slow: warning.lock_wait_slow,
        transaction_slow: warning.transaction_slow,
        total_slow: warning.total_slow,
    }
}

/// Single consolidated failure log for `mark_article_read`: stage, safe error classification,
/// and the full lock_wait/transaction/total timing breakdown in one line, so a slow lock followed
/// by a fast transaction failure is never misread as "just a fast failure". This replaces
/// separately emitting a "failure" line (stage only) and a "slow" line (timing only) for the same
/// call, which would double-count both the log volume and the rate limiter's suppression window.
pub(crate) fn log_mark_article_read_failure(
    context: &ReadDiagnosticContext,
    stage: MarkArticleReadStage,
    error_class: ReadDbErrorClass,
    lock_wait: Duration,
    transaction_elapsed: Duration,
) {
    let fields = build_mark_article_read_failure_log_fields(
        stage,
        error_class,
        lock_wait,
        transaction_elapsed,
    );
    let kind = fields.stage;
    match observe_backend_diagnostic(kind) {
        RateLimitDecision::Suppress => {}
        RateLimitDecision::Emit => {
            tracing::warn!(
                target: "read_diagnostics",
                event = "failure",
                stage = fields.stage,
                error_class = fields.error_class,
                source = context.source.as_str(),
                request_id = %context.request_id,
                lock_wait_ms = fields.lock_wait_ms,
                transaction_ms = fields.transaction_ms,
                total_ms = fields.total_ms,
                lock_wait_slow = fields.lock_wait_slow,
                transaction_slow = fields.transaction_slow,
                total_slow = fields.total_slow,
                "mark_article_read failed"
            );
        }
        RateLimitDecision::EmitWithSuppressedCount(suppressed) => {
            tracing::warn!(
                target: "read_diagnostics",
                event = "failure",
                stage = fields.stage,
                error_class = fields.error_class,
                source = context.source.as_str(),
                request_id = %context.request_id,
                lock_wait_ms = fields.lock_wait_ms,
                transaction_ms = fields.transaction_ms,
                total_ms = fields.total_ms,
                lock_wait_slow = fields.lock_wait_slow,
                transaction_slow = fields.transaction_slow,
                total_slow = fields.total_slow,
                suppressed_count = suppressed,
                "mark_article_read failed (repeated)"
            );
        }
    }
}

pub(crate) fn log_mark_article_read_timing(
    context: &ReadDiagnosticContext,
    lock_wait: Duration,
    transaction: Duration,
) {
    let warning = classify_mark_article_read_timing(lock_wait, transaction);
    if !warning.any() {
        return;
    }

    match observe_backend_diagnostic("slow") {
        RateLimitDecision::Suppress => {}
        RateLimitDecision::Emit => {
            tracing::warn!(
                target: "read_diagnostics",
                event = "slow",
                source = context.source.as_str(),
                request_id = %context.request_id,
                lock_wait_ms = lock_wait.as_millis() as u64,
                transaction_ms = transaction.as_millis() as u64,
                lock_wait_slow = warning.lock_wait_slow,
                transaction_slow = warning.transaction_slow,
                total_slow = warning.total_slow,
                "mark_article_read exceeded a diagnostic timing threshold"
            );
        }
        RateLimitDecision::EmitWithSuppressedCount(suppressed) => {
            tracing::warn!(
                target: "read_diagnostics",
                event = "slow",
                source = context.source.as_str(),
                request_id = %context.request_id,
                lock_wait_ms = lock_wait.as_millis() as u64,
                transaction_ms = transaction.as_millis() as u64,
                lock_wait_slow = warning.lock_wait_slow,
                transaction_slow = warning.transaction_slow,
                total_slow = warning.total_slow,
                suppressed_count = suppressed,
                "mark_article_read exceeded a diagnostic timing threshold (repeated)"
            );
        }
    }
}

#[cfg(test)]
mod tests;
