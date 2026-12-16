//! Per-account and per-feed GReader sync orchestration: subscriptions, pull
//! entries, push local mutations, apply remote state, recalculate unread
//! counts.
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::Instant;

use tracing::{info, warn};

use crate::domain::account::Account;
use crate::domain::feed::Feed;
use crate::infra::db::connection::DbManager;
use crate::infra::provider::greader::GReaderProvider;
use crate::infra::provider::local::LocalProvider;
use crate::infra::provider::traits::FeedProvider;
#[cfg(test)]
use crate::repository::pending_mutation::PendingMutationType;
use crate::service::app_error::AppError;
use crate::service::sync::warnings::{AccountSyncWarningDetail, AccountSyncWarningKind};

use super::super::state::{
    article_count_for_feed, mark_remote_state_sync_completed, should_pull_remote_state,
};
use super::super::subscriptions::{
    delete_missing_greader_subscriptions, is_provider_managed_greader_feed,
    provider_managed_remote_feed_ids, save_greader_subscriptions,
};
use super::super::unread::reconcile_greader_unread_counts;
use super::super::{
    redacted_feed_host_class, GReaderSession, ProviderSyncOutcome, ProviderSyncWarning,
};
#[cfg(test)]
use super::db::load_pending_mutations_for_account;
use super::db::{
    load_account_feeds, load_feed_ids_missing_last_seen, load_folder_remote_id_map,
    provider_managed_feed_snapshots, recalculate_feed_unread_counts,
    recalculate_single_feed_unread_count, record_feed_last_seen_article_probe,
};
use super::entries::{sync_greader_account_entries, sync_greader_feed_entries};
use super::remote_state::apply_remote_state_with_protection;
use super::GReaderAccountEntriesSyncOutcome;
use crate::service::sync::local_feed::sync_local_feed;

mod pending_mutations;
#[cfg(test)]
mod tests;

use pending_mutations::push_pending_greader_mutations;

/// Recovers unknown activity once per feed, including successful undated probes.
/// Failures retain eligibility; regular entry syncs keep known timestamps current.
async fn backfill_missing_greader_last_seen(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    provider_managed_feeds: &[Feed],
) {
    let missing_feed_ids = match load_feed_ids_missing_last_seen(db, &account.id) {
        Ok(ids) => ids.into_iter().collect::<HashSet<_>>(),
        Err(error) => {
            warn!(
                account_id = %account.id.as_ref(),
                "Failed to load feeds missing last seen article time: {error}"
            );
            return;
        }
    };
    if missing_feed_ids.is_empty() {
        return;
    }

    for feed in provider_managed_feeds
        .iter()
        .filter(|feed| missing_feed_ids.contains(&feed.id))
    {
        let Some(remote_id) = feed.remote_id.as_deref() else {
            continue;
        };
        match provider
            .fetch_first_stream_entry_published_at(remote_id)
            .await
        {
            Ok(published_at) => {
                if let Err(error) =
                    record_feed_last_seen_article_probe(db, &feed.id, published_at.as_ref())
                {
                    warn!(
                        account_id = %account.id.as_ref(),
                        feed_id = %feed.id.as_ref(),
                        "Failed to record last seen article probe: {error}"
                    );
                }
            }
            Err(error) => {
                warn!(
                    account_id = %account.id.as_ref(),
                    feed_id = %feed.id.as_ref(),
                    "Failed to probe first stream entry for last seen backfill: {error}"
                );
            }
        }
    }
}

pub(crate) async fn sync_greader_feed(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &Feed,
    session: &GReaderSession,
) -> Result<ProviderSyncOutcome, AppError> {
    if !is_provider_managed_greader_feed(feed.remote_id.as_deref()) {
        let local_provider = LocalProvider::new();
        sync_local_feed(db, &local_provider, &account.id, feed).await?;
        return Ok(ProviderSyncOutcome::default());
    }

    let article_count_before = article_count_for_feed(db, &feed.id)?;
    let feed_outcome = sync_greader_feed_entries(db, session.provider(), account, feed).await?;
    recalculate_single_feed_unread_count(db, &feed.id)?;
    let article_count_after = article_count_for_feed(db, &feed.id)?;

    let mut warnings = Vec::new();
    if feed_outcome.skipped_entries > 0 {
        warnings.push(ProviderSyncWarning {
            kind: AccountSyncWarningKind::Generic,
            message: format!(
                "Feed '{}' skipped {} entry item(s) during sync.",
                feed.title, feed_outcome.skipped_entries
            ),
            retry_at: None,
            retry_in_seconds: None,
            detail: AccountSyncWarningDetail::FeedSkippedEntries {
                feed_title: feed.title.clone(),
                count: feed_outcome.skipped_entries,
            },
        });
    }
    if article_count_before > 0 && article_count_after == 0 {
        warnings.push(ProviderSyncWarning {
            kind: AccountSyncWarningKind::Generic,
            message: format!(
                "Feed '{}' had {} saved article(s) before sync and 0 after sync.",
                feed.title, article_count_before
            ),
            retry_at: None,
            retry_in_seconds: None,
            detail: AccountSyncWarningDetail::FeedArticlesVanished {
                feed_title: feed.title.clone(),
                count_before: article_count_before,
            },
        });
    }

    Ok(ProviderSyncOutcome { warnings })
}

async fn sync_non_provider_local_feeds(
    db: &Mutex<DbManager>,
    local_provider: &LocalProvider,
    account: &Account,
    feeds: &[Feed],
    warnings: &mut Vec<ProviderSyncWarning>,
) -> Result<(), AppError> {
    for feed in feeds {
        if is_provider_managed_greader_feed(feed.remote_id.as_deref()) {
            continue;
        }
        if let Err(error) = sync_local_feed(db, local_provider, &account.id, feed).await {
            if error.diagnostic_kind() == "persistence" {
                return Err(error);
            }
            warnings.push(ProviderSyncWarning {
                kind: AccountSyncWarningKind::Generic,
                message: format!(
                    "Local feed '{}' failed during provider sync: {error}",
                    feed.title
                ),
                retry_at: None,
                retry_in_seconds: None,
                detail: AccountSyncWarningDetail::LocalFeedSyncFailed {
                    feed_title: feed.title.clone(),
                    message: error.to_string(),
                },
            });
        }
    }
    Ok(())
}

/// Steps 3-7: sync subscriptions, pull entries, push mutations, apply remote state, recalculate unread counts.
pub(crate) async fn sync_greader_feeds(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
) -> Result<ProviderSyncOutcome, AppError> {
    let total_started_at = Instant::now();
    let article_counts_before = provider_managed_feed_snapshots(db, &account.id)?;
    let sync_started_remote_feed_ids = provider_managed_remote_feed_ids(db, &account.id)?;

    let folder_remote_id_map = load_folder_remote_id_map(db, &account.id)?;

    let subscriptions_started_at = Instant::now();
    let remote_subs = provider.get_subscriptions().await?;
    save_greader_subscriptions(
        db,
        account,
        &folder_remote_id_map,
        &remote_subs,
        &sync_started_remote_feed_ids,
    )?;
    let remote_subscription_ids = remote_subs
        .iter()
        .map(|subscription| subscription.remote_id.clone())
        .collect::<HashSet<_>>();
    let deleted_subscription_count =
        delete_missing_greader_subscriptions(db, account, &remote_subscription_ids)?;
    if crate::service::feed_tag_sync::reconcile_subscriptions(db, account.id.as_ref()).is_err() {
        tracing::warn!("Could not match subscription tags after FreshRSS subscription refresh");
    }
    info!(
        account_id = %account.id.as_ref(),
        phase = "subscriptions",
        deleted_subscription_count = deleted_subscription_count,
        elapsed_ms = subscriptions_started_at.elapsed().as_millis() as u64,
        "FreshRSS sync phase completed"
    );

    let feeds = load_account_feeds(db, &account.id)?;

    let local_provider = LocalProvider::new();
    let mut warnings = Vec::new();
    let provider_managed_feeds = feeds
        .iter()
        .filter(|feed| is_provider_managed_greader_feed(feed.remote_id.as_deref()))
        .cloned()
        .collect::<Vec<_>>();
    let feeds_by_remote_id = provider_managed_feeds
        .iter()
        .filter_map(|feed| {
            feed.remote_id
                .clone()
                .map(|remote_id| (remote_id, feed.clone()))
        })
        .collect::<HashMap<_, _>>();

    let account_entries_started_at = Instant::now();
    let mut account_entries_outcome = GReaderAccountEntriesSyncOutcome::default();
    if !feeds_by_remote_id.is_empty() {
        account_entries_outcome =
            sync_greader_account_entries(db, provider, account, &feeds_by_remote_id).await?;
        if account_entries_outcome.skipped_entries > 0 {
            warnings.push(ProviderSyncWarning {
                kind: AccountSyncWarningKind::Generic,
                message: format!(
                    "Account '{}' skipped {} entry item(s) during sync.",
                    account.name, account_entries_outcome.skipped_entries
                ),
                retry_at: None,
                retry_in_seconds: None,
                detail: AccountSyncWarningDetail::AccountSkippedEntries {
                    account_name: account.name.clone(),
                    count: account_entries_outcome.skipped_entries,
                },
            });
        }
    }
    sync_non_provider_local_feeds(db, &local_provider, account, &feeds, &mut warnings).await?;
    info!(
        account_id = %account.id.as_ref(),
        phase = "account_delta_entries",
        elapsed_ms = account_entries_started_at.elapsed().as_millis() as u64,
        feeds_seen = account_entries_outcome.feeds_seen,
        entries_upserted = account_entries_outcome.entries_upserted,
        delta_pages = account_entries_outcome.delta_pages,
        skipped_entries = account_entries_outcome.skipped_entries,
        "FreshRSS sync phase completed"
    );

    let last_seen_started_at = Instant::now();
    backfill_missing_greader_last_seen(db, provider, account, &provider_managed_feeds).await;
    info!(
        account_id = %account.id.as_ref(),
        phase = "last_seen_backfill",
        elapsed_ms = last_seen_started_at.elapsed().as_millis() as u64,
        "FreshRSS sync phase completed"
    );

    let (pushed_read_remote_ids, pushed_starred_remote_ids) =
        push_pending_greader_mutations(db, provider, account, &mut warnings).await?;

    let pull_state_started_at = Instant::now();
    let now = chrono::Utc::now();
    let should_pull_remote_state = should_pull_remote_state(db, &account.id, now)?;
    if should_pull_remote_state {
        let remote_state = provider.pull_state().await?;
        apply_remote_state_with_protection(
            db,
            &account.id,
            &remote_state.read_ids,
            &remote_state.starred_ids,
            &pushed_read_remote_ids,
            &pushed_starred_remote_ids,
        )?;
        mark_remote_state_sync_completed(db, &account.id, now)?;
    }
    info!(
        account_id = %account.id.as_ref(),
        phase = "pull_state",
        elapsed_ms = pull_state_started_at.elapsed().as_millis() as u64,
        skipped = !should_pull_remote_state,
        "FreshRSS sync phase completed"
    );

    recalculate_feed_unread_counts(db, &feeds)?;

    let unread_reconcile_started_at = Instant::now();
    let server_unread_counts = provider.get_unread_count_map().await?;
    let backfilled_feeds = reconcile_greader_unread_counts(
        db,
        provider,
        account,
        &feeds,
        &server_unread_counts,
        &pushed_read_remote_ids,
    )
    .await?;
    info!(
        account_id = %account.id.as_ref(),
        phase = "unread_reconcile",
        elapsed_ms = unread_reconcile_started_at.elapsed().as_millis() as u64,
        backfilled_feeds,
        "FreshRSS sync phase completed"
    );

    let article_counts_after = provider_managed_feed_snapshots(db, &account.id)?;
    for feed in &feeds {
        if !is_provider_managed_greader_feed(feed.remote_id.as_deref()) {
            continue;
        }

        let before_count = article_counts_before
            .get(feed.id.as_ref())
            .map(|snapshot| snapshot.article_count)
            .unwrap_or(0);
        let after_count = article_counts_after
            .get(feed.id.as_ref())
            .map(|snapshot| snapshot.article_count)
            .unwrap_or(0);

        if before_count > 0 && after_count == 0 {
            warn!(
                account_id = %account.id.as_ref(),
                feed_id = %feed.id.as_ref(),
                host_class = redacted_feed_host_class(&feed.url),
                before_count,
                after_count,
                "Sync anomaly: article count dropped after sync"
            );
            warnings.push(ProviderSyncWarning {
                kind: AccountSyncWarningKind::Generic,
                message: format!(
                    "Feed '{}' had {} saved article(s) before sync and 0 after sync.",
                    feed.title, before_count
                ),
                retry_at: None,
                retry_in_seconds: None,
                detail: AccountSyncWarningDetail::FeedArticlesVanished {
                    feed_title: feed.title.clone(),
                    count_before: before_count,
                },
            });
        }
    }

    info!(
        account_id = %account.id.as_ref(),
        accounts = 1,
        feeds_seen = account_entries_outcome.feeds_seen,
        entries_upserted = account_entries_outcome.entries_upserted,
        delta_pages = account_entries_outcome.delta_pages,
        backfilled_feeds,
        warnings = warnings.len(),
        elapsed_ms = total_started_at.elapsed().as_millis() as u64,
        "FreshRSS sync summary"
    );

    Ok(ProviderSyncOutcome { warnings })
}
