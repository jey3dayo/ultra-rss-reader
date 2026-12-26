use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use crate::domain::account::Account;
use crate::domain::article::Article;
use crate::domain::feed::Feed;
use crate::domain::provider::{greader_entry_key, RemoteEntry, SyncCursor};
use crate::domain::types::FeedId;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_article::mark_muted_unread_as_read_for_feed_with_conn;
use crate::infra::db::sqlite_article::SqliteArticleRepository;
use crate::infra::db::sqlite_feed::{unread_counts_for_feed_ids_with_conn, SqliteFeedRepository};
use crate::infra::provider::greader::{GReaderProvider, UnreadPullTermination};
use crate::repository::article::ArticleMutationRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::sync_state::{SyncState, SyncStateScopeKey};
use crate::service::app_error::lock_db;
use crate::service::app_error::AppError;

use super::redacted_feed_host_class;
use super::subscriptions::is_provider_managed_greader_feed;
use crate::service::article_materializer::article_from_remote_entry;

mod snapshot;
use snapshot::*;

const MAX_UNREAD_RECONCILE_PAGES: usize = 100;
// GReader returns at most 200 stream entries per page and this path accepts at
// most 100 pages, so 20,000 entries is the effective upper bound.
const MAX_UNREAD_RECONCILE_ENTRIES: usize = 20_000;
// Each drift check costs at least two requests. With the default one-hour sync
// interval, a 24-hour cooldown and three-feed cap bound the extra work.
const GREADER_UNREAD_DRIFT_CHECK_COOLDOWN_MINUTES: i64 = 24 * 60;
const MAX_UNREAD_DRIFT_CHECKS_PER_SYNC: usize = 3;

enum ReconcileOutcome {
    Applied,
    SkippedIncomplete,
}

struct CompleteUnreadSnapshot {
    ids: HashSet<String>,
    articles: Vec<Article>,
    pages: usize,
    entries: usize,
}

enum UnreadSnapshot {
    Complete(CompleteUnreadSnapshot),
    Incomplete,
}

struct ReconcileTarget<'a> {
    feed: &'a Feed,
    server_unread_count: i32,
    drift_check: bool,
}

pub(crate) async fn reconcile_greader_unread_counts(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    feeds: &[Feed],
    server_unread_counts: &HashMap<String, i32>,
    extra_protected_read_ids: &[String],
) -> Result<usize, AppError> {
    let target_feeds = select_provider_managed_feeds(feeds);
    if target_feeds.is_empty() {
        return Ok(0);
    }

    let target_feed_ids: Vec<FeedId> = target_feeds.iter().map(|feed| feed.id.clone()).collect();
    let local_unread_counts = fetch_local_unread_counts(db, &target_feed_ids)?;
    let now = chrono::Utc::now();
    let targets = select_reconcile_targets(
        db,
        account,
        &target_feeds,
        server_unread_counts,
        &local_unread_counts,
        now,
    )?;
    let (backfilled_feeds, first_error) = reconcile_targets(
        db,
        provider,
        account,
        &targets,
        extra_protected_read_ids,
        &local_unread_counts,
        now,
    )
    .await;

    // Single batched recalculate for all target feeds instead of one lock_db
    // round trip per feed (see quality audit #3: feed-count x2-3 lock acquisitions).
    {
        let db_guard = lock_db(db)?;
        let feed_repo = SqliteFeedRepository::new(db_guard.writer());
        feed_repo.recalculate_unread_counts(&target_feed_ids)?;
    }

    if let Some(error) = first_error {
        return Err(error);
    }

    Ok(backfilled_feeds)
}

fn select_provider_managed_feeds(feeds: &[Feed]) -> Vec<&Feed> {
    feeds
        .iter()
        .filter(|feed| is_provider_managed_greader_feed(feed.remote_id.as_deref()))
        .collect()
}

enum FeedReconcileSelection<'a> {
    Mismatch(ReconcileTarget<'a>),
    DriftCandidate(chrono::DateTime<chrono::Utc>, &'a Feed, i32),
    Skip,
}

fn select_reconcile_targets<'a>(
    db: &Mutex<DbManager>,
    account: &Account,
    target_feeds: &[&'a Feed],
    server_unread_counts: &HashMap<String, i32>,
    local_unread_counts: &HashMap<FeedId, i32>,
    now: chrono::DateTime<chrono::Utc>,
) -> Result<Vec<ReconcileTarget<'a>>, AppError> {
    let mut mismatch_targets = Vec::new();
    let mut drift_candidates = Vec::new();
    for feed in target_feeds {
        match classify_reconcile_feed(
            db,
            account,
            feed,
            server_unread_counts,
            local_unread_counts,
            now,
        )? {
            FeedReconcileSelection::Mismatch(target) => mismatch_targets.push(target),
            FeedReconcileSelection::DriftCandidate(last_checked_at, feed, server_unread_count) => {
                drift_candidates.push((last_checked_at, feed, server_unread_count));
            }
            FeedReconcileSelection::Skip => {}
        }
    }

    drift_candidates.sort_by_key(|(last_checked_at, _, _)| *last_checked_at);
    let mut targets = mismatch_targets;
    targets.extend(
        drift_candidates
            .into_iter()
            .take(MAX_UNREAD_DRIFT_CHECKS_PER_SYNC)
            .map(|(_, feed, server_unread_count)| ReconcileTarget {
                feed,
                server_unread_count,
                drift_check: true,
            }),
    );
    Ok(targets)
}

fn classify_reconcile_feed<'a>(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &'a Feed,
    server_unread_counts: &HashMap<String, i32>,
    local_unread_counts: &HashMap<FeedId, i32>,
    now: chrono::DateTime<chrono::Utc>,
) -> Result<FeedReconcileSelection<'a>, AppError> {
    let Some(remote_id) = feed.remote_id.as_deref() else {
        return Ok(FeedReconcileSelection::Skip);
    };
    let Some(server_unread_count) = server_unread_counts.get(remote_id).copied() else {
        tracing::warn!(
            account_id = %account.id.as_ref(),
            feed_id = %feed.id.as_ref(),
            host_class = redacted_feed_host_class(&feed.url),
            reason = "missing_unread_count",
            page = 0,
            entries = 0,
            "GReader unread count was missing; skipping unread reconciliation"
        );
        return Ok(FeedReconcileSelection::Skip);
    };
    let local_unread_count = local_unread_counts.get(&feed.id).copied().unwrap_or(0);
    if server_unread_count != local_unread_count {
        return Ok(FeedReconcileSelection::Mismatch(ReconcileTarget {
            feed,
            server_unread_count,
            drift_check: false,
        }));
    }
    let last_checked_at = load_unread_drift_check_at(db, &account.id, remote_id)?
        .unwrap_or(chrono::DateTime::<chrono::Utc>::UNIX_EPOCH);
    if now.signed_duration_since(last_checked_at)
        < chrono::Duration::minutes(GREADER_UNREAD_DRIFT_CHECK_COOLDOWN_MINUTES)
    {
        return Ok(FeedReconcileSelection::Skip);
    }
    Ok(FeedReconcileSelection::DriftCandidate(
        last_checked_at,
        feed,
        server_unread_count,
    ))
}

async fn reconcile_targets(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    targets: &[ReconcileTarget<'_>],
    extra_protected_read_ids: &[String],
    local_unread_counts: &HashMap<FeedId, i32>,
    now: chrono::DateTime<chrono::Utc>,
) -> (usize, Option<AppError>) {
    let mut backfilled_feeds = 0usize;
    let mut first_error: Option<AppError> = None;
    for target in targets {
        match reconcile_target(
            db,
            provider,
            account,
            target,
            extra_protected_read_ids,
            local_unread_counts,
            now,
        )
        .await
        {
            Ok(backfilled) => backfilled_feeds += usize::from(backfilled),
            Err(error) => {
                first_error = Some(error);
                break;
            }
        }
    }
    (backfilled_feeds, first_error)
}

async fn reconcile_target(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    target: &ReconcileTarget<'_>,
    extra_protected_read_ids: &[String],
    local_unread_counts: &HashMap<FeedId, i32>,
    now: chrono::DateTime<chrono::Utc>,
) -> Result<bool, AppError> {
    let mut reconcile_outcome = ReconcileOutcome::SkippedIncomplete;
    let reconcile_result = reconcile_greader_unread_state_for_feed(
        db,
        provider,
        account,
        target.feed,
        target.server_unread_count,
        extra_protected_read_ids,
        &mut reconcile_outcome,
    )
    .await;
    let backfilled = match reconcile_result {
        Ok(()) => {
            matches!(reconcile_outcome, ReconcileOutcome::Applied)
                && is_backfill_target(target, local_unread_counts)
        }
        Err(_) if target.drift_check => {
            tracing::warn!(
                account_id = %account.id.as_ref(),
                feed_id = %target.feed.id.as_ref(),
                host_class = redacted_feed_host_class(&target.feed.url),
                reason = "unread_drift_check_failed",
                "GReader unread drift check failed; continuing account sync"
            );
            false
        }
        Err(error) => return Err(error),
    };
    if target.drift_check {
        if let Some(remote_id) = target.feed.remote_id.as_deref() {
            // Always advance the rotation, including incomplete snapshots and failed
            // checks: neither is fixed by an immediate retry, and leaving the timestamp
            // unset would let one feed consume all three slots on every sync.
            mark_unread_drift_check_completed(db, &account.id, remote_id, now)?;
        }
    }
    Ok(backfilled)
}

fn is_backfill_target(
    target: &ReconcileTarget<'_>,
    local_unread_counts: &HashMap<FeedId, i32>,
) -> bool {
    !target.drift_check
        && target.server_unread_count
            > local_unread_counts
                .get(&target.feed.id)
                .copied()
                .unwrap_or(0)
}

fn load_unread_drift_check_at(
    db: &Mutex<DbManager>,
    account_id: &crate::domain::types::AccountId,
    remote_id: &str,
) -> Result<Option<chrono::DateTime<chrono::Utc>>, AppError> {
    let scope_key = SyncStateScopeKey::greader_unread_drift(remote_id);
    let state = super::state::load_sync_state(db, account_id, &scope_key)?;
    Ok(state
        .and_then(|state| state.last_success_at)
        .and_then(|value| chrono::DateTime::parse_from_rfc3339(&value).ok())
        .map(|value| value.with_timezone(&chrono::Utc)))
}

fn mark_unread_drift_check_completed(
    db: &Mutex<DbManager>,
    account_id: &crate::domain::types::AccountId,
    remote_id: &str,
    now: chrono::DateTime<chrono::Utc>,
) -> Result<(), AppError> {
    super::state::save_sync_state(
        db,
        &SyncState {
            account_id: account_id.clone(),
            scope_key: SyncStateScopeKey::greader_unread_drift(remote_id).as_string(),
            timestamp_usec: Some(now.timestamp_micros()),
            continuation: None,
            etag: None,
            last_modified: None,
            last_success_at: Some(now.to_rfc3339()),
            last_error: None,
            error_count: 0,
            next_retry_at: None,
        },
    )
}

fn fetch_local_unread_counts(
    db: &Mutex<DbManager>,
    feed_ids: &[FeedId],
) -> Result<HashMap<FeedId, i32>, AppError> {
    if feed_ids.is_empty() {
        return Ok(HashMap::new());
    }

    let db_guard = lock_db(db)?;
    unread_counts_for_feed_ids_with_conn(db_guard.reader(), feed_ids).map_err(AppError::from)
}

async fn reconcile_greader_unread_state_for_feed(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    feed: &Feed,
    server_unread_count: i32,
    extra_protected_read_ids: &[String],
    outcome: &mut ReconcileOutcome,
) -> Result<(), AppError> {
    let unread_snapshot =
        match fetch_greader_unread_entries_for_feed(provider, account, feed, server_unread_count)
            .await?
        {
            UnreadSnapshot::Complete(snapshot) => snapshot,
            // A partial unread snapshot is intentionally a successful no-op. The
            // structured warning emitted at the failure boundary makes this
            // skipped outcome observable without overwriting local read state from
            // an incomplete remote snapshot.
            UnreadSnapshot::Incomplete => {
                *outcome = ReconcileOutcome::SkippedIncomplete;
                return Ok(());
            }
        };

    // Keep article materialization and pending-mutation protection under the
    // same lock as the read-state transaction. This preserves the lock
    // contract while avoiding a stale window between snapshot confirmation
    // and apply.
    let db_guard = lock_db(db)?;
    if !unread_snapshot.articles.is_empty() {
        let article_repo = SqliteArticleRepository::new(db_guard.writer());
        article_repo.upsert(&unread_snapshot.articles)?;
        let candidate_ids = unread_snapshot
            .articles
            .iter()
            .map(|article| article.id.clone())
            .collect::<Vec<_>>();
        article_repo.mark_muted_unread_as_read(&account.id, Some(&candidate_ids))?;
    }

    let (mut pending_read_remote_ids, _pending_starred_remote_ids) =
        super::pending_remote_ids_by_axis(db_guard.reader(), &account.id)?;
    pending_read_remote_ids.extend(extra_protected_read_ids.iter().cloned());
    let pending_read_keys: HashSet<_> = pending_read_remote_ids
        .iter()
        .map(|id| greader_entry_key(id))
        .collect();

    // Pending-mutation protection is re-read inside the same lock as the
    // is_read UPDATE below (see .claude/rules/remote-state-reconciliation.md):
    // reading it in an earlier, separate lock acquisition would leave a
    // window where a user's local read-mark, made between the two locks,
    // gets reverted to the stale remote state. Reuses the same blessed
    // reader as `apply_remote_state_with_protection` (only the read axis is
    // relevant here; unread reconcile does not touch star state).
    let tx = db_guard
        .writer()
        .unchecked_transaction()
        .map_err(crate::domain::error::DomainError::from)
        .map_err(AppError::from)?;
    let rows = {
        let mut stmt = tx
            .prepare(
                "SELECT id, remote_id
             FROM articles
             WHERE feed_id = ?1 AND remote_id IS NOT NULL",
            )
            .map_err(crate::domain::error::DomainError::from)
            .map_err(AppError::from)?;
        let rows = stmt
            .query_map(rusqlite::params![feed.id.as_ref()], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(crate::domain::error::DomainError::from)
            .map_err(AppError::from)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(crate::domain::error::DomainError::from)
            .map_err(AppError::from)?;
        rows
    };

    {
        let mut update_stmt = tx
            .prepare("UPDATE articles SET is_read = ?1 WHERE id = ?2")
            .map_err(crate::domain::error::DomainError::from)
            .map_err(AppError::from)?;
        for (article_id, remote_id) in rows {
            if !pending_read_keys.is_empty()
                && pending_read_keys.contains(&greader_entry_key(&remote_id))
            {
                continue;
            }
            update_stmt
                .execute(rusqlite::params![
                    !unread_snapshot.ids.contains(&remote_id),
                    article_id
                ])
                .map_err(crate::domain::error::DomainError::from)
                .map_err(AppError::from)?;
        }
    }

    tx.commit()
        .map_err(crate::domain::error::DomainError::from)
        .map_err(AppError::from)?;

    mark_muted_unread_as_read_for_feed_with_conn(db_guard.writer(), &account.id, &feed.id)?;

    *outcome = ReconcileOutcome::Applied;
    Ok(())
}

#[cfg(test)]
mod tests;
