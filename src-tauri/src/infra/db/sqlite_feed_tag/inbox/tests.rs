use serde_json::{json, Value};

use super::*;
use crate::domain::feed_tag::{transfer::remote_digest, FeedTagChange};
use crate::infra::db::{
    migration::run_migrations,
    sqlite_feed_tag::{daily, SqliteFeedTagRepository},
    test_fixtures::{AccountFixture, FeedFixture},
};

const ID: &str = "01234567-89ab-4cde-a001-0123456789ab";
const OTHER: &str = "01234567-89ab-4cde-a002-0123456789ab";

fn fixture() -> (Connection, Channel, String) {
    prepare(Connection::open_in_memory().unwrap())
}

fn prepare(mut conn: Connection) -> (Connection, Channel, String) {
    conn.execute_batch("PRAGMA foreign_keys=ON").unwrap();
    run_migrations(&mut conn).unwrap();
    let account = AccountFixture::local("a");
    account.insert(&conn);
    conn.execute(
        "UPDATE accounts SET kind='FreshRss',server_url='https://example.test',username='fixture'",
        [],
    )
    .unwrap();
    FeedFixture::new(&account.id, "local")
        .remote_id("feed/7")
        .insert(&conn);
    let tx = conn.unchecked_transaction().unwrap();
    daily::join(&tx, "a", "/mock").unwrap();
    let channel = daily::channel(&tx, "a").unwrap().unwrap();
    configure(&tx, &channel, true).unwrap();
    let receiver_id = receiver(&tx, "a").unwrap().unwrap();
    tx.commit().unwrap();
    (conn, channel, receiver_id)
}

fn request(channel: &Channel, receiver: &str, mode: &str, tag_id: &str) -> Value {
    json!({
        "version": 1,
        "request_id": Uuid::new_v4().to_string(),
        "receiver_id": receiver,
        "mode": mode,
        "tags": [{"id": tag_id, "name": "Comic"}],
        "assignments": [{"tag_id": tag_id, "subscription_id": subscription_id(&channel.group, &remote_digest("feed/7").unwrap())}],
    })
}

fn receive(
    conn: &Connection,
    channel: &Channel,
    receiver: &str,
    payload: &Value,
) -> DomainResult<Processed> {
    let id = payload["request_id"].as_str().unwrap();
    let bytes = serde_json::to_vec(payload).unwrap();
    let tx = conn.unchecked_transaction()?;
    let processed = process(&tx, channel, receiver, id, &bytes)?;
    tx.commit()?;
    Ok(processed)
}

#[test]
fn preview_and_unknown_ids_do_not_modify_any_tag_or_link() {
    let (conn, channel, receiver_id) = fixture();
    let preview = request(&channel, &receiver_id, "preview", ID);
    let result = receive(&conn, &channel, &receiver_id, &preview).unwrap();
    let receipt: Value = serde_json::from_str(&result.receipt).unwrap();
    assert_eq!(receipt["status"], "preview");
    assert_eq!(receipt["tags_added"], 1);
    assert_eq!(receipt["assignments_added"], 1);
    assert!(!result.changed);

    let missing = "a".repeat(64);
    let mut blocked = request(&channel, &receiver_id, "apply", ID);
    blocked["assignments"].as_array_mut().unwrap().push(json!({
        "tag_id": ID,
        "subscription_id": missing,
    }));
    let result = receive(&conn, &channel, &receiver_id, &blocked).unwrap();
    let receipt: Value = serde_json::from_str(&result.receipt).unwrap();
    assert_eq!(receipt["status"], "blocked");
    assert_eq!(receipt["tags_added"], 0);
    assert_eq!(receipt["assignments_added"], 0);
    assert_eq!(receipt["unknown_subscription_ids"], json!([missing]));

    let mut forbidden = request(&channel, &receiver_id, "apply", ID);
    forbidden["delete"] = json!([ID]);
    let result = receive(&conn, &channel, &receiver_id, &forbidden).unwrap();
    let receipt: Value = serde_json::from_str(&result.receipt).unwrap();
    assert_eq!(receipt["status"], "invalid");
    assert!(SqliteFeedTagRepository::new(&conn, "a")
        .unwrap()
        .list()
        .unwrap()
        .is_empty());
    assert!(daily::outbox(&conn, &channel).unwrap().is_empty());
}

#[test]
fn retried_request_republishes_its_original_receipt_without_new_operations() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("tags.sqlite");
    let (conn, channel, receiver_id) = prepare(Connection::open(&path).unwrap());
    let mut payload = request(&channel, &receiver_id, "apply", ID);
    let once = receive(&conn, &channel, &receiver_id, &payload).unwrap();
    let original = payload.clone();
    drop(conn);
    let conn = Connection::open(&path).unwrap();
    let twice = receive(&conn, &channel, &receiver_id, &payload).unwrap();
    assert!(once.changed);
    assert!(!twice.changed);
    assert_eq!(once.receipt, twice.receipt);
    assert_eq!(daily::outbox(&conn, &channel).unwrap().len(), 1);
    let tags = SqliteFeedTagRepository::new(&conn, "a")
        .unwrap()
        .list()
        .unwrap();
    assert_eq!(tags[0].feed_ids, ["local"]);

    payload["tags"][0]["name"] = json!("Other");
    assert!(receive(&conn, &channel, &receiver_id, &payload).is_err());
    let conflict = request(&channel, &receiver_id, "apply", OTHER);
    let blocked = receive(&conn, &channel, &receiver_id, &conflict).unwrap();
    let receipt: Value = serde_json::from_str(&blocked.receipt).unwrap();
    assert_eq!(receipt["status"], "blocked");
    assert_eq!(receipt["conflicting_tag_ids"], json!([OTHER]));
    assert_eq!(
        SqliteFeedTagRepository::new(&conn, "a")
            .unwrap()
            .list()
            .unwrap(),
        tags
    );

    let tx = conn.unchecked_transaction().unwrap();
    configure(&tx, &channel, false).unwrap();
    configure(&tx, &channel, true).unwrap();
    let new_receiver = receiver(&tx, "a").unwrap().unwrap();
    tx.commit().unwrap();

    assert_ne!(new_receiver, receiver_id);
    assert!(receive(&conn, &channel, &new_receiver, &original).is_err());
    payload["tags"][0]["name"] = json!("Comic");
    payload["receiver_id"] = json!(&new_receiver);
    assert!(receive(&conn, &channel, &new_receiver, &payload).is_err());
    assert_eq!(daily::outbox(&conn, &channel).unwrap().len(), 1);
}

#[test]
fn disabled_paused_and_other_receiver_requests_never_land() {
    let (conn, channel, receiver_id) = fixture();
    let mismatched = request(
        &channel,
        "00000000-0000-0000-0000-000000000001",
        "apply",
        ID,
    );
    let result = receive(&conn, &channel, &receiver_id, &mismatched).unwrap();
    let receipt: Value = serde_json::from_str(&result.receipt).unwrap();
    assert_eq!(receipt["status"], "invalid");
    let tx = conn.unchecked_transaction().unwrap();
    daily::pause(&tx, "a").unwrap();
    tx.commit().unwrap();
    let paused = daily::channel(&conn, "a").unwrap().unwrap();
    assert!(receive(
        &conn,
        &paused,
        &receiver_id,
        &request(&channel, &receiver_id, "apply", ID)
    )
    .is_err());

    let tx = conn.unchecked_transaction().unwrap();
    configure(&tx, &paused, false).unwrap();
    tx.commit().unwrap();
    assert!(receiver(&conn, "a").unwrap().is_none());
    assert!(SqliteFeedTagRepository::new(&conn, "a")
        .unwrap()
        .list()
        .unwrap()
        .is_empty());
}

#[test]
fn a_receipt_write_failure_rolls_back_the_tags_and_sync_operation() {
    let (conn, channel, receiver_id) = fixture();
    conn.execute_batch(
        "CREATE TRIGGER fail_request BEFORE INSERT ON feed_tag_inbox_requests
         BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;",
    )
    .unwrap();
    let payload = request(&channel, &receiver_id, "apply", ID);
    assert!(receive(&conn, &channel, &receiver_id, &payload).is_err());
    assert!(SqliteFeedTagRepository::new(&conn, "a")
        .unwrap()
        .list()
        .unwrap()
        .is_empty());
    assert!(daily::outbox(&conn, &channel).unwrap().is_empty());
}

#[test]
fn catalog_excludes_feed_urls_and_uses_account_scoped_subscription_ids() {
    let (conn, channel, receiver_id) = fixture();
    conn.execute(
        "UPDATE feeds SET url='https://feed.example.test/private?secret=test',
         title='https://feed.example.test/private?secret=test'",
        [],
    )
    .unwrap();
    let value = serde_json::to_value(catalog(&conn, &channel, &receiver_id).unwrap()).unwrap();
    let subscription = &value["subscriptions"][0];
    let remote = remote_digest("feed/7").unwrap();
    assert_eq!(subscription["id"], subscription_id(&channel.group, &remote));
    assert_ne!(subscription["id"], remote);
    assert_ne!(
        subscription["id"],
        subscription_id(&"b".repeat(64), &remote)
    );
    assert_eq!(subscription["name"], "");
    assert!(!value.to_string().contains("example.test"));
    assert!(!value.to_string().contains("fixture"));
}

#[test]
fn unselected_paused_changes_stay_private_in_agent_catalog_and_results() {
    let (conn, channel, receiver_id) = fixture();
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let public = repo.create("Comic").unwrap();

    let tx = conn.unchecked_transaction().unwrap();
    daily::pause(&tx, "a").unwrap();
    tx.commit().unwrap();
    let private = repo.create("Device only").unwrap();
    repo.change_links(
        FeedTagChange::Add,
        &[public.id.clone(), private.id.clone()],
        &["local".into()],
    )
    .unwrap();
    assert!(held_for_private(&conn, "a").unwrap());
    let reviewed: Vec<_> = daily::paused_changes(&conn, "a")
        .unwrap()
        .into_iter()
        .map(|change| change.id)
        .collect();
    let tx = conn.unchecked_transaction().unwrap();
    daily::resume(&tx, "a", &reviewed, &[]).unwrap();
    tx.commit().unwrap();

    assert!(held_for_private(&conn, "a").unwrap());
    let output = serde_json::to_value(catalog(&conn, &channel, &receiver_id).unwrap()).unwrap();
    assert_eq!(output["tags"], json!([{"id": public.id, "name": "Comic"}]));
    assert_eq!(output["subscriptions"][0]["tag_ids"], json!([]));
    assert!(!output.to_string().contains("Device only"));
    assert!(!output.to_string().contains(private.id.as_str()));

    let mut probe = request(&channel, &receiver_id, "apply", OTHER);
    probe["tags"][0]["name"] = json!("Device only");
    let mut attach = request(&channel, &receiver_id, "apply", &private.id);
    attach["tags"] = json!([]);
    for payload in [probe, attach] {
        let processed = receive(&conn, &channel, &receiver_id, &payload).unwrap();
        assert!(!processed.changed);
        let receipt: Value = serde_json::from_str(&processed.receipt).unwrap();
        assert_eq!(receipt["status"], "unavailable");
        assert!(receipt.get("unknown_tag_ids").is_none());
        assert!(receipt.get("conflicting_tag_ids").is_none());
        assert!(receipt.get("assignments_added").is_none());
        assert!(!processed.receipt.contains(private.id.as_str()));
        assert!(!processed.receipt.contains("Device only"));
    }
    assert_eq!(repo.list().unwrap().len(), 2);
}
