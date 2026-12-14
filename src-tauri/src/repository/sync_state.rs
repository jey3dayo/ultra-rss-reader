use crate::domain::error::DomainResult;
use crate::domain::types::{AccountId, FeedId};

const WEAK_ETAG_PREFIX: &str = "W/";
pub const HTTP_CACHE_VALIDATOR_MAX_BYTES: usize = 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyncStateScopeKey {
    Scheduler,
    GReaderAccountAll,
    GReaderRemoteStateFull,
    GReaderUnreadDrift(String),
    Feed(String),
    LocalFeed(String),
    FeverFeed(String),
    Raw(String),
    LegacyRaw(String),
}

impl SyncStateScopeKey {
    pub fn scheduler() -> Self {
        Self::Scheduler
    }

    pub fn greader_account_all() -> Self {
        Self::GReaderAccountAll
    }

    pub fn greader_remote_state_full() -> Self {
        Self::GReaderRemoteStateFull
    }

    pub fn greader_unread_drift(remote_id: impl Into<String>) -> Self {
        Self::GReaderUnreadDrift(remote_id.into())
    }

    pub fn feed(remote_id: impl Into<String>) -> Self {
        Self::Feed(remote_id.into())
    }

    pub fn local_feed(feed_id: &FeedId, feed_url: &str) -> Self {
        Self::LocalFeed(format!("{}:{feed_url}", hex::encode(feed_id.as_ref())))
    }

    pub fn previous_local_feed_url(feed_url: &str) -> Self {
        Self::LegacyRaw(format!("local_feed_url:{feed_url}"))
    }

    pub fn legacy_local_feed_for_lookup(feed_url: &str) -> Option<Self> {
        let url = reqwest::Url::parse(feed_url).ok()?;
        (matches!(url.scheme(), "http" | "https")
            && url.query().is_none()
            && url.fragment().is_none()
            && url.as_str() == feed_url)
            .then(|| Self::LegacyRaw(format!("local_feed:{feed_url}")))
    }

    pub fn legacy_local_feed(feed_url: &str) -> Self {
        let Ok(mut url) = reqwest::Url::parse(feed_url) else {
            return Self::LegacyRaw(format!("local_feed:{feed_url}"));
        };
        url.set_fragment(None);
        if url.query().is_some() {
            let mut pairs = url.query_pairs().into_owned().collect::<Vec<_>>();
            pairs.sort();
            url.query_pairs_mut().clear().extend_pairs(pairs);
        }
        Self::LegacyRaw(format!("local_feed:{url}"))
    }

    pub fn fever_feed(feed_id: impl Into<String>) -> Self {
        Self::FeverFeed(feed_id.into())
    }

    pub fn raw(scope_key: impl Into<String>) -> Self {
        Self::Raw(scope_key.into())
    }

    pub fn as_string(&self) -> String {
        match self {
            Self::Scheduler => "scheduler".to_string(),
            Self::GReaderAccountAll => "account:greader:all".to_string(),
            Self::GReaderRemoteStateFull => "account:greader:remote-state-full".to_string(),
            Self::GReaderUnreadDrift(remote_id) => {
                format!("account:greader:unread-drift:{remote_id}")
            }
            Self::Feed(remote_id) => format!("feed:{remote_id}"),
            Self::LocalFeed(subscription) => format!("local_feed_subscription:{subscription}"),
            Self::FeverFeed(feed_id) => format!("fever_feed:{feed_id}"),
            Self::Raw(scope_key) => format!("raw:{scope_key}"),
            Self::LegacyRaw(scope_key) => scope_key.clone(),
        }
    }
}

pub fn normalize_http_etag_validator(value: Option<String>) -> Option<String> {
    let value = value?.trim().to_string();
    if value.is_empty()
        || value.len() > HTTP_CACHE_VALIDATOR_MAX_BYTES
        || value.contains(['\r', '\n'])
    {
        return None;
    }

    let strong = value
        .strip_prefix(WEAK_ETAG_PREFIX)
        .or_else(|| value.strip_prefix("w/"))
        .unwrap_or(value.as_str());
    if strong.len() >= 2 && strong.starts_with('"') && strong.ends_with('"') {
        return Some(value);
    }

    None
}

pub fn normalize_http_last_modified_validator(value: Option<String>) -> Option<String> {
    let value = value?.trim().to_string();
    if value.is_empty()
        || value.len() > HTTP_CACHE_VALIDATOR_MAX_BYTES
        || value.contains(['\r', '\n'])
    {
        return None;
    }

    chrono::DateTime::parse_from_rfc2822(&value)
        .ok()
        .map(|_| value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_feed_scope_key_round_trips_the_stored_url() {
        let url = "HTTPS://Example.COM:443/feed.xml?z=last&a=first&a=again#fragment";
        let scope = SyncStateScopeKey::local_feed(&FeedId("feed".into()), url);

        assert_eq!(
            scope.as_string(),
            format!("local_feed_subscription:66656564:{url}")
        );
        assert_eq!(SyncStateScopeKey::from(scope.as_string()), scope);
    }

    #[test]
    fn local_feed_scope_key_keeps_http_and_https_distinct() {
        assert_ne!(
            SyncStateScopeKey::local_feed(&FeedId("feed".into()), "http://example.com/feed.xml")
                .as_string(),
            SyncStateScopeKey::local_feed(&FeedId("feed".into()), "https://example.com/feed.xml")
                .as_string()
        );
    }

    #[test]
    fn local_feed_scope_key_keeps_unparseable_stored_url() {
        assert_eq!(
            SyncStateScopeKey::local_feed(&FeedId("feed".into()), "not a url").as_string(),
            "local_feed_subscription:66656564:not a url"
        );
    }

    #[test]
    fn greader_unread_drift_scope_key_round_trips_without_feed_collision() {
        let key = SyncStateScopeKey::greader_unread_drift("feed/remote");
        assert_eq!(key.as_string(), "account:greader:unread-drift:feed/remote");
        assert_eq!(
            SyncStateScopeKey::from(key.as_string()),
            SyncStateScopeKey::greader_unread_drift("feed/remote")
        );
        assert_ne!(key, SyncStateScopeKey::feed("feed/remote"));
    }

    #[test]
    fn http_etag_validator_accepts_quoted_strong_and_weak_values() {
        assert_eq!(
            normalize_http_etag_validator(Some(" \"strong\" ".to_string())).as_deref(),
            Some("\"strong\"")
        );
        assert_eq!(
            normalize_http_etag_validator(Some("W/\"weak\"".to_string())).as_deref(),
            Some("W/\"weak\"")
        );
    }

    #[test]
    fn http_etag_validator_rejects_unquoted_or_injected_values() {
        assert_eq!(
            normalize_http_etag_validator(Some("unquoted".to_string())),
            None
        );
        assert_eq!(
            normalize_http_etag_validator(Some("\"ok\"\r\nx: y".to_string())),
            None
        );
    }

    #[test]
    fn http_etag_validator_rejects_values_above_persistence_limit() {
        let oversized = format!("\"{}\"", "a".repeat(HTTP_CACHE_VALIDATOR_MAX_BYTES));

        assert_eq!(normalize_http_etag_validator(Some(oversized)), None);
    }

    #[test]
    fn http_last_modified_validator_requires_rfc2822_http_date() {
        assert_eq!(
            normalize_http_last_modified_validator(Some(
                "Thu, 02 Jan 2025 00:00:00 GMT".to_string()
            ))
            .as_deref(),
            Some("Thu, 02 Jan 2025 00:00:00 GMT")
        );
        assert_eq!(
            normalize_http_last_modified_validator(Some("not-a-date".to_string())),
            None
        );
    }

    #[test]
    fn http_last_modified_validator_rejects_values_above_persistence_limit() {
        let oversized = "a".repeat(HTTP_CACHE_VALIDATOR_MAX_BYTES + 1);

        assert_eq!(
            normalize_http_last_modified_validator(Some(oversized)),
            None
        );
    }
}

impl From<&str> for SyncStateScopeKey {
    fn from(value: &str) -> Self {
        match value {
            "scheduler" => Self::Scheduler,
            "account:greader:all" => Self::GReaderAccountAll,
            "account:greader:remote-state-full" => Self::GReaderRemoteStateFull,
            value => value
                .strip_prefix("account:greader:unread-drift:")
                .map(|remote_id| Self::GReaderUnreadDrift(remote_id.to_string()))
                .or_else(|| {
                    value
                        .strip_prefix("feed:")
                        .map(|remote_id| Self::Feed(remote_id.to_string()))
                })
                .or_else(|| {
                    value
                        .strip_prefix("local_feed_subscription:")
                        .map(|subscription| Self::LocalFeed(subscription.to_string()))
                })
                .or_else(|| {
                    value
                        .strip_prefix("fever_feed:")
                        .map(|feed_id| Self::FeverFeed(feed_id.to_string()))
                })
                .or_else(|| {
                    value
                        .strip_prefix("raw:")
                        .map(|scope_key| Self::Raw(scope_key.to_string()))
                })
                .unwrap_or_else(|| Self::LegacyRaw(value.to_string())),
        }
    }
}

impl From<&String> for SyncStateScopeKey {
    fn from(value: &String) -> Self {
        value.as_str().into()
    }
}

impl From<&SyncStateScopeKey> for SyncStateScopeKey {
    fn from(value: &SyncStateScopeKey) -> Self {
        value.clone()
    }
}

impl From<String> for SyncStateScopeKey {
    fn from(value: String) -> Self {
        value.as_str().into()
    }
}

#[derive(Debug, Clone)]
pub struct SyncState {
    pub account_id: AccountId,
    pub scope_key: String,
    pub timestamp_usec: Option<i64>,
    pub continuation: Option<String>,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub last_success_at: Option<String>,
    pub last_error: Option<String>,
    pub error_count: i32,
    pub next_retry_at: Option<String>,
}

pub trait SyncStateRepository {
    fn get<K>(&self, account_id: &AccountId, scope_key: K) -> DomainResult<Option<SyncState>>
    where
        K: Into<SyncStateScopeKey>;
    fn save(&self, state: &SyncState) -> DomainResult<()>;
}
