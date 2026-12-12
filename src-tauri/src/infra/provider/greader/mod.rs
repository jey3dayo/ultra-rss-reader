mod fever;
mod http;
mod stream;
mod stream_subscriptions;
mod stream_types;

use async_trait::async_trait;
use std::fmt;

#[cfg(test)]
use super::http_defaults;
use super::traits::{Credentials, FeedProvider};
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::provider::*;

#[cfg(test)]
use crate::infra::feed_discovery::validate_discovery_url;
#[cfg(test)]
use chrono::{DateTime, Utc};
pub(crate) use fever::FeverFeedLastSuccess;
pub(crate) use stream::{UnreadPullResult, UnreadPullTermination};
#[cfg(test)]
use stream_types::{
    normalize_item_id, normalize_label_remote_id, valid_item_cursor_timestamp_usec, GReaderItem,
    GReaderLink, GReaderOrigin,
};

// --- Constants ---

const STATE_READ: &str = "user/-/state/com.google/read";
const STATE_STARRED: &str = "user/-/state/com.google/starred";
const STATE_READING_LIST: &str = "user/-/state/com.google/reading-list";
const LABEL_PREFIX: &str = "user/-/label/";
const STREAM_CONTENTS_LIMIT: u32 = 200;
pub(crate) const EDIT_TAG_BATCH_SIZE: usize = 200;
const STREAM_IDS_LIMIT: u32 = 10000;
pub(crate) const G_READER_MAX_PAGES: usize = 100;
pub(crate) const G_READER_MAX_ENTRY_PAGES: usize = 1_000;
const G_READER_MAX_STREAM_IDS: usize = 50_000;

// --- Provider ---

/// Generic Google Reader API provider for GReader-compatible services.
pub struct GReaderProvider {
    kind: ProviderKind,
    /// Base URL for API calls (e.g., "http://server/api/greader.php")
    api_base: String,
    /// Base URL for authentication (e.g., "http://server/api/greader.php")
    auth_base: String,
    // Keep setup failures for legacy infallible constructors so the first
    // provider operation returns the error instead of silently using a default client.
    http_client: Result<reqwest::Client, DomainError>,
    auth_token: Option<String>,
    /// MD5 of `username:password` for the FreshRSS Fever API, derived at
    /// ClientLogin time. Kept only in memory, like `auth_token`.
    fever_api_key: Option<String>,
    #[cfg(test)]
    mock_http_transport: bool,
    cloudflare_access: Option<crate::infra::keyring_store::cloudflare_access::CloudflareAccess>,
}

impl fmt::Debug for GReaderProvider {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("GReaderProvider")
            .field("kind", &self.kind)
            .field("api_base", &"[redacted]")
            .field("auth_base", &"[redacted]")
            .field(
                "auth_token",
                &self.auth_token.as_ref().map(|_| "[redacted]"),
            )
            .field(
                "fever_api_key",
                &self.fever_api_key.as_ref().map(|_| "[redacted]"),
            )
            .finish_non_exhaustive()
    }
}

pub(crate) enum ClientLoginError {
    CredentialsRejected(DomainError),
    Other(DomainError),
}

impl From<DomainError> for ClientLoginError {
    fn from(error: DomainError) -> Self {
        Self::Other(error)
    }
}

impl GReaderProvider {
    pub(crate) async fn pull_unread_entries_for_feed(
        &self,
        remote_id: &str,
        cursor: Option<SyncCursor>,
    ) -> DomainResult<UnreadPullResult> {
        stream::pull_unread_entries_for_feed(self, remote_id, cursor).await
    }
}

/// Simple percent-encoding for URL form values.
pub(super) fn urlencoded(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                String::from(b as char)
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[async_trait]
impl FeedProvider for GReaderProvider {
    fn kind(&self) -> ProviderKind {
        self.kind.clone()
    }

    fn capabilities(&self) -> ProviderCapabilities {
        self.kind.capabilities()
    }

    async fn authenticate(&mut self, credentials: &Credentials) -> DomainResult<()> {
        self.authenticate_with_client_login(credentials)
            .await
            .map_err(|error| match error {
                ClientLoginError::CredentialsRejected(error) | ClientLoginError::Other(error) => {
                    error
                }
            })
    }

    async fn get_subscriptions(&self) -> DomainResult<Vec<RemoteSubscription>> {
        self.get_subscriptions_impl().await
    }

    async fn get_folders(&self) -> DomainResult<Vec<RemoteFolder>> {
        self.get_folders_impl().await
    }

    async fn pull_entries(
        &self,
        scope: PullScope,
        cursor: Option<SyncCursor>,
    ) -> DomainResult<PullResult> {
        self.pull_entries_impl(scope, cursor).await
    }

    async fn pull_state(&self) -> DomainResult<RemoteState> {
        self.pull_state_impl().await
    }

    async fn push_mutations(&self, mutations: &[Mutation]) -> DomainResult<()> {
        self.push_mutations_impl(mutations).await
    }

    async fn create_subscription(
        &self,
        url: &str,
        folder: Option<&str>,
    ) -> DomainResult<RemoteSubscription> {
        self.create_subscription_impl(url, folder).await
    }

    async fn delete_subscription(&self, id: &FeedIdentifier) -> DomainResult<()> {
        self.delete_subscription_impl(id).await
    }

    async fn edit_subscription(
        &self,
        remote_id: &str,
        title: Option<&str>,
        add_folder_label: Option<&str>,
        remove_folder_label: Option<&str>,
    ) -> DomainResult<()> {
        self.edit_subscription_impl(remote_id, title, add_folder_label, remove_folder_label)
            .await
    }
}

#[cfg(test)]
mod access_tests;
#[cfg(test)]
mod tests;
