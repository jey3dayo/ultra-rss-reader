use super::*;
use crate::domain::feed_tag::FeedTagChange;
use crate::infra::db::migration::run_migrations;
use crate::infra::db::test_fixtures::{AccountFixture, FeedFixture};

const TAG: &str = "01234567-89ab-4cde-a001-0123456789ab";
const OTHER: &str = "01234567-89ab-4cde-a002-0123456789ab";
const PHONE: &str = "01234567-89ab-4cde-b001-0123456789ab";
const TABLET: &str = "01234567-89ab-4cde-b002-0123456789ab";

fn fixture() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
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
    conn
}

fn start(conn: &Connection) -> Channel {
    let tx = conn.unchecked_transaction().unwrap();
    join(&tx, "a", "mock").unwrap();
    tx.commit().unwrap();
    channel(conn, "a").unwrap().unwrap()
}

fn remote(ch: &Channel, clock: i64, changes: Vec<Change>) -> Operation {
    Operation {
        version: 1,
        group: ch.group.clone(),
        device: PHONE.into(),
        sequence: clock + 1,
        clock,
        changes,
    }
}

fn name(id: &str, label: &str) -> Change {
    Change::Name {
        tag: id.into(),
        name: label.into(),
    }
}

fn link(id: &str, assigned: bool) -> Change {
    Change::Link {
        tag: id.into(),
        remote: remote_digest("feed/7").unwrap(),
        assigned,
    }
}

fn receive(conn: &Connection, ch: &Channel, incoming: &[Operation]) -> Report {
    let tx = conn.unchecked_transaction().unwrap();
    let report = reconcile(&tx, ch, incoming, &[]).unwrap();
    tx.commit().unwrap();
    report
}

#[test]
fn delayed_seed_duplicate_and_missing_files_do_not_undo_newer_changes_or_echo() {
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let seed = remote(&ch, 0, vec![name(TAG, "Old"), link(TAG, true)]);
    let unlink = remote(&ch, 1, vec![link(TAG, false)]);
    let rename = remote(&ch, 2, vec![name(TAG, "New")]);
    let mut concurrent = remote(&ch, 2, vec![name(TAG, "Winner")]);
    concurrent.device = TABLET.into();
    receive(&conn, &ch, &[unlink, concurrent, rename]);
    receive(&conn, &ch, &[seed.clone(), seed]);
    receive(&conn, &ch, &[]);
    let tags = repo.list().unwrap();
    assert_eq!(tags[0].name, "Winner");
    assert!(tags[0].feed_ids.is_empty());
    let delete = remote(&ch, 3, vec![Change::Delete { tag: TAG.into() }]);
    let stale = remote(&ch, 8, vec![name(TAG, "Old"), link(TAG, true)]);
    receive(&conn, &ch, &[delete, stale]);
    assert!(repo.list().unwrap().is_empty());
    assert!(outbox(&conn, &ch).unwrap().is_empty());
}

#[test]
fn a_subscription_removed_and_rediscovered_under_a_new_local_id_is_matched_again() {
    let conn = fixture();
    let ch = start(&conn);
    let op = remote(&ch, 1, vec![name(TAG, "Comic"), link(TAG, true)]);
    receive(&conn, &ch, &[op]);
    conn.execute("DELETE FROM feeds", []).unwrap();
    assert_eq!(receive(&conn, &ch, &[]).unmatched, 1);
    let account = AccountFixture::local("a");
    FeedFixture::new(&account.id, "different")
        .remote_id("feed/7")
        .insert(&conn);
    receive(&conn, &ch, &[]);
    let tags = SqliteFeedTagRepository::new(&conn, "a")
        .unwrap()
        .list()
        .unwrap();
    assert_eq!(tags[0].feed_ids, ["different"]);
    assert!(outbox(&conn, &ch).unwrap().is_empty());
}

#[test]
fn same_name_requires_confirmation_and_merges_links_and_unassigned_tags() {
    let conn = fixture();
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let existing = repo.create("Comic").unwrap();
    let ch = start(&conn);
    let op = remote(
        &ch,
        0,
        vec![name(OTHER, "comic"), link(OTHER, true), name(TAG, "Unused")],
    );
    let report = receive(&conn, &ch, &[op]);
    assert_eq!(report.conflicts.len(), 1);
    assert!(repo.list().unwrap().contains(&existing));
    let conflict = report.conflicts.into_iter().next().unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    confirm_merge(&tx, "a", conflict.first, conflict.second, conflict.name).unwrap();
    tx.commit().unwrap();
    assert!(receive(&conn, &ch, &[]).conflicts.is_empty());
    let tags = repo.list().unwrap();
    assert_eq!(tags.len(), 2);
    assert_eq!(tags[0].feed_ids, ["local"]);
    assert!(tags[1].feed_ids.is_empty());
}

#[test]
fn rejected_history_cannot_be_partially_committed_or_rebound_to_another_user() {
    let conn = fixture();
    let ch = start(&conn);
    let one = remote(&ch, 1, vec![name(TAG, "One")]);
    let collision = remote(&ch, 1, vec![name(TAG, "Replacement")]);
    {
        let tx = conn.unchecked_transaction().unwrap();
        assert!(reconcile(&tx, &ch, &[one, collision], &[]).is_err());
    }
    assert!(ordered(&conn, "a").unwrap().is_empty());
    conn.execute("UPDATE accounts SET username='other'", [])
        .unwrap();
    assert!(outbox(&conn, &ch).is_err());
}

#[test]
fn pausing_stops_io_and_only_explicitly_reviewed_changes_are_queued_on_resume() {
    let conn = fixture();
    let ch = start(&conn);
    let tx = conn.unchecked_transaction().unwrap();
    pause(&tx, "a").unwrap();
    tx.commit().unwrap();
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let tag = repo.create("Comic").unwrap();
    repo.create("Private").unwrap();
    repo.change_links(FeedTagChange::Add, &[tag.id], &["local".into()])
        .unwrap();
    assert!(active_accounts(&conn).unwrap().is_empty());
    assert!(outbox(&conn, &ch).is_err());
    let items = paused_changes(&conn, "a").unwrap();
    let reviewed: Vec<_> = items.iter().map(|item| item.id.clone()).collect();
    let selected: Vec<_> = items
        .iter()
        .filter(|item| item.name == "Comic")
        .map(|item| item.id.clone())
        .collect();
    assert_eq!(reviewed.len(), 3);
    let tx = conn.unchecked_transaction().unwrap();
    assert!(resume(&tx, "a", &[], &[]).is_err());
    resume(&tx, "a", &reviewed, &selected).unwrap();
    tx.commit().unwrap();
    let sent = outbox(&conn, &ch).unwrap();
    assert_eq!(sent.len(), 2);
    let wire = serde_json::to_string(&sent).unwrap();
    for private in ["Private", "fixture", "example.test", "feed/7"] {
        assert!(!wire.contains(private));
    }
    assert_eq!(repo.list().unwrap().len(), 2);
}

#[test]
fn the_local_mutation_and_outbox_roll_back_together() {
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let tag = repo.create("Comic").unwrap();
    repo.change_links(
        FeedTagChange::Add,
        std::slice::from_ref(&tag.id),
        &["local".into()],
    )
    .unwrap();
    conn.execute_batch(
        "CREATE TRIGGER reject_outbox BEFORE INSERT ON feed_tag_sync_events
         BEGIN SELECT RAISE(ABORT, 'outbox failure'); END;",
    )
    .unwrap();
    assert!(repo.rename(&tag.id, "Other").is_err());
    assert!(repo.delete(&tag.id).is_err());
    assert!(repo
        .change_links(FeedTagChange::Remove, &[tag.id], &["local".into()])
        .is_err());
    let state = repo.list().unwrap();
    assert_eq!(state[0].name, "Comic");
    assert_eq!(state[0].feed_ids, ["local"]);
    let events = outbox(&conn, &ch).unwrap();
    assert_eq!(events.len(), 2);
    assert_eq!(events[1].changes, [link(&state[0].id, true)]);
}
