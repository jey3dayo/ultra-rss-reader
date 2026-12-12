#[cfg(test)]
use std::collections::{HashMap, HashSet};
#[cfg(test)]
use std::sync::Mutex;
#[cfg(test)]
use std::time::Duration;

#[cfg(test)]
use crate::commands::dto::AppError;
#[cfg(test)]
use crate::domain::account::Account;
#[cfg(test)]
use crate::domain::article::generate_entry_id;
#[cfg(test)]
use crate::domain::article::Article;
#[cfg(test)]
use crate::domain::error::DomainError;
#[cfg(test)]
use crate::domain::feed::Feed;
#[cfg(test)]
use crate::domain::folder::Folder;
#[cfg(test)]
use crate::domain::provider::RemoteFolder;
#[cfg(test)]
use crate::domain::provider::{RemoteSubscription, SyncCursor};
#[cfg(test)]
use crate::domain::types::ArticleId;
#[cfg(test)]
use crate::domain::types::{AccountId, FeedId, FolderId};
#[cfg(test)]
use crate::infra::db::connection::DbManager;
#[cfg(test)]
use crate::infra::db::sqlite_article::SqliteArticleRepository;
#[cfg(test)]
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
#[cfg(test)]
use crate::infra::db::sqlite_folder::SqliteFolderRepository;
#[cfg(test)]
use crate::infra::db::sqlite_pending_mutation::SqlitePendingMutationRepository;
#[cfg(test)]
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
#[cfg(test)]
use crate::infra::keyring_store::{self, CredentialLookupMode};
#[cfg(test)]
use crate::infra::provider::local::LocalProvider;
#[cfg(test)]
use crate::infra::sanitizer;
#[cfg(test)]
use crate::repository::feed::FeedRepository;
#[cfg(test)]
use crate::repository::folder::FolderRepository;
#[cfg(test)]
use crate::repository::pending_mutation::{PendingMutationRepository, PendingMutationType};
#[cfg(test)]
use crate::repository::sync_state::{SyncState, SyncStateRepository, SyncStateScopeKey};
pub(crate) use crate::service::sync::provider_outcome::{ProviderSyncOutcome, ProviderSyncWarning};

mod local;

pub(super) use local::sync_local_feed;

pub(super) use crate::service::sync::freshrss::{repair_greader_remote_state, sync_greader_feed};
pub(crate) use crate::service::sync::freshrss::{GReaderSession, SessionError};

#[cfg(test)]
use crate::service::sync::failure_log::redacted_feed_host_class;
#[cfg(all(test, not(target_os = "macos")))]
use crate::service::sync::freshrss::get_greader_password_with_timeout;
#[cfg(test)]
use crate::service::sync::freshrss::{
    apply_remote_state_with_protection, cursor_from_state, delete_missing_greader_folders,
    delete_missing_greader_subscriptions, deleted_greader_folders_warning,
    dropped_pending_mutation_warning, feed_scope_key, get_greader_password_with_reader,
    is_provider_managed_greader_feed,
    pending_mutation_ids_targeting_provider_managed_greader_feeds, pending_mutation_retry_warning,
    reconcile_greader_unread_counts, resolve_greader_folder_sort_order,
    resolve_greader_subscription_folder_id, save_greader_folders_snapshot,
    save_greader_subscriptions, should_pull_remote_state, sync_greader_account,
    sync_greader_account_entries, sync_greader_account_entries_with_max_pages,
    sync_greader_feed_entries, sync_greader_feed_entries_with_max_pages, sync_state_timestamp_usec,
    update_latest_timestamp_usec,
};
#[cfg(test)]
pub(crate) use crate::service::sync::local_feed::{local_feed_scope_key, local_feed_sync_status};

#[cfg(test)]
mod tests;
