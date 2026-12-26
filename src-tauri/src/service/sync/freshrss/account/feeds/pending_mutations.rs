use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use tracing::warn;

use super::super::super::subscriptions::{
    pending_mutation_ids_targeting_provider_managed_greader_feeds, pending_mutation_log_contexts,
};
use crate::domain::account::Account;
use crate::domain::error::DomainError;
use crate::domain::provider::{greader_entry_key, Mutation};
use crate::domain::types::FeedId;
use crate::infra::db::connection::DbManager;
use crate::infra::provider::greader::{GReaderProvider, EDIT_TAG_BATCH_SIZE};
use crate::infra::provider::traits::FeedProvider;
use crate::repository::pending_mutation::{
    PendingMutation, PendingMutationAxis, PendingMutationType,
};
use crate::service::app_error::AppError;
use crate::service::sync::provider_outcome::ProviderSyncWarning;

use super::super::db::{delete_pending_mutations, load_pending_mutations_for_account};
use super::super::warnings::{dropped_pending_mutation_warning, pending_mutation_retry_warning};

pub(super) async fn push_pending_greader_mutations(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    warnings: &mut Vec<ProviderSyncWarning>,
) -> Result<(Vec<String>, Vec<String>), AppError> {
    let pending_mutations = load_pending_mutations_for_account(db, &account.id)?;
    let provider_managed_pending_mutation_ids =
        pending_mutation_ids_targeting_provider_managed_greader_feeds(db, &account.id)?;
    let pending_mutation_contexts = pending_mutation_log_contexts(db, &account.id)?;
    let mut pending_warnings = HashMap::new();

    let mut eligible = drop_non_greader_pending_mutations(
        db,
        account,
        &pending_mutations,
        &provider_managed_pending_mutation_ids,
        &pending_mutation_contexts,
        &mut pending_warnings,
    )?;

    let superseded_ids = retain_latest_pending_greader_mutations(&mut eligible);
    for ids in superseded_ids.chunks(EDIT_TAG_BATCH_SIZE) {
        delete_pending_mutations(db, ids)?;
    }

    let (pushed_read_remote_ids, pushed_starred_remote_ids) = push_eligible_greader_mutations(
        db,
        provider,
        account,
        eligible,
        &pending_mutation_contexts,
        &mut pending_warnings,
    )
    .await?;

    warnings.extend(
        pending_mutations
            .iter()
            .filter_map(|pm| pending_warnings.remove(&pm.id?)),
    );
    Ok((pushed_read_remote_ids, pushed_starred_remote_ids))
}

type PendingGReaderMutation<'a> = (i64, &'a PendingMutation);
type PendingMutationContexts = HashMap<i64, (FeedId, &'static str)>;

fn greader_log_context(contexts: &PendingMutationContexts, id: i64) -> (&str, &'static str) {
    contexts
        .get(&id)
        .map(|(feed_id, host_class)| (feed_id.as_ref(), *host_class))
        .unwrap_or(("unknown", "invalid"))
}

fn drop_non_greader_pending_mutations<'a>(
    db: &Mutex<DbManager>,
    account: &Account,
    pending_mutations: &'a [PendingMutation],
    provider_managed_ids: &HashSet<i64>,
    contexts: &PendingMutationContexts,
    pending_warnings: &mut HashMap<i64, ProviderSyncWarning>,
) -> Result<Vec<PendingGReaderMutation<'a>>, AppError> {
    let mut eligible = Vec::new();
    for pm in pending_mutations {
        let Some(pending_mutation_id) = pm.id else {
            continue;
        };
        if provider_managed_ids.contains(&pending_mutation_id) {
            eligible.push((pending_mutation_id, pm));
            continue;
        }
        let (feed_id, host_class) = greader_log_context(contexts, pending_mutation_id);
        warn!(
            account_id = %account.id.as_ref(),
            feed_id,
            host_class,
            mutation_type = pm.mutation_type.as_str(),
            reason = "non_greader_feed",
            "Dropping pending mutation"
        );
        pending_warnings.insert(
            pending_mutation_id,
            dropped_pending_mutation_warning(pm.mutation_type),
        );
        delete_pending_mutations(db, &[pending_mutation_id])?;
    }
    Ok(eligible)
}

async fn push_eligible_greader_mutations(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    eligible: Vec<PendingGReaderMutation<'_>>,
    contexts: &PendingMutationContexts,
    pending_warnings: &mut HashMap<i64, ProviderSyncWarning>,
) -> Result<(Vec<String>, Vec<String>), AppError> {
    let mut pushed_read_remote_ids = Vec::new();
    let mut pushed_starred_remote_ids = Vec::new();
    for (mutation_type, group) in group_pending_greader_mutations(eligible) {
        let pushed_remote_ids = match mutation_type.axis() {
            PendingMutationAxis::ReadState => &mut pushed_read_remote_ids,
            PendingMutationAxis::StarState => &mut pushed_starred_remote_ids,
        };
        for batch in group.chunks(EDIT_TAG_BATCH_SIZE) {
            pushed_remote_ids.extend(
                push_greader_mutation_batch(
                    db,
                    provider,
                    account,
                    mutation_type,
                    batch,
                    contexts,
                    pending_warnings,
                )
                .await?,
            );
        }
    }
    Ok((pushed_read_remote_ids, pushed_starred_remote_ids))
}

async fn push_greader_mutation_batch(
    db: &Mutex<DbManager>,
    provider: &GReaderProvider,
    account: &Account,
    mutation_type: PendingMutationType,
    batch: &[PendingGReaderMutation<'_>],
    contexts: &PendingMutationContexts,
    pending_warnings: &mut HashMap<i64, ProviderSyncWarning>,
) -> Result<Vec<String>, AppError> {
    let mutations = batch
        .iter()
        .map(|(_, pm)| provider_mutation_for(mutation_type, &pm.remote_entry_id))
        .collect::<Vec<_>>();
    match provider.push_mutations(&mutations).await {
        Ok(()) => {
            let ids = batch.iter().map(|(id, _)| *id).collect::<Vec<_>>();
            delete_pending_mutations(db, &ids)?;
            Ok(batch
                .iter()
                .map(|(_, pm)| pm.remote_entry_id.clone())
                .collect())
        }
        Err(error) => {
            record_greader_batch_failure(
                account,
                mutation_type,
                batch,
                &error,
                contexts,
                pending_warnings,
            );
            Ok(Vec::new())
        }
    }
}

fn record_greader_batch_failure(
    account: &Account,
    mutation_type: PendingMutationType,
    batch: &[PendingGReaderMutation<'_>],
    error: &DomainError,
    contexts: &PendingMutationContexts,
    pending_warnings: &mut HashMap<i64, ProviderSyncWarning>,
) {
    let error_kind = AppError::diagnostic_kind_for_domain(error);
    for (id, _) in batch {
        let (feed_id, host_class) = greader_log_context(contexts, *id);
        log::warn!(
            target: "sync",
            "event=pending-mutation-retry provider=freshrss mutation_type={} error_kind={error_kind}",
            mutation_type.as_str()
        );
        warn!(
            account_id = %account.id.as_ref(),
            feed_id,
            host_class,
            mutation_type = mutation_type.as_str(),
            reason = "provider_error",
            "Failed to push pending mutation; will retry next sync"
        );
        pending_warnings.insert(*id, pending_mutation_retry_warning(mutation_type));
    }
}

fn retain_latest_pending_greader_mutations(
    pending: &mut Vec<PendingGReaderMutation<'_>>,
) -> Vec<i64> {
    let mut read_entries = HashSet::new();
    let mut starred_entries = HashSet::new();
    let mut superseded_ids = Vec::new();
    pending.reverse();
    pending.retain(|(id, pm)| {
        let entries = match pm.mutation_type.axis() {
            PendingMutationAxis::ReadState => &mut read_entries,
            PendingMutationAxis::StarState => &mut starred_entries,
        };
        let is_latest = entries.insert(greader_entry_key(&pm.remote_entry_id));
        if !is_latest {
            superseded_ids.push(*id);
        }
        is_latest
    });
    pending.reverse();
    superseded_ids
}

fn group_pending_greader_mutations(
    pending: Vec<PendingGReaderMutation<'_>>,
) -> Vec<(PendingMutationType, Vec<PendingGReaderMutation<'_>>)> {
    let mut groups = Vec::<(PendingMutationType, Vec<_>)>::new();
    for (id, pm) in pending {
        let group = groups
            .iter_mut()
            .find(|(kind, _)| *kind == pm.mutation_type);
        match group {
            Some((_, group)) => group.push((id, pm)),
            None => groups.push((pm.mutation_type, vec![(id, pm)])),
        }
    }
    groups
}

fn provider_mutation_for(mutation_type: PendingMutationType, remote_entry_id: &str) -> Mutation {
    let remote_entry_id = remote_entry_id.to_string();
    match mutation_type {
        PendingMutationType::MarkRead => Mutation::MarkRead { remote_entry_id },
        PendingMutationType::MarkUnread => Mutation::MarkUnread { remote_entry_id },
        PendingMutationType::Star => Mutation::SetStarred {
            remote_entry_id,
            starred: true,
        },
        PendingMutationType::Unstar => Mutation::SetStarred {
            remote_entry_id,
            starred: false,
        },
    }
}
