use super::*;

fn at(hour: u32) -> DateTime<Utc> {
    "2026-09-25T00:00:00Z".parse::<DateTime<Utc>>().unwrap() + chrono::Duration::hours(hour.into())
}

/// Defaults to 1h so tests keep their original 3h-slack expectations
/// (2h crawl allowance + 1h interval).
fn default_interval() -> Duration {
    Duration::hours(1)
}

fn input(
    provider_kind: ProviderKind,
    source_status: SourceStatus,
    source_newest: Option<DateTime<Utc>>,
    source_entry_dates: Vec<DateTime<Utc>>,
    app_newest_published_at: Option<DateTime<Utc>>,
    account_last_success_at: Option<DateTime<Utc>>,
) -> VerdictInput {
    input_with_interval(
        provider_kind,
        source_status,
        source_newest,
        source_entry_dates,
        app_newest_published_at,
        account_last_success_at,
        default_interval(),
    )
}

#[allow(clippy::too_many_arguments)]
fn input_with_interval(
    provider_kind: ProviderKind,
    source_status: SourceStatus,
    source_newest: Option<DateTime<Utc>>,
    source_entry_dates: Vec<DateTime<Utc>>,
    app_newest_published_at: Option<DateTime<Utc>>,
    account_last_success_at: Option<DateTime<Utc>>,
    account_sync_interval: Duration,
) -> VerdictInput {
    VerdictInput {
        provider_kind,
        source_status,
        source_newest,
        source_entry_dates,
        app_newest_published_at,
        account_last_success_at,
        account_sync_interval,
        feed_scope_synced: true,
    }
}

#[test]
fn healthy_when_app_is_within_the_upstream_latency_of_source() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10)],
        Some(at(9)),
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::Healthy);
    assert_eq!(outcome.hint, None);
}

#[test]
fn healthy_at_exactly_the_upstream_latency_boundary() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10)],
        Some(at(8)),
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::Healthy);
}

#[test]
fn healthy_when_source_published_just_before_a_sync_freshrss_had_not_crawled_yet() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(5) + chrono::Duration::minutes(4)),
        vec![at(5) + chrono::Duration::minutes(4), at(3)],
        Some(at(4)),
        Some(at(5) + chrono::Duration::minutes(5)),
    ));
    assert_eq!(outcome.verdict, Verdict::Healthy);
    assert_eq!(outcome.hint, None);
}

#[test]
fn freshrss_behind_source_hints_not_delivering_when_entries_predate_the_last_sync() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10), at(4), at(3)],
        Some(at(0)),
        Some(at(8)),
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::FreshrssNotDelivering));
    assert_eq!(outcome.missed_before_last_sync, 2);
}

#[test]
fn freshrss_behind_source_hints_awaiting_sync_when_all_newer_entries_are_after_last_sync() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10), at(8)],
        Some(at(0)),
        Some(at(5)),
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::AwaitingSync));
    assert_eq!(outcome.missed_before_last_sync, 0);
}

#[test]
fn freshrss_behind_source_hints_awaiting_sync_when_last_sync_is_unknown() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10)],
        Some(at(0)),
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::AwaitingSync));
    assert_eq!(outcome.missed_before_last_sync, 0);
}

#[test]
fn local_behind_source_hints_awaiting_sync_when_entries_are_after_last_sync() {
    let outcome = derive_verdict(&input(
        ProviderKind::Local,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10), at(8)],
        Some(at(0)),
        Some(at(5)),
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::AwaitingSync));
    assert_eq!(outcome.missed_before_last_sync, 0);
}

#[test]
fn local_behind_source_hints_local_fetch_failing_when_entries_predate_last_sync() {
    let outcome = derive_verdict(&input(
        ProviderKind::Local,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10), at(4), at(3)],
        Some(at(0)),
        Some(at(8)),
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::LocalFetchFailing));
    assert_eq!(outcome.missed_before_last_sync, 2);
}

#[test]
fn source_unreachable_overrides_app_state_and_is_unhealthy() {
    let outcome = derive_verdict(&input(
        ProviderKind::Local,
        SourceStatus::Unreachable,
        None,
        vec![],
        Some(at(0)),
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::SourceUnreachable);
    assert_eq!(outcome.hint, None);
    assert!(outcome.verdict.is_unhealthy());
}

#[test]
fn source_skipped_is_reported_and_not_unhealthy() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Skipped,
        None,
        vec![],
        Some(at(0)),
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::SourceSkipped);
    assert_eq!(outcome.hint, None);
    assert!(!outcome.verdict.is_unhealthy());
}

#[test]
fn behind_source_when_app_has_no_articles_but_freshrss_source_has_entries() {
    let outcome = derive_verdict(&input(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10), at(4), at(3)],
        None,
        Some(at(8)),
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::FreshrssNotDelivering));
    // Entries at/after (last_success - crawl_allowance) don't count as missed.
    assert_eq!(outcome.missed_before_last_sync, 2);
}

#[test]
fn behind_source_when_app_has_no_articles_but_local_source_has_entries() {
    let outcome = derive_verdict(&input(
        ProviderKind::Local,
        SourceStatus::Fetched,
        Some(at(10)),
        vec![at(10), at(4), at(3)],
        None,
        Some(at(8)),
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::LocalFetchFailing));
    assert_eq!(outcome.missed_before_last_sync, 2);
}

#[test]
fn no_articles_stays_healthy_when_source_has_no_dated_entries_and_app_is_empty() {
    let outcome = derive_verdict(&input(
        ProviderKind::Local,
        SourceStatus::Fetched,
        None,
        vec![],
        None,
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::NoArticles);
    assert_eq!(outcome.hint, None);
    assert!(!outcome.verdict.is_unhealthy());
}

#[test]
fn healthy_when_source_has_no_entries_but_app_already_has_articles() {
    let outcome = derive_verdict(&input(
        ProviderKind::Local,
        SourceStatus::Fetched,
        None,
        vec![],
        Some(at(0)),
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::Healthy);
    assert_eq!(outcome.hint, None);
}

#[test]
fn healthy_when_source_is_within_crawl_allowance_plus_a_long_sync_interval() {
    let outcome = derive_verdict(&input_with_interval(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(5)),
        vec![at(5)],
        Some(at(0)),
        None,
        Duration::hours(12),
    ));
    assert_eq!(outcome.verdict, Verdict::Healthy);
}

#[test]
fn behind_source_when_source_exceeds_crawl_allowance_plus_a_short_sync_interval() {
    let outcome = derive_verdict(&input_with_interval(
        ProviderKind::FreshRss,
        SourceStatus::Fetched,
        Some(at(4)),
        vec![at(4)],
        Some(at(0)),
        None,
        Duration::hours(1),
    ));
    assert_eq!(outcome.verdict, Verdict::BehindSource);
}

#[test]
fn quarantined_account_is_healthy_regardless_of_source_state() {
    let outcome = derive_verdict(&input(
        ProviderKind::Quarantined,
        SourceStatus::Skipped,
        None,
        vec![],
        None,
        None,
    ));
    assert_eq!(outcome.verdict, Verdict::AccountQuarantined);
    assert_eq!(outcome.hint, None);
    assert!(!outcome.verdict.is_unhealthy());
}

#[test]
fn awaiting_first_sync_when_app_is_empty_and_feed_scope_has_never_synced() {
    let outcome = derive_verdict(&VerdictInput {
        feed_scope_synced: false,
        ..input(
            ProviderKind::FreshRss,
            SourceStatus::Fetched,
            Some(at(10)),
            vec![at(10), at(4), at(3)],
            None,
            Some(at(8)),
        )
    });
    assert_eq!(outcome.verdict, Verdict::AwaitingFirstSync);
    assert_eq!(outcome.hint, None);
    assert!(!outcome.verdict.is_unhealthy());
}

#[test]
fn behind_source_when_app_is_empty_but_feed_scope_has_synced_before() {
    let outcome = derive_verdict(&VerdictInput {
        feed_scope_synced: true,
        ..input(
            ProviderKind::FreshRss,
            SourceStatus::Fetched,
            Some(at(10)),
            vec![at(10), at(4), at(3)],
            None,
            Some(at(8)),
        )
    });
    assert_eq!(outcome.verdict, Verdict::BehindSource);
    assert_eq!(outcome.hint, Some(Hint::FreshrssNotDelivering));
}

#[test]
fn verdict_and_hint_strings_are_stable_snake_case() {
    assert_eq!(Verdict::Healthy.as_str(), "healthy");
    assert_eq!(Verdict::BehindSource.as_str(), "behind_source");
    assert_eq!(Verdict::SourceUnreachable.as_str(), "source_unreachable");
    assert_eq!(Verdict::SourceSkipped.as_str(), "source_skipped");
    assert_eq!(Verdict::NoArticles.as_str(), "no_articles");
    assert_eq!(Verdict::AccountQuarantined.as_str(), "account_quarantined");
    assert_eq!(Verdict::AwaitingFirstSync.as_str(), "awaiting_first_sync");
    assert_eq!(
        Hint::FreshrssNotDelivering.as_str(),
        "freshrss_not_delivering"
    );
    assert_eq!(Hint::AwaitingSync.as_str(), "awaiting_sync");
    assert_eq!(Hint::LocalFetchFailing.as_str(), "local_fetch_failing");
}
