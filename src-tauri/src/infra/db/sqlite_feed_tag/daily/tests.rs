use super::apply::{split_conflicts, Conflict};
use super::*;
use crate::domain::feed_tag::transfer::plan::Disposition;
use crate::domain::feed_tag::transfer::{TagAssignment, TagDefinition, TagFile};
use crate::domain::feed_tag::FeedTagChange;
use crate::infra::db::migration::run_migrations;
use crate::infra::db::sqlite_feed_tag::transfer::{apply_additions, import, snapshot};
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
    assert!(ordered(&conn, "a", false).unwrap().is_empty());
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

fn set_paused(conn: &Connection) {
    let tx = conn.unchecked_transaction().unwrap();
    pause(&tx, "a").unwrap();
    tx.commit().unwrap();
}

fn review_ids(conn: &Connection) -> Vec<String> {
    paused_changes(conn, "a")
        .unwrap()
        .into_iter()
        .map(|change| change.id)
        .collect()
}

fn resume_with(conn: &Connection, selected: &[String]) {
    let tx = conn.unchecked_transaction().unwrap();
    resume(&tx, "a", &review_ids(&tx), selected).unwrap();
    tx.commit().unwrap();
}

#[test]
fn a_private_rename_cannot_turn_into_a_shared_merge() {
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    receive(&conn, &ch, &[remote(&ch, 1, vec![name(TAG, "Comic")])]);
    set_paused(&conn);
    repo.rename(TAG, "Pick").unwrap();
    resume_with(&conn, &[]);
    let result = receive(&conn, &ch, &[remote(&ch, 3, vec![name(OTHER, "Pick")])]);
    assert!(result.conflicts.is_empty());
    assert_eq!(result.local_conflicts, ["Pick"]);
    assert_eq!(inspect(&conn, "a").unwrap().local_conflicts, ["Pick"]);

    let tx = conn.unchecked_transaction().unwrap();
    assert!(confirm_merge(&tx, "a", TAG.into(), OTHER.into(), "Pick".into()).is_err());
    tx.commit().unwrap();
    let shared = shared_projection(&conn, "a").unwrap();
    assert_eq!(shared.names[TAG], "Comic");
    assert_eq!(shared.names[OTHER], "Pick");
    assert!(shared.aliases.is_empty());
    assert!(outbox(&conn, &ch).unwrap().is_empty());
    let tags = repo.list().unwrap();
    assert_eq!((tags.len(), tags[0].name.as_str()), (1, "Pick"));
}

#[test]
fn private_tag_changes_from_ui_and_transfer_wait_for_explicit_name_and_link_selection() {
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let account = AccountFixture::local("a");
    FeedFixture::new(&account.id, "extra")
        .remote_id("feed/8")
        .insert(&conn);
    set_paused(&conn);
    let id = repo.create("Local").unwrap().id;
    resume_with(&conn, &[]);

    repo.change_links(
        FeedTagChange::Add,
        std::slice::from_ref(&id),
        &["local".into()],
    )
    .unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    let added = apply_additions(
        &tx,
        "a",
        &[],
        &[TagAssignment {
            tag_id: id.clone(),
            feed_id: "extra".into(),
        }],
    )
    .unwrap();
    assert_eq!(added.links.len(), 1);
    tx.commit().unwrap();
    assert_eq!(review_ids(&conn).len(), 3);
    repo.rename(&id, "Local rename").unwrap();
    assert!(outbox(&conn, &ch).unwrap().is_empty());
    assert!(shared_projection(&conn, "a").unwrap().names.is_empty());
    assert_eq!(repo.list().unwrap()[0].feed_ids, ["extra", "local"]);

    set_paused(&conn);
    let reviewed = review_ids(&conn);
    let choices = paused_changes(&conn, "a").unwrap();
    let one_link = choices
        .iter()
        .find(|choice| choice.action == "add")
        .unwrap();
    let definition = one_link.requires.clone().unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    assert!(resume(&tx, "a", &reviewed, std::slice::from_ref(&one_link.id)).is_err());
    tx.commit().unwrap();
    resume_with(&conn, &[definition, one_link.id.clone()]);
    let sent: Vec<_> = outbox(&conn, &ch)
        .unwrap()
        .into_iter()
        .flat_map(|op| op.changes)
        .collect();
    assert_eq!(sent.len(), 2);
    assert!(sent.contains(&name(&id, "Local rename")));
    assert_eq!(
        sent.iter()
            .filter(|edit| matches!(edit, Change::Link { .. }))
            .count(),
        1
    );
}

#[test]
fn reimporting_pre_merge_or_pre_delete_json_cannot_revive_retired_ids() {
    const DELETED: &str = "01234567-89ab-4cde-a003-0123456789ab";
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    receive(
        &conn,
        &ch,
        &[remote(
            &ch,
            1,
            vec![
                name(TAG, "Canonical"),
                name(OTHER, "Old"),
                name(DELETED, "Deleted"),
            ],
        )],
    );
    let (old_json, _) = snapshot(&conn, "a").unwrap().export().unwrap();
    let file = TagFile::parse(&old_json).unwrap();
    let (before, _) = snapshot(&conn, "a").unwrap().plan("a", &file).unwrap();
    receive(
        &conn,
        &ch,
        &[remote(
            &ch,
            2,
            vec![
                Change::Merge {
                    keep: TAG.into(),
                    other: OTHER.into(),
                },
                Change::Delete {
                    tag: DELETED.into(),
                },
            ],
        )],
    );
    let (preview, added) = snapshot(&conn, "a").unwrap().plan("a", &file).unwrap();
    assert_eq!(
        preview
            .rows
            .iter()
            .filter(|row| row.status == Disposition::Conflict)
            .count(),
        2
    );
    assert_eq!(added, Additions::default());
    assert!(!import(&conn, "a", &file, &before.revision).unwrap());
    assert!(import(&conn, "a", &file, &preview.revision).unwrap());
    let tx = conn.unchecked_transaction().unwrap();
    assert!(apply_additions(
        &tx,
        "a",
        &[TagDefinition {
            id: OTHER.into(),
            name: "Old".into()
        }],
        &[]
    )
    .is_err());
    assert!(apply_additions(
        &tx,
        "a",
        &[TagDefinition {
            id: DELETED.into(),
            name: "Deleted".into()
        }],
        &[]
    )
    .is_err());
    tx.commit().unwrap();
    receive(&conn, &ch, &[]);
    let tags = repo.list().unwrap();
    assert_eq!((tags.len(), tags[0].name.as_str()), (1, "Canonical"));
    assert!(outbox(&conn, &ch).unwrap().is_empty());
}

#[test]
fn merge_preserves_each_tags_assignments_at_the_merge_point_and_honors_later_unlink() {
    let conn = fixture();
    let ch = start(&conn);
    let account = AccountFixture::local("a");
    FeedFixture::new(&account.id, "extra")
        .remote_id("feed/8")
        .insert(&conn);
    let other_feed = Change::Link {
        tag: OTHER.into(),
        remote: remote_digest("feed/8").unwrap(),
        assigned: true,
    };
    receive(
        &conn,
        &ch,
        &[
            remote(
                &ch,
                1,
                vec![
                    name(TAG, "One"),
                    name(OTHER, "Two"),
                    link(TAG, true),
                    link(OTHER, true),
                    other_feed,
                ],
            ),
            remote(&ch, 2, vec![link(OTHER, false)]),
            remote(
                &ch,
                3,
                vec![Change::Merge {
                    keep: TAG.into(),
                    other: OTHER.into(),
                }],
            ),
        ],
    );
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let merged = repo.list().unwrap();
    assert_eq!(merged.len(), 1);
    assert_eq!(merged[0].feed_ids, ["extra", "local"]);
    let mut concurrent = remote(&ch, 3, vec![link(OTHER, false)]);
    concurrent.device = TABLET.into();
    receive(&conn, &ch, &[concurrent]);
    assert_eq!(repo.list().unwrap()[0].feed_ids, ["extra", "local"]);
    receive(&conn, &ch, &[remote(&ch, 4, vec![link(OTHER, false)])]);
    assert_eq!(repo.list().unwrap()[0].feed_ids, ["extra"]);
}

#[test]
fn a_pending_name_conflict_keeps_receipt_and_defers_only_tags_blocked_by_retained_names() {
    const BLOCKED: &str = "01234567-89ab-4cde-a003-0123456789ab";
    const CHAINED: &str = "01234567-89ab-4cde-a004-0123456789ab";
    const UNRELATED: &str = "01234567-89ab-4cde-a005-0123456789ab";
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    receive(
        &conn,
        &ch,
        &[remote(
            &ch,
            1,
            vec![name(TAG, "Old"), name(BLOCKED, "Backup")],
        )],
    );

    let report = receive(
        &conn,
        &ch,
        &[remote(
            &ch,
            2,
            vec![
                name(TAG, "Duplicate"),
                name(OTHER, "Duplicate"),
                name(BLOCKED, "Old"),
                name(CHAINED, "Backup"),
                name(UNRELATED, "Independent"),
            ],
        )],
    );
    assert_eq!(report.conflicts.len(), 1);
    assert!(report.local_conflicts.is_empty());
    assert_eq!(
        shared_projection(&conn, "a").unwrap().names[CHAINED],
        "Backup"
    );
    let visible = repo.list().unwrap();
    assert!(visible
        .iter()
        .any(|tag| tag.id == UNRELATED && tag.name == "Independent"));
    assert!(visible.iter().any(|tag| tag.id == TAG && tag.name == "Old"));
    assert!(visible
        .iter()
        .any(|tag| tag.id == BLOCKED && tag.name == "Backup"));
    assert!(visible.iter().all(|tag| tag.id != CHAINED));

    let conflict = inspect(&conn, "a")
        .unwrap()
        .conflicts
        .into_iter()
        .next()
        .unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    let resolved = confirm_merge(&tx, "a", conflict.first, conflict.second, conflict.name).unwrap();
    tx.commit().unwrap();
    assert!(resolved.conflicts.is_empty());
    let stored: BTreeMap<_, _> = repo
        .list()
        .unwrap()
        .into_iter()
        .map(|tag| (tag.id, tag.name))
        .collect();
    assert_eq!(stored[TAG], "Duplicate");
    assert_eq!(stored[BLOCKED], "Old");
    assert_eq!(stored[CHAINED], "Backup");
    assert_eq!(stored[UNRELATED], "Independent");
}

#[test]
fn a_restored_database_rejoins_without_reviving_deleted_tags_or_leaking_private_changes() {
    let conn = fixture();
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let deleted = repo.create("Removed").unwrap();
    let kept = repo.create("Kept").unwrap();
    let ch = start(&conn);
    let written = outbox(&conn, &ch).unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    acknowledge(&tx, &ch, &written).unwrap();
    tx.commit().unwrap();
    set_paused(&conn);
    repo.create("Only here").unwrap();
    resume_with(&conn, &[]);
    let mut later = remote(&ch, 7, vec![Change::Delete { tag: deleted.id }]);
    later.device = ch.device.clone();
    assert!(compare_folder(&conn, &ch, written)
        .unwrap()
        .incoming
        .is_empty());
    assert!(compare_folder(&conn, &ch, Vec::new())
        .unwrap()
        .incoming
        .is_empty());
    let fresh = compare_folder(&conn, &ch, vec![later.clone()])
        .unwrap()
        .incoming;
    let tx = conn.unchecked_transaction().unwrap();
    let (next, changed) = receive_batch(&tx, &ch, &fresh).unwrap();
    tx.commit().unwrap();
    assert!(changed);
    assert_ne!(ch.device, next.device);
    let pending = outbox(&conn, &next).unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].device, next.device);
    assert_eq!(pending[0].clock, 0);
    assert_eq!(pending[0].changes, [name(&kept.id, "Kept")]);
    assert!(compare_folder(&conn, &next, vec![later])
        .unwrap()
        .incoming
        .is_empty());
    assert_eq!(repo.list().unwrap().len(), 2);
}

#[test]
fn a_cloned_writer_rekeys_a_collision_and_preserves_both_devices_edits() {
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let own = repo.create("Mac").unwrap();
    let mut clone = outbox(&conn, &ch).unwrap().remove(0);
    clone.changes = vec![name(TAG, "Windows")];
    let fresh = compare_folder(&conn, &ch, vec![clone.clone()])
        .unwrap()
        .incoming;
    let tx = conn.unchecked_transaction().unwrap();
    let (next, _) = receive_batch(&tx, &ch, &fresh).unwrap();
    tx.commit().unwrap();
    let pending = outbox(&conn, &next).unwrap();
    assert_ne!(ch.device, next.device);
    assert!(pending.iter().all(|op| op.device == next.device));
    assert!(pending
        .iter()
        .any(|op| op.clock > 0 && op.changes == [name(&own.id, "Mac")]));
    assert!(compare_folder(&conn, &next, vec![clone])
        .unwrap()
        .incoming
        .is_empty());
    assert_eq!(repo.list().unwrap().len(), 2);
}

#[test]
fn changing_folders_preserves_pause_and_disconnect_leaves_local_tags_intact() {
    let conn = fixture();
    let ch = start(&conn);
    let repo = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    repo.create("Local").unwrap();
    set_paused(&conn);
    let tx = conn.unchecked_transaction().unwrap();
    change_folder(&tx, "a", "new").unwrap();
    tx.commit().unwrap();
    assert!(active_accounts(&conn).unwrap().is_empty());
    resume_with(&conn, &[]);
    let moved = channel(&conn, "a").unwrap().unwrap();
    assert_eq!(moved.device, ch.device);
    assert_eq!(moved.folder.as_deref(), Some("new"));
    let tx = conn.unchecked_transaction().unwrap();
    disconnect(&tx, "a").unwrap();
    tx.commit().unwrap();
    assert!(channel(&conn, "a").unwrap().is_none());
    assert!(ordered(&conn, "a", false).unwrap().is_empty());
    assert_eq!(repo.list().unwrap().len(), 1);
    assert_ne!(start(&conn).device, ch.device);
}

#[test]
fn split_conflicts_deduplicates_local_names_and_sorts_them_ascending() {
    let conn = fixture();
    let visible = vec![
        Conflict {
            name: "beta".into(),
            first: TAG.into(),
            second: OTHER.into(),
        },
        Conflict {
            name: "Alpha".into(),
            first: TAG.into(),
            second: PHONE.into(),
        },
        Conflict {
            name: "beta".into(),
            first: OTHER.into(),
            second: PHONE.into(),
        },
    ];
    let (mergeable, local) = split_conflicts(&conn, "a", &visible).unwrap();
    assert!(mergeable.is_empty());
    assert_eq!(local, ["Alpha", "beta"]);
}

#[test]
fn split_conflicts_trims_local_names_and_drops_blank_ones() {
    let conn = fixture();
    let visible = vec![
        Conflict {
            name: "  ".into(),
            first: TAG.into(),
            second: OTHER.into(),
        },
        Conflict {
            name: String::new(),
            first: TAG.into(),
            second: PHONE.into(),
        },
        Conflict {
            name: "\u{feff}".into(),
            first: OTHER.into(),
            second: TABLET.into(),
        },
        Conflict {
            name: "  gamma ".into(),
            first: OTHER.into(),
            second: PHONE.into(),
        },
        Conflict {
            name: "gamma".into(),
            first: TAG.into(),
            second: TABLET.into(),
        },
    ];
    let (mergeable, local) = split_conflicts(&conn, "a", &visible).unwrap();
    assert!(mergeable.is_empty());
    assert_eq!(local, ["gamma"]);
}
