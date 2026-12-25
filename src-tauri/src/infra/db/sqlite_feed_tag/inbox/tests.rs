use rusqlite::Connection;

use super::*;
use crate::infra::db::{
    migration::run_migrations,
    test_fixtures::{AccountFixture, FeedFixture},
};

const ID: &str = "01234567-89ab-4cde-a001-0123456789ab";

fn fixture() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    conn.execute_batch("PRAGMA foreign_keys=ON").unwrap();
    run_migrations(&mut conn).unwrap();
    let account = AccountFixture::local("a");
    account.insert(&conn);
    FeedFixture::new(&account.id, "local").insert(&conn);
    conn
}

#[test]
fn find_request_returns_legacy_mcp_receipts_for_duplicate_application_guards() {
    let conn = fixture();
    conn.execute(
        "INSERT INTO feed_tag_inbox_requests(account_id,receiver_id,request_id,request_digest,receipt)
         VALUES('a','receiver',?1,'digest','{}')",
        [ID],
    )
    .unwrap();
    let stored = find_request(&conn, "a", ID).unwrap().unwrap();
    assert_eq!(stored.receiver.as_deref(), Some("receiver"));
    assert_eq!(stored.digest.as_deref(), Some("digest"));
    assert_eq!(stored.receipt.as_deref(), Some("{}"));
    assert!(find_request(&conn, "a", "missing").unwrap().is_none());
}

#[test]
fn local_subscription_ids_are_stable_and_hide_the_local_feed_id() {
    let conn = fixture();
    let ids = local_subscription_ids(&conn, "a").unwrap();
    let id = ids.get("local").unwrap();
    assert_ne!(id, "local");
    assert_eq!(local_subscription_ids(&conn, "a").unwrap(), ids);
    assert_eq!(subscription_id("a", "local"), *id);
    assert_ne!(subscription_id("b", "local"), *id);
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
