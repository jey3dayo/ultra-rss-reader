use chrono::{DateTime, Duration, Utc};

use crate::domain::provider::ProviderKind;

/// Allowance for the upstream publish-to-fetch gap (crawl time), applied to
/// both provider kinds. The account's own sync interval is added on top for
/// the `behind_source` threshold.
const FRESHRSS_CRAWL_ALLOWANCE_HOURS: i64 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SourceStatus {
    Fetched,
    Unreachable,
    Skipped,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Verdict {
    Healthy,
    BehindSource,
    SourceUnreachable,
    SourceSkipped,
    NoArticles,
    AccountQuarantined,
    AwaitingFirstSync,
}

impl Verdict {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Healthy => "healthy",
            Self::BehindSource => "behind_source",
            Self::SourceUnreachable => "source_unreachable",
            Self::SourceSkipped => "source_skipped",
            Self::NoArticles => "no_articles",
            Self::AccountQuarantined => "account_quarantined",
            Self::AwaitingFirstSync => "awaiting_first_sync",
        }
    }

    /// Only `behind_source` and `source_unreachable` are unhealthy (exit 7).
    pub(crate) fn is_unhealthy(self) -> bool {
        matches!(self, Self::BehindSource | Self::SourceUnreachable)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Hint {
    FreshrssNotDelivering,
    AwaitingSync,
    LocalFetchFailing,
}

impl Hint {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::FreshrssNotDelivering => "freshrss_not_delivering",
            Self::AwaitingSync => "awaiting_sync",
            Self::LocalFetchFailing => "local_fetch_failing",
        }
    }
}

pub(crate) struct VerdictInput {
    pub(crate) provider_kind: ProviderKind,
    pub(crate) source_status: SourceStatus,
    pub(crate) source_newest: Option<DateTime<Utc>>,
    /// Every fetched entry's date (published, falling back to updated).
    /// Callers must drop future-dated entries before computing
    /// `source_newest` from this. Empty whenever `source_status` is not
    /// `Fetched`.
    pub(crate) source_entry_dates: Vec<DateTime<Utc>>,
    pub(crate) app_newest_published_at: Option<DateTime<Utc>>,
    /// Last successful scheduler sync (`scheduler` scope's `last_success_at`).
    /// FreshRSS `behind_source` hints also use `account:greader:all`'s
    /// `last_success_at` via the diagnose loader.
    pub(crate) account_last_success_at: Option<DateTime<Utc>>,
    /// `accounts.sync_interval_secs`. Added to the crawl allowance for the
    /// `behind_source` threshold: publishing sooner than one sync interval
    /// after the app's newest item isn't "behind" yet.
    pub(crate) account_sync_interval: Duration,
    /// Whether the feed-level sync_state row (`feed:<remote_id>` for
    /// FreshRSS, `local_feed_subscription:<encoded_id>:<url>` for Local) exists at all.
    pub(crate) feed_scope_synced: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct VerdictOutcome {
    pub(crate) verdict: Verdict,
    pub(crate) hint: Option<Hint>,
    /// Source entries older than `account_last_success_at - crawl_allowance`
    /// (and, if the app has articles, newer than `app_newest +
    /// crawl_allowance`). Always `0` outside FreshRSS `BehindSource`.
    pub(crate) missed_before_last_sync: usize,
}

fn count_missed_before_last_sync(
    source_entry_dates: &[DateTime<Utc>],
    app_newest: Option<DateTime<Utc>>,
    account_last_success_at: DateTime<Utc>,
) -> usize {
    let crawl_allowance = Duration::hours(FRESHRSS_CRAWL_ALLOWANCE_HOURS);
    let missed_after = app_newest.map(|date| date + crawl_allowance);
    let missed_before = account_last_success_at - crawl_allowance;
    source_entry_dates
        .iter()
        .filter(|&&date| missed_after.is_none_or(|after| date > after) && date < missed_before)
        .count()
}

fn missed_sync_hint(
    input: &VerdictInput,
    app_newest: Option<DateTime<Utc>>,
    fetch_failing: Hint,
) -> (Hint, usize) {
    match input.account_last_success_at {
        Some(last_success) => {
            let missed =
                count_missed_before_last_sync(&input.source_entry_dates, app_newest, last_success);
            if missed >= 1 {
                (fetch_failing, missed)
            } else {
                (Hint::AwaitingSync, 0)
            }
        }
        None => (Hint::AwaitingSync, 0),
    }
}

fn derive_behind_source_hint(
    input: &VerdictInput,
    app_newest: Option<DateTime<Utc>>,
) -> (Hint, usize) {
    match &input.provider_kind {
        ProviderKind::FreshRss => missed_sync_hint(input, app_newest, Hint::FreshrssNotDelivering),
        ProviderKind::Local => missed_sync_hint(input, app_newest, Hint::LocalFetchFailing),
        ProviderKind::Quarantined => {
            unreachable!("account_quarantined short-circuits before this")
        }
    }
}

/// Pure verdict/hint derivation, free of DB/network access so it can be
/// unit-tested with synthetic `DateTime` inputs instead of a real fetch or
/// fixture DB.
pub(crate) fn derive_verdict(input: &VerdictInput) -> VerdictOutcome {
    let no_hint = |verdict: Verdict| VerdictOutcome {
        verdict,
        hint: None,
        missed_before_last_sync: 0,
    };

    if input.provider_kind == ProviderKind::Quarantined {
        return no_hint(Verdict::AccountQuarantined);
    }

    match input.source_status {
        SourceStatus::Skipped => return no_hint(Verdict::SourceSkipped),
        SourceStatus::Unreachable => return no_hint(Verdict::SourceUnreachable),
        SourceStatus::Fetched => {}
    }

    let Some(source_newest) = input.source_newest else {
        return match input.app_newest_published_at {
            Some(_) => no_hint(Verdict::Healthy),
            None => no_hint(Verdict::NoArticles),
        };
    };

    // No app timestamp to compare against, so any dated source entry means
    // this feed is unconditionally behind, not `NoArticles` -- unless the
    // feed has never completed its first sync at all.
    let Some(app_newest) = input.app_newest_published_at else {
        if !input.feed_scope_synced {
            return no_hint(Verdict::AwaitingFirstSync);
        }
        let (hint, missed_before_last_sync) = derive_behind_source_hint(input, None);
        return VerdictOutcome {
            verdict: Verdict::BehindSource,
            hint: Some(hint),
            missed_before_last_sync,
        };
    };

    let crawl_allowance = Duration::hours(FRESHRSS_CRAWL_ALLOWANCE_HOURS);
    if source_newest <= app_newest + crawl_allowance + input.account_sync_interval {
        return no_hint(Verdict::Healthy);
    }

    let (hint, missed_before_last_sync) = derive_behind_source_hint(input, Some(app_newest));
    VerdictOutcome {
        verdict: Verdict::BehindSource,
        hint: Some(hint),
        missed_before_last_sync,
    }
}

#[cfg(test)]
mod tests;
