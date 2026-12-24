use serde_json::{json, Value};

use super::*;
use crate::domain::feed_tag::{
    daily::{Change, Operation},
    transfer::remote_digest,
    FeedTagChange,
};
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
    processed.ok_or_else(invalid)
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
    let tx = conn.unchecked_transaction().unwrap();
    assert!(process(
        &tx,
        &channel,
        &receiver_id,
        payload["request_id"].as_str().unwrap(),
        &serde_json::to_vec(&payload).unwrap()
    )
    .unwrap()
    .is_none());
    tx.commit().unwrap();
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
    let retained: i64 = conn.query_row(
        "SELECT COUNT(*) FROM feed_tag_inbox_requests WHERE account_id='a' AND receiver_id IS NULL AND request_digest IS NULL AND receipt IS NULL",
        [], |row| row.get(0)
    ).unwrap();
    assert_eq!(retained, 2);
    payload["tags"][0]["name"] = json!("Comic");
    payload["receiver_id"] = json!(&new_receiver);
    for replay in [original, payload] {
        let outcome = receive(&conn, &channel, &new_receiver, &replay).unwrap();
        let result: Value = serde_json::from_str(&outcome.receipt).unwrap();
        assert!(!outcome.changed);
        assert_eq!(result["status"], "invalid");
        assert_eq!(result["receiver_id"], new_receiver);
        assert!(!outcome.receipt.contains(&receiver_id));
    }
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
fn catalog_site_domain_comes_only_from_site_url_host() {
    let (conn, channel, receiver_id) = fixture();
    conn.execute(
        "UPDATE feeds SET url='https://feed-proxy.invalid/private?secret=test',
         site_url='https://user:pass@www.nhk.or.jp/path?query=1'",
        [],
    )
    .unwrap();
    let value = serde_json::to_value(catalog(&conn, &channel, &receiver_id).unwrap()).unwrap();
    let subscription = &value["subscriptions"][0];
    assert_eq!(subscription["site_domain"], "www.nhk.or.jp");
    // Feed URL host, path, query and credentials must not leak.
    assert!(!value.to_string().contains("feed-proxy"));
    assert!(!value.to_string().contains("user:pass"));
    assert!(!value.to_string().contains("secret"));
}

#[test]
fn catalog_site_domain_suppresses_exact_feed_url_fallback_but_keeps_distinct_homepage() {
    // No explicit publisher link: select_feed_site_url falls back to the
    // feed URL, so site_url equals feeds.url and must not leak the
    // conversion-service host.
    let (conn, channel, receiver_id) = fixture();
    conn.execute(
        "UPDATE feeds SET url='https://rsshub.example.com/feed?x=1',
         site_url='https://rsshub.example.com/feed?x=1'",
        [],
    )
    .unwrap();
    let value = serde_json::to_value(catalog(&conn, &channel, &receiver_id).unwrap()).unwrap();
    assert_eq!(
        value["subscriptions"][0]["site_domain"],
        serde_json::Value::Null
    );
    assert!(!value.to_string().contains("rsshub"));

    // A distinct homepage on the same host is legitimate publisher metadata.
    let (conn, channel, receiver_id) = fixture();
    conn.execute(
        "UPDATE feeds SET url='https://www.nhk.or.jp/feed.xml',
         site_url='https://www.nhk.or.jp/'",
        [],
    )
    .unwrap();
    let value = serde_json::to_value(catalog(&conn, &channel, &receiver_id).unwrap()).unwrap();
    assert_eq!(value["subscriptions"][0]["site_domain"], "www.nhk.or.jp");
}

#[test]
fn catalog_site_domain_is_null_for_private_or_non_public_site_urls() {
    for site_url in [
        "https://192.168.1.1/feed",
        "https://localhost/feed",
        "https://intranet.corp/feed",
        "https://example.test/feed",
        "ftp://www.example.com/feed",
        "not-a-url",
    ] {
        let (conn, channel, receiver_id) = fixture();
        conn.execute("UPDATE feeds SET site_url=?1", [site_url])
            .unwrap();
        let value = serde_json::to_value(catalog(&conn, &channel, &receiver_id).unwrap()).unwrap();
        assert_eq!(
            value["subscriptions"][0]["site_domain"],
            serde_json::Value::Null,
            "site_url {site_url} should be rejected"
        );
    }
}

#[test]
fn site_domain_unit_host_and_rejections() {
    assert_eq!(
        site_domain(Some("https://WWW.NHK.OR.JP./path".into()), None),
        Some("www.nhk.or.jp".to_string())
    );
    // IANA-listed example.com/.net/.org names and their subdomains.
    for host in [
        "example.com",
        "www.example.com",
        "example.net",
        "example.org",
    ] {
        assert_eq!(
            site_domain(Some(format!("https://{host}/feed")), None),
            None,
            "{host} should be rejected"
        );
    }
    assert_eq!(site_domain(None, None), None);
    assert_eq!(site_domain(Some("https://single/feed".into()), None), None);
    assert_eq!(site_domain(Some("https://[::1]/feed".into()), None), None);
    assert_eq!(
        site_domain(Some("https://home.arpa/feed".into()), None),
        None
    );
    assert_eq!(
        site_domain(Some("https://sub.example.onion/feed".into()), None),
        None
    );
    // IANA special-use suffixes, including subdomains.
    for host in [
        "localhost.localdomain",
        "printer.localdomain",
        "host.alt",
        "host.example",
        "host.invalid",
        "host.local",
        "host.localhost",
        "host.onion",
        "host.test",
        "host.home.arpa",
    ] {
        assert_eq!(
            site_domain(Some(format!("https://{host}/feed")), None),
            None,
            "{host} should be rejected"
        );
    }
    // Conservative internal suffixes (not IANA special-use).
    for host in [
        "host.i2p",
        "host.svc",
        "host.consul",
        "host.corp",
        "host.lan",
        "host.intranet",
        "host.internal",
        "host.private",
        "host.home",
    ] {
        assert_eq!(
            site_domain(Some(format!("https://{host}/feed")), None),
            None,
            "{host} should be rejected"
        );
    }
    // A normal host under a regular TLD is kept.
    assert_eq!(
        site_domain(Some("https://www.nhk.or.jp/feed".into()), None),
        Some("www.nhk.or.jp".to_string())
    );
    // Exact normalized feed-URL fallback is suppressed, even when the
    // site_url differs only by case or default port.
    assert_eq!(
        site_domain(
            Some("https://WWW.NHK.OR.JP:443/feed".into()),
            Some("https://www.nhk.or.jp/feed".into()),
        ),
        None
    );
    // A distinct homepage on the same host is legitimate publisher metadata.
    assert_eq!(
        site_domain(
            Some("https://www.nhk.or.jp/".into()),
            Some("https://www.nhk.or.jp/feed.xml".into()),
        ),
        Some("www.nhk.or.jp".to_string())
    );
    // A different publisher host is kept.
    assert_eq!(
        site_domain(
            Some("https://www.nhk.or.jp/".into()),
            Some("https://feed-proxy.invalid/feed".into()),
        ),
        Some("www.nhk.or.jp".to_string())
    );
}

#[test]
fn catalog_checks_subscription_and_folder_urls_after_removing_control_characters() {
    let (conn, channel, receiver_id) = fixture();
    conn.execute(
        "INSERT INTO folders (id, account_id, name) VALUES ('private', 'a', ?1)",
        ["https:/\u{200B}/folder.example.test/private"],
    )
    .unwrap();
    conn.execute(
        "UPDATE feeds SET title=?1, folder_id='private'",
        ["https:\t/\u{2060}/feed.example.test/private"],
    )
    .unwrap();
    let output = catalog(&conn, &channel, &receiver_id).unwrap();
    let subscription = &output.snapshot.subscriptions[0];
    assert_eq!(subscription.name, "");
    assert_eq!(subscription.folder.as_deref(), Some(""));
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

fn assert_persistently_unavailable(
    conn: &Connection,
    channel: &Channel,
    receiver: &str,
    payload: &Value,
) {
    let id = payload["request_id"].as_str().unwrap();
    let original = receive(conn, channel, receiver, payload).unwrap();
    assert!(!original.changed);
    let public: Value = serde_json::from_str(&original.receipt).unwrap();
    assert_eq!(
        public,
        json!({
            "version": VERSION,
            "receiver_id": receiver,
            "request_id": id,
            "status": "unavailable"
        })
    );
    let stored: String = conn
        .query_row(
            "SELECT receipt FROM feed_tag_inbox_requests WHERE account_id=?1 AND request_id=?2",
            params![channel.account, id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(stored, original.receipt);
    let retry = receive(conn, channel, receiver, payload).unwrap();
    assert!(!retry.changed);
    assert_eq!(retry.receipt, stored);
}

#[test]
fn retired_tag_id_is_persistently_unavailable_without_recreating_deleted_tag() {
    let (conn, channel, receiver_id) = fixture();
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let deleted = repo.create("Comic").unwrap().id;
    repo.delete(&deleted).unwrap();
    let outbox_before = daily::outbox(&conn, &channel).unwrap();

    let create_and_attach = request(&channel, &receiver_id, "apply", &deleted);
    assert_persistently_unavailable(&conn, &channel, &receiver_id, &create_and_attach);
    assert!(repo.list().unwrap().is_empty());
    assert_eq!(daily::outbox(&conn, &channel).unwrap(), outbox_before);
}

#[test]
fn shared_tag_with_unresolved_local_name_conflict_returns_durable_unavailable() {
    let (conn, channel, receiver_id) = fixture();
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let existing = repo.create("Comic").unwrap();
    let other = Operation {
        version: 1,
        group: channel.group.clone(),
        device: Uuid::new_v4().to_string(),
        clock: 2,
        sequence: 1,
        changes: vec![Change::Name {
            tag: OTHER.into(),
            name: "comic".into(),
        }],
    };
    let tx = conn.unchecked_transaction().unwrap();
    daily::reconcile(&tx, &channel, &[other], &[]).unwrap();
    tx.commit().unwrap();
    assert!(shared_projection(&conn, "a")
        .unwrap()
        .names
        .contains_key(OTHER));
    assert!(!repo.list().unwrap().iter().any(|tag| tag.id == OTHER));
    let outbox_before = daily::outbox(&conn, &channel).unwrap();

    let mut attach = request(&channel, &receiver_id, "apply", OTHER);
    attach["tags"] = json!([]);
    assert_persistently_unavailable(&conn, &channel, &receiver_id, &attach);
    assert_eq!(repo.list().unwrap(), [existing]);
    assert_eq!(daily::outbox(&conn, &channel).unwrap(), outbox_before);
}

#[test]
fn neither_link_nor_unlink_held_by_a_name_collision_is_reported_as_applied() {
    for assigned in [true, false] {
        check_held_assignment(assigned);
    }
}

fn check_held_assignment(assigned: bool) {
    let (conn, channel, receiver_id) = fixture();
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let tag = repo.create("Comic").unwrap().id;
    if !assigned {
        repo.change_links(
            FeedTagChange::Add,
            std::slice::from_ref(&tag),
            &["local".into()],
        )
        .unwrap();
    }
    let remote = remote_digest("feed/7").unwrap();
    let op = Operation {
        version: 1,
        group: channel.group.clone(),
        device: Uuid::new_v4().to_string(),
        clock: 3,
        sequence: 1,
        changes: vec![
            Change::Name {
                tag: OTHER.into(),
                name: "comic".into(),
            },
            Change::Link {
                tag: tag.clone(),
                remote: remote.clone(),
                assigned,
            },
        ],
    };
    let tx = conn.unchecked_transaction().unwrap();
    daily::reconcile(&tx, &channel, &[op], &[]).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        shared_projection(&conn, "a")
            .unwrap()
            .links
            .get(&(tag.clone(), remote)),
        Some(&assigned)
    );
    assert_eq!(repo.list().unwrap()[0].feed_ids.is_empty(), assigned);
    let mut attach = request(&channel, &receiver_id, "apply", &tag);
    attach["tags"] = json!([]);
    assert_persistently_unavailable(&conn, &channel, &receiver_id, &attach);
    assert_eq!(repo.list().unwrap()[0].feed_ids.is_empty(), assigned);

    repo.rename(&tag, "New name").unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    daily::receive_batch(&tx, &channel, &[]).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        repo.list()
            .unwrap()
            .iter()
            .any(|row| row.id == tag && row.feed_ids == ["local"]),
        assigned
    );
    attach["request_id"] = json!(Uuid::new_v4().to_string());
    let confirmed = receive(&conn, &channel, &receiver_id, &attach).unwrap();
    let receipt: Value = serde_json::from_str(&confirmed.receipt).unwrap();
    assert_eq!(receipt["status"], "applied");
    assert_eq!(receipt["assignments_added"], usize::from(!assigned));
}

#[test]
fn ambiguous_subscriptions_are_not_valid_catalog_or_assignment_targets() {
    let keys = BTreeMap::from([
        ("one".to_owned(), "duplicate".to_owned()),
        ("two".to_owned(), "duplicate".to_owned()),
        ("three".to_owned(), "unique".to_owned()),
    ]);
    let index = subscription_index(&keys, "group");
    assert!(index[&subscription_id("group", "duplicate")].is_none());
    assert_eq!(
        index[&subscription_id("group", "unique")].unwrap().0,
        "three"
    );
}
