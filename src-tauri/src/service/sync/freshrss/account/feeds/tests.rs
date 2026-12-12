use super::*;
use crate::domain::article::Article;
use crate::domain::types::ArticleId;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_pending_mutation::SqlitePendingMutationRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::pending_mutation::{PendingMutation, PendingMutationRepository};
use crate::service::sync::freshrss::test_fixtures::{
    authenticated_provider, insert_account_and_feed, test_db,
};

const PROBE_PATH: &str =
    "/api/greader.php/reader/api/0/stream/contents/feed%2Fhttps%3A%2F%2Fexample.com%2Frss";

fn mock_last_seen_probe(server: &mut mockito::ServerGuard) -> mockito::Mock {
    server
        .mock("GET", PROBE_PATH)
        .match_query(mockito::Matcher::UrlEncoded("n".into(), "1".into()))
}

fn last_seen_article_at(db: &Mutex<DbManager>, feed: &Feed) -> Option<String> {
    db.lock()
        .unwrap()
        .reader()
        .query_row(
            "SELECT last_seen_article_at FROM feeds WHERE id = ?1",
            [&feed.id.0],
            |row| row.get(0),
        )
        .unwrap()
}

async fn mock_authenticated_provider(server: &mut mockito::ServerGuard) -> GReaderProvider {
    server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_status(200)
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    authenticated_provider(&server.url()).await
}

#[tokio::test]
async fn last_seen_probe_success_without_publication_time_is_not_repeated() {
    for body in [
        r#"{"items": []}"#,
        r#"{"items": [{"id": "undated", "published": null, "updated": null}]}"#,
        r#"{"items": [{"id": "invalid-date", "published": 9223372036854775807}]}"#,
    ] {
        let mut server = mockito::Server::new_async().await;
        let provider = mock_authenticated_provider(&mut server).await;
        let probe = mock_last_seen_probe(&mut server)
            .with_status(200)
            .with_header("content-type", "application/json")
            .with_body(body)
            .expect(1)
            .create_async()
            .await;
        let db = test_db();
        let (account, feed) = insert_account_and_feed(&db, &server.url());

        backfill_missing_greader_last_seen(&db, &provider, &account, std::slice::from_ref(&feed))
            .await;
        assert_eq!(last_seen_article_at(&db, &feed), None);
        {
            let guard = db.lock().unwrap();
            SqliteFeedRepository::new(guard.writer())
                .save(&feed)
                .expect("subscription metadata update should preserve completed recovery");
        }
        backfill_missing_greader_last_seen(&db, &provider, &account, std::slice::from_ref(&feed))
            .await;

        probe.assert_async().await;
        assert!(load_feed_ids_missing_last_seen(&db, &account.id)
            .unwrap()
            .is_empty());
    }
}

#[tokio::test]
async fn last_seen_probe_failure_retries_until_a_successful_response() {
    let mut server = mockito::Server::new_async().await;
    let provider = mock_authenticated_provider(&mut server).await;
    let failure = mock_last_seen_probe(&mut server)
        .with_status(500)
        .expect(1)
        .create_async()
        .await;
    let db = test_db();
    let (account, feed) = insert_account_and_feed(&db, &server.url());

    backfill_missing_greader_last_seen(&db, &provider, &account, std::slice::from_ref(&feed)).await;

    failure.assert_async().await;
    assert_eq!(
        load_feed_ids_missing_last_seen(&db, &account.id).unwrap(),
        vec![feed.id.clone()]
    );
    failure.remove_async().await;
    let recovery = mock_last_seen_probe(&mut server)
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(r#"{"items": []}"#)
        .expect(1)
        .create_async()
        .await;

    backfill_missing_greader_last_seen(&db, &provider, &account, std::slice::from_ref(&feed)).await;
    backfill_missing_greader_last_seen(&db, &provider, &account, std::slice::from_ref(&feed)).await;

    recovery.assert_async().await;
    assert_eq!(last_seen_article_at(&db, &feed), None);
    assert!(load_feed_ids_missing_last_seen(&db, &account.id)
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn last_seen_probe_completion_allows_regular_article_sync_to_record_activity() {
    let mut server = mockito::Server::new_async().await;
    let provider = mock_authenticated_provider(&mut server).await;
    let probe = mock_last_seen_probe(&mut server)
        .with_status(200)
        .with_header("content-type", "application/json")
        .with_body(r#"{"items": []}"#)
        .expect(1)
        .create_async()
        .await;
    let db = test_db();
    let (account, feed) = insert_account_and_feed(&db, &server.url());
    backfill_missing_greader_last_seen(&db, &provider, &account, std::slice::from_ref(&feed)).await;
    probe.assert_async().await;
    assert!(load_feed_ids_missing_last_seen(&db, &account.id)
        .unwrap()
        .is_empty());
    let published_at = chrono::DateTime::parse_from_rfc3339("2026-11-18T00:00:00Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    let article = Article {
        id: ArticleId("new-article".to_string()),
        feed_id: feed.id.clone(),
        remote_id: Some("new-article".to_string()),
        title: "New article".to_string(),
        content_raw: String::new(),
        content_sanitized: String::new(),
        sanitizer_version: 0,
        summary: None,
        url: Some("https://example.com/new".to_string()),
        author: None,
        published_at,
        thumbnail: None,
        is_read: false,
        is_starred: false,
        fetched_at: published_at,
    };

    super::super::db::persist_pulled_feed_articles(&db, &account.id, &[article])
        .expect("regular article sync should persist activity after completed recovery");

    assert_eq!(
        last_seen_article_at(&db, &feed),
        Some(published_at.to_rfc3339())
    );
}

const EDIT_TAG_PATH: &str = "/api/greader.php/reader/api/0/edit-tag";

fn seed_pending_mutations(
    db: &Mutex<DbManager>,
    account: &Account,
    feed: &Feed,
    mutations: &[(PendingMutationType, &str)],
) {
    let now = chrono::Utc::now();
    let articles = mutations
        .iter()
        .map(|(_, remote_id)| Article {
            id: ArticleId(format!("article-{remote_id}")),
            feed_id: feed.id.clone(),
            remote_id: Some((*remote_id).into()),
            title: (*remote_id).into(),
            content_raw: String::new(),
            content_sanitized: String::new(),
            sanitizer_version: 0,
            summary: None,
            url: None,
            author: None,
            published_at: now,
            thumbnail: None,
            is_read: false,
            is_starred: false,
            fetched_at: now,
        })
        .collect::<Vec<_>>();
    super::super::db::persist_pulled_feed_articles(db, &account.id, &articles)
        .expect("test articles should persist");

    let guard = db.lock().unwrap();
    let repo = SqlitePendingMutationRepository::new(guard.writer());
    for (mutation_type, remote_id) in mutations {
        repo.save(&PendingMutation {
            id: None,
            account_id: account.id.clone(),
            mutation_type: *mutation_type,
            remote_entry_id: (*remote_id).into(),
            created_at: now.to_rfc3339(),
        })
        .expect("test mutation should persist");
    }
}

#[tokio::test]
async fn pending_mutations_batch_by_type_and_keep_failed_chunk_queued() {
    let mut server = mockito::Server::new_async().await;
    let provider = mock_authenticated_provider(&mut server).await;
    let db = test_db();
    let remote_ids = (0..202).map(|id| format!("read-{id}")).collect::<Vec<_>>();
    let (account, feed) = insert_account_and_feed(&db, &server.url());
    let mut mutations = remote_ids
        .iter()
        .map(|id| (PendingMutationType::MarkRead, id.as_str()))
        .collect::<Vec<_>>();
    mutations.insert(1, (PendingMutationType::Star, "star-one"));
    mutations.push((PendingMutationType::Star, "star-two"));
    seed_pending_mutations(&db, &account, &feed, &mutations);

    let first_chunk = remote_ids[..200]
        .iter()
        .map(|id| format!("i={id}"))
        .collect::<Vec<_>>()
        .join("&");
    let read = server
        .mock("POST", EDIT_TAG_PATH)
        .match_body(format!("{first_chunk}&a=user%2F-%2Fstate%2Fcom.google%2Fread").as_str())
        .with_body("OK")
        .create_async()
        .await;
    let failed = server
        .mock("POST", EDIT_TAG_PATH)
        .match_body("i=read-200&i=read-201&a=user%2F-%2Fstate%2Fcom.google%2Fread")
        .with_status(500)
        .create_async()
        .await;
    let starred = server
        .mock("POST", EDIT_TAG_PATH)
        .match_body("i=star-one&i=star-two&a=user%2F-%2Fstate%2Fcom.google%2Fstarred")
        .with_body("OK")
        .create_async()
        .await;

    let mut warnings = Vec::new();
    let (pushed_read, pushed_starred) =
        push_pending_greader_mutations(&db, &provider, &account, &mut warnings)
            .await
            .expect("pending push should continue after a batch fails");

    read.assert_async().await;
    failed.assert_async().await;
    starred.assert_async().await;
    assert_eq!(pushed_read, remote_ids[..200]);
    assert_eq!(pushed_starred, ["star-one", "star-two"]);
    assert_eq!(warnings.len(), 2);
    let queued = load_pending_mutations_for_account(&db, &account.id)
        .unwrap()
        .into_iter()
        .map(|pending| pending.remote_entry_id)
        .collect::<Vec<_>>();
    assert_eq!(queued, ["read-200", "read-201"]);
}

#[tokio::test]
async fn pending_mutations_send_only_latest_state_per_article_and_axis() {
    let mut server = mockito::Server::new_async().await;
    let provider = mock_authenticated_provider(&mut server).await;
    let db = test_db();
    let (account, feed) = insert_account_and_feed(&db, &server.url());
    seed_pending_mutations(
        &db,
        &account,
        &feed,
        &[
            (PendingMutationType::MarkUnread, "11"),
            (PendingMutationType::MarkRead, "10"),
            (PendingMutationType::Star, "10"),
            (PendingMutationType::MarkRead, "12"),
            (PendingMutationType::Unstar, "000a"),
            (
                PendingMutationType::MarkUnread,
                "tag:google.com,2005:reader/item/000000000000000a",
            ),
        ],
    );

    let requests = std::sync::Arc::new(Mutex::new(Vec::new()));
    let recorded_requests = requests.clone();
    let edits = server
        .mock("POST", EDIT_TAG_PATH)
        .with_body_from_request(move |request| {
            recorded_requests
                .lock()
                .unwrap()
                .push(request.utf8_lossy_body().unwrap().into_owned());
            b"OK".to_vec()
        })
        .expect(3)
        .create_async()
        .await;

    let mut warnings = Vec::new();
    push_pending_greader_mutations(&db, &provider, &account, &mut warnings)
        .await
        .expect("the latest queued states should push successfully");

    edits.assert_async().await;
    let mut requests = requests.lock().unwrap();
    requests.sort_unstable();
    assert_eq!(
        *requests,
        [
            "i=000a&r=user%2F-%2Fstate%2Fcom.google%2Fstarred",
            "i=11&i=tag%3Agoogle.com%2C2005%3Areader%2Fitem%2F000000000000000a&r=user%2F-%2Fstate%2Fcom.google%2Fread",
            "i=12&a=user%2F-%2Fstate%2Fcom.google%2Fread",
        ]
    );
    assert!(warnings.is_empty());
    assert!(load_pending_mutations_for_account(&db, &account.id)
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn legacy_pending_mutations_retry_only_the_latest_state() {
    let mut server = mockito::Server::new_async().await;
    let provider = mock_authenticated_provider(&mut server).await;
    let db = test_db();
    let (account, feed) = insert_account_and_feed(&db, &server.url());
    seed_pending_mutations(
        &db,
        &account,
        &feed,
        &[(PendingMutationType::MarkUnread, "10")],
    );
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "INSERT INTO pending_mutations (account_id, mutation_type, remote_entry_id, created_at)
             VALUES (?1, 'MarkRead', '10', '2000-01-01T00:00:00Z')",
            [&account.id.0],
        )
        .expect("the legacy queue should contain both read states");

    let superseded = server
        .mock("POST", EDIT_TAG_PATH)
        .match_body("i=10&a=user%2F-%2Fstate%2Fcom.google%2Fread")
        .with_status(500)
        .expect(0)
        .create_async()
        .await;
    let latest_body = "i=10&r=user%2F-%2Fstate%2Fcom.google%2Fread";
    let failure = server
        .mock("POST", EDIT_TAG_PATH)
        .match_body(latest_body)
        .with_status(500)
        .create_async()
        .await;

    let mut warnings = Vec::new();
    push_pending_greader_mutations(&db, &provider, &account, &mut warnings)
        .await
        .expect("the latest state should stay queued after a provider failure");

    failure.assert_async().await;
    let queued = load_pending_mutations_for_account(&db, &account.id)
        .unwrap()
        .into_iter()
        .map(|pending| (pending.mutation_type, pending.remote_entry_id))
        .collect::<Vec<_>>();
    assert_eq!(queued, [(PendingMutationType::MarkUnread, "10".into())]);
    assert_eq!(warnings.len(), 1);

    failure.remove_async().await;
    let retry = server
        .mock("POST", EDIT_TAG_PATH)
        .match_body(latest_body)
        .with_body("OK")
        .create_async()
        .await;
    warnings.clear();
    push_pending_greader_mutations(&db, &provider, &account, &mut warnings)
        .await
        .expect("the queued latest state should be retried");

    retry.assert_async().await;
    superseded.assert_async().await;
    assert!(warnings.is_empty());
    assert!(load_pending_mutations_for_account(&db, &account.id)
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn failed_pending_mutation_protects_alias_during_remote_pull() {
    let mut server = mockito::Server::new_async().await;
    let provider = mock_authenticated_provider(&mut server).await;
    let db = test_db();
    let (account, feed) = insert_account_and_feed(&db, &server.url());
    let alias = "tag:google.com,2005:reader/item/000000000000000a";
    seed_pending_mutations(
        &db,
        &account,
        &feed,
        &[
            (PendingMutationType::MarkUnread, "10"),
            (PendingMutationType::Unstar, "10"),
            (PendingMutationType::MarkRead, alias),
            (PendingMutationType::Star, alias),
        ],
    );
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "UPDATE articles SET is_read = 1, is_starred = 1 WHERE id = 'article-10'",
            [],
        )
        .unwrap();

    let failed_edits = server
        .mock("POST", EDIT_TAG_PATH)
        .with_status(500)
        .expect(2)
        .create_async()
        .await;
    for tag in ["read", "starred"] {
        server
            .mock("GET", "/api/greader.php/reader/api/0/stream/items/ids")
            .match_query(mockito::Matcher::UrlEncoded(
                "s".into(),
                format!("user/-/state/com.google/{tag}"),
            ))
            .with_body(r#"{"itemRefs":[]}"#)
            .create_async()
            .await;
    }

    push_pending_greader_mutations(&db, &provider, &account, &mut Vec::new())
        .await
        .expect("provider failures should leave the latest mutations queued");
    failed_edits.assert_async().await;
    let queued = load_pending_mutations_for_account(&db, &account.id).unwrap();
    assert_eq!(queued.len(), 2);
    assert!(queued
        .iter()
        .all(|mutation| mutation.remote_entry_id == alias));

    let remote_state = provider
        .pull_state()
        .await
        .expect("stale state pull should succeed");
    apply_remote_state_with_protection(
        &db,
        &account.id,
        &remote_state.read_ids,
        &remote_state.starred_ids,
        &[],
        &[],
    )
    .expect("stale state should reconcile while pending mutations are protected");

    let states = db
        .lock()
        .unwrap()
        .reader()
        .query_row(
            "SELECT is_read, is_starred FROM articles WHERE id = 'article-10'",
            [],
            |row| Ok((row.get::<_, bool>(0)?, row.get::<_, bool>(1)?)),
        )
        .unwrap();
    assert_eq!(
        states,
        (true, true),
        "the pending local state must survive the pull"
    );
}
