use super::*;

#[test]
fn local_feed_sync_status_sanitizes_invalid_legacy_errors() {
    let mut state = SyncState {
        account_id: AccountId("account".to_string()),
        scope_key: SyncStateScopeKey::local_feed(
            &FeedId("feed-id".into()),
            "https://example.test/feed",
        )
        .as_string(),
        timestamp_usec: None,
        continuation: Some("cursor-secret".to_string()),
        etag: Some("\"etag\"".to_string()),
        last_modified: None,
        last_success_at: Some("2026-10-10T23:00:00Z".to_string()),
        last_error: Some("https://private.test/feed?token=secret".to_string()),
        error_count: -3,
        next_retry_at: None,
    };

    let status = local_feed_sync_status(
        &crate::domain::types::FeedId("feed-id".into()),
        Some(state.clone()),
    );

    assert_eq!(status.error_kind, Some(LocalFeedSyncErrorKind::Other));
    assert_eq!(status.last_attempt_at, None);
    assert_eq!(
        status.last_success_at.as_deref(),
        Some("2026-10-10T23:00:00Z")
    );
    assert_eq!(status.error_count, 0);
    assert_eq!(status.diagnostic_id, None);
    let serialized = serde_json::to_string(&status).expect("status should serialize");
    assert!(!serialized.contains("private.test"));
    assert!(!serialized.contains("token=secret"));

    state.last_error = Some(
        r#"{"error_kind":"future_secret_kind","attempted_at":"2026-10-11T00:00:00Z","diagnostic_id":"8cb8465f-9d0c-429e-83f8-a7d511597be6"}"#.into(),
    );
    let status =
        local_feed_sync_status(&crate::domain::types::FeedId("feed-id".into()), Some(state));
    assert_eq!(status.error_kind, Some(LocalFeedSyncErrorKind::Other));
    assert_eq!(status.last_attempt_at, None);
    assert_eq!(status.diagnostic_id, None);
}

#[test]
fn local_feed_fetch_error_categories_are_stable_and_safe() {
    assert_eq!(
        local_feed_error_kind(&DomainError::Validation(
            PRIVATE_ADDRESS_BLOCKED_MESSAGE.to_string()
        )),
        LocalFeedSyncErrorKind::PrivateAddressBlocked
    );
    assert_eq!(
        local_feed_error_kind(&DomainError::Validation("bad url".to_string())),
        LocalFeedSyncErrorKind::Validation
    );
    assert_eq!(
        local_feed_error_kind(&DomainError::Network("secret host".to_string())),
        LocalFeedSyncErrorKind::Network
    );
    assert_eq!(
        local_feed_error_kind(&DomainError::Parse("private content".to_string())),
        LocalFeedSyncErrorKind::Parse
    );
    assert_eq!(
        local_feed_error_kind(&DomainError::Persistence("private path".to_string())),
        LocalFeedSyncErrorKind::Persistence
    );
    assert_eq!(
        local_feed_error_kind(&DomainError::Auth("secret".to_string())),
        LocalFeedSyncErrorKind::Other
    );
}
