use super::super::transfer::{apply_additions, import, snapshot};
use super::{fixture, Connection, FeedFixture, FeedTagChange, SqliteFeedTagRepository};
use crate::domain::feed_tag::transfer::plan::Disposition;
use crate::domain::feed_tag::transfer::{TagAssignment, TagDefinition, TagFile};
use crate::domain::types::AccountId;

fn source_file(conn: &Connection) -> TagFile {
    let a = SqliteFeedTagRepository::new(conn, "a").unwrap();
    let tag = a.create("Comic").unwrap();
    a.create("Empty").unwrap();
    a.change_links(FeedTagChange::Add, &[tag.id], &["f".into(), "g".into()])
        .unwrap();
    let (text, stats) = snapshot(conn, "a").unwrap().export().unwrap();
    assert_eq!((stats.tags, stats.links, stats.omitted), (2, 2, 0));
    assert!(!text.contains("example.test"));
    assert!(!text.contains("test-user"));
    assert!(!text.contains("feed/"));
    TagFile::parse(&text).unwrap()
}

#[test]
fn fresh_rss_uses_remote_identity_and_preserves_unused_tags_without_replacing_local_data() {
    let conn = fixture();
    conn.execute_batch(
        "UPDATE accounts SET kind = 'FreshRss', username = 'test-user',
             server_url = 'https://example.test/news/';
         UPDATE accounts SET server_url = 'https://EXAMPLE.test/news/api/greader.php'
             WHERE id = 'b';
         UPDATE feeds SET remote_id = 'feed/1' WHERE id IN ('f','h');
         UPDATE feeds SET remote_id = 'feed/2' WHERE id = 'g';",
    )
    .unwrap();
    let file = source_file(&conn);
    let b = SqliteFeedTagRepository::new(&conn, "b").unwrap();
    let keep = b.create("Keep").unwrap();
    b.change_links(FeedTagChange::Add, &[keep.id], &["h".into()])
        .unwrap();
    let (before, changes) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert_eq!(before.rows[0].links.unmatched, 1);
    assert_eq!(changes.links[0].feed_id, "h");
    assert_eq!(b.list().unwrap().len(), 1);
    assert!(import(&conn, "b", &file, &before.revision).unwrap());
    let tags = b.list().unwrap();
    assert_eq!(tags.len(), 3);
    assert_eq!(tags[0].id, file.tags[0].id);
    assert_eq!(tags[0].feed_ids, ["h"]);
    assert!(tags[1].feed_ids.is_empty());
    assert_eq!(tags[2].feed_ids, ["h"]);
    let (after, next) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert_eq!(after.rows[0].status, Disposition::Existing);
    assert_eq!(after.rows[0].links.existing, 1);
    assert!(next.tags.is_empty() && next.links.is_empty());
    assert!(!import(&conn, "b", &file, &before.revision).unwrap());
    assert!(import(&conn, "b", &file, &after.revision).unwrap());
    assert_eq!(b.list().unwrap(), tags);
}

#[test]
fn other_accounts_require_one_url_match_and_a_fresh_preview_before_writing() {
    let conn = fixture();
    conn.execute_batch(
        "UPDATE feeds SET url = 'https://EXAMPLE.test/feeds/f.xml#one' WHERE id = 'h';",
    )
    .unwrap();
    let file = source_file(&conn);
    let (preview, changes) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert_eq!(changes.links.len(), 1);
    assert_eq!(preview.rows[0].links.unmatched, 1);
    let mut duplicate = FeedFixture::new(&AccountId("b".into()), "second");
    duplicate.url = "https://example.test/feeds/f.xml#two".into();
    duplicate.insert(&conn);
    assert!(!import(&conn, "b", &file, &preview.revision).unwrap());
    let b = SqliteFeedTagRepository::new(&conn, "b").unwrap();
    assert!(b.list().unwrap().is_empty());
    let (ambiguous, additions) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert_eq!(ambiguous.rows[0].links.conflict, 1);
    assert!(additions.links.is_empty());
    b.create("COMIC").unwrap();
    let (conflict, _) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert_eq!(conflict.rows[0].status, Disposition::Conflict);
    assert_eq!(conflict.rows[0].links.conflict, 2);
    assert!(import(&conn, "b", &file, &conflict.revision).unwrap());
    let tags = b.list().unwrap();
    assert_eq!(tags[0].name, "COMIC");
    assert!(tags[0].feed_ids.is_empty());
    assert_eq!(tags[1].name, "Empty");
}

#[test]
fn validation_rejects_untrusted_files_and_does_not_export_secret_feed_identifiers() {
    let conn = fixture();
    conn.execute_batch(
        "UPDATE feeds SET url = 'https://name:secret@example.test/feed' WHERE id = 'f';
         UPDATE feeds SET url = 'https://example.test/feed?access_token=secret' WHERE id = 'g';",
    )
    .unwrap();
    let a = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let tag = a.create("Safe").unwrap();
    a.change_links(FeedTagChange::Add, &[tag.id], &["f".into(), "g".into()])
        .unwrap();
    let (text, stats) = snapshot(&conn, "a").unwrap().export().unwrap();
    assert_eq!((stats.links, stats.omitted), (0, 2));
    assert!(!text.contains("secret"));
    let original: serde_json::Value = serde_json::from_str(&text).unwrap();
    for (key, value) in [
        ("version", serde_json::json!(2)),
        ("username", serde_json::json!("unexpected")),
        ("tags", serde_json::json!([{"id":"bad", "name":"news"}])),
        ("assignments", serde_json::json!([{"tag_id":"missing"}])),
    ] {
        let mut malformed = original.clone();
        malformed[key] = value;
        assert!(TagFile::parse(&malformed.to_string()).is_err());
    }
    assert!(TagFile::parse(&" ".repeat(8 * 1024 * 1024 + 1)).is_err());
}

#[test]
fn transfer_rolls_back_on_link_failure_and_the_shared_writer_returns_only_actual_insertions() {
    let conn = fixture();
    conn.execute_batch(
        "UPDATE feeds SET url = 'https://example.test/feeds/f.xml' WHERE id = 'h';
         CREATE TRIGGER refuse_import BEFORE INSERT ON feed_tag_links WHEN NEW.account_id = 'b'
         BEGIN SELECT RAISE(ABORT, 'failure'); END;",
    )
    .unwrap();
    let file = source_file(&conn);
    let (preview, _) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert!(import(&conn, "b", &file, &preview.revision).is_err());
    let b = SqliteFeedTagRepository::new(&conn, "b").unwrap();
    assert!(b.list().unwrap().is_empty());
    conn.execute_batch("DROP TRIGGER refuse_import;").unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    let tags = [TagDefinition {
        id: file.tags[0].id.clone(),
        name: "Comic".into(),
    }];
    let mut links = [TagAssignment {
        tag_id: tags[0].id.clone(),
        feed_id: "h".into(),
    }];
    let added = apply_additions(&tx, "b", &tags, &links).unwrap();
    assert_eq!(added.tags, tags);
    assert_eq!(added.links, links);
    let again = apply_additions(&tx, "b", &tags, &links).unwrap();
    assert!(again.tags.is_empty() && again.links.is_empty());
    links[0].feed_id = "f".into();
    assert!(apply_additions(&tx, "b", &tags, &links).is_err());
    tx.rollback().unwrap();
    assert!(b.list().unwrap().is_empty());
}

#[test]
fn renamed_local_tag_retains_its_name_and_assignments_when_ids_match() {
    let conn = fixture();
    let file = source_file(&conn);
    let local = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let id = file.tags[0].id.clone();
    local.rename(&id, "Renamed").unwrap();
    local
        .change_links(FeedTagChange::Remove, &[id], &["g".into()])
        .unwrap();
    let before = local.list().unwrap();
    let (preview, additions) = snapshot(&conn, "a").unwrap().plan("a", &file).unwrap();
    assert_eq!(preview.rows[0].status, Disposition::Conflict);
    assert_eq!(preview.rows[0].links.conflict, 2);
    assert!(additions.links.is_empty());
    assert!(import(&conn, "a", &file, &preview.revision).unwrap());
    assert_eq!(local.list().unwrap(), before);
}

#[test]
fn local_and_fresh_rss_match_only_by_unique_url_in_either_direction() {
    for fresh in ["a", "b"] {
        let conn = fixture();
        conn.execute(
            "UPDATE accounts SET kind = 'FreshRss', username = 'test-user',
               server_url = 'https://example.test' WHERE id = ?1",
            [fresh],
        )
        .unwrap();
        conn.execute_batch(
            "UPDATE feeds SET remote_id = 'feed/1' WHERE id IN ('g', 'h');
             UPDATE feeds SET url = 'https://example.test/feeds/f.xml' WHERE id = 'h';",
        )
        .unwrap();
        let file = source_file(&conn);
        let (preview, changes) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
        assert_eq!(preview.rows[0].links.unmatched, 1);
        assert_eq!(changes.links.len(), 1);
        assert_eq!(changes.links[0].feed_id, "h");
        assert!(import(&conn, "b", &file, &preview.revision).unwrap());
        let tags = SqliteFeedTagRepository::new(&conn, "b")
            .unwrap()
            .list()
            .unwrap();
        assert_eq!(tags[0].feed_ids, ["h"]);
    }
}

#[test]
fn missing_remote_id_uses_unique_url_without_overriding_a_different_remote_id() {
    let conn = fixture();
    conn.execute_batch(
        "UPDATE accounts SET kind = 'FreshRss', username = 'test-user',
           server_url = 'https://example.test';
         UPDATE feeds SET remote_id = NULL WHERE id = 'f';
         UPDATE feeds SET remote_id = 'feed/2' WHERE id = 'g';
         UPDATE feeds SET remote_id = 'feed/1', url = 'https://example.test/feeds/f.xml' WHERE id = 'h';",
    ).unwrap();
    let file = source_file(&conn);
    let target = snapshot(&conn, "b").unwrap();
    let (preview, changes) = target.plan("b", &file).unwrap();
    assert_eq!(preview.rows[0].links.add, 1);
    assert_eq!(changes.links[0].feed_id, "h");
    conn.execute_batch("UPDATE feeds SET url = 'https://example.test/feeds/g.xml' WHERE id = 'h';")
        .unwrap();
    let (mismatch, _) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert_eq!(mismatch.rows[0].links.unmatched, 2);
}

#[test]
fn distinct_source_keys_resolving_to_one_destination_count_only_one_addition() {
    let conn = fixture();
    conn.execute_batch(
        "UPDATE accounts SET kind = 'FreshRss', username = 'test-user',
           server_url = 'https://example.test';
         UPDATE feeds SET remote_id = NULL WHERE id = 'f';
         UPDATE feeds SET remote_id = 'feed/2' WHERE id = 'g';
         UPDATE feeds SET remote_id = 'feed/2', url = 'https://example.test/feeds/f.xml' WHERE id = 'h';",
    ).unwrap();
    let file = source_file(&conn);
    let (preview, changes) = snapshot(&conn, "b").unwrap().plan("b", &file).unwrap();
    assert_eq!(preview.rows[0].links.add, 1);
    assert_eq!(preview.rows[0].links.existing, 1);
    assert_eq!(changes.links.len(), 1);
}
