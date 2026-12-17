mod transfer;

use super::*;
use crate::infra::db::migration::run_migrations;
use crate::infra::db::test_fixtures::{AccountFixture, FeedFixture};

fn fixture() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
    run_migrations(&mut conn).unwrap();
    for (id, feeds) in [("a", &["f", "g"][..]), ("b", &["h"][..])] {
        let account = AccountFixture::local(id);
        account.insert(&conn);
        for feed in feeds {
            FeedFixture::new(&account.id, *feed).insert(&conn);
        }
    }
    conn
}

#[test]
fn names_and_assignments_are_scoped_to_the_account_and_survive_rename() {
    let conn = fixture();
    let a = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let b = SqliteFeedTagRepository::new(&conn, "b").unwrap();
    let first = a.create("  News  ").unwrap();
    assert_eq!(first.name, "News");
    assert!(a.create("news").is_err());
    let other = b.create("news").unwrap();
    assert!(b.delete(&first.id).is_err());
    assert!(b.rename(&first.id, "Other").is_err());
    let second = a.create("Tech").unwrap();
    assert!(a.rename(&second.id, " NEWS ").is_err());
    let tags = [first.id.clone(), second.id.clone(), first.id.clone()];
    let feeds = ["g".into(), "f".into(), "g".into()];
    for _ in 0..2 {
        a.change_links(FeedTagChange::Add, &tags, &feeds).unwrap();
    }
    let renamed = a.rename(&first.id, "Daily").unwrap();
    assert_eq!(renamed.id, first.id);
    assert_eq!(renamed.feed_ids, ["f", "g"]);
    for _ in 0..2 {
        a.change_links(FeedTagChange::Remove, &tags, &["g".into()])
            .unwrap();
    }
    let listed = a.list().unwrap();
    assert_eq!(listed.len(), 2);
    assert_eq!(listed[0].name, "Daily");
    assert_eq!(listed[1].name, "Tech");
    assert!(listed.iter().all(|tag| tag.feed_ids == ["f"]));
    assert_eq!(b.list().unwrap(), [other]);
}

#[test]
fn invalid_targets_and_mid_write_failures_leave_the_batch_unchanged() {
    let conn = fixture();
    let a = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let b = SqliteFeedTagRepository::new(&conn, "b").unwrap();
    let tag = a.create("Tech").unwrap().id;
    let foreign = b.create("Tech").unwrap().id;
    let tags = std::slice::from_ref(&tag);
    a.change_links(FeedTagChange::Add, tags, &["f".into()])
        .unwrap();
    let before = a.list().unwrap();
    for (change, target) in [(FeedTagChange::Add, "g"), (FeedTagChange::Remove, "f")] {
        for invalid in ["", "missing", "h"] {
            assert!(a
                .change_links(change, tags, &[target.into(), invalid.into()])
                .is_err());
        }
        for invalid in ["", "missing", &foreign] {
            assert!(a
                .change_links(change, &[tag.clone(), invalid.into()], &[target.into()])
                .is_err());
        }
        assert!(a.change_links(change, tags, &[]).is_err());
        assert!(a.change_links(change, &[], &[target.into()]).is_err());
        assert_eq!(a.list().unwrap(), before);
    }
    conn.execute_batch(
        "CREATE TRIGGER fail_link BEFORE INSERT ON feed_tag_links WHEN NEW.feed_id = 'g'
         BEGIN SELECT RAISE(ABORT, 'write failed'); END;",
    )
    .unwrap();
    a.change_links(FeedTagChange::Remove, tags, &["f".into()])
        .unwrap();
    assert!(a
        .change_links(FeedTagChange::Add, tags, &["f".into(), "g".into()])
        .is_err());
    assert!(a.list().unwrap()[0].feed_ids.is_empty());
}

#[test]
fn composite_foreign_keys_reject_cross_account_links_and_cascade_deletions() {
    let conn = fixture();
    let a = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let tag = a.create("Local").unwrap().id;
    for account in ["a", "b"] {
        let err = conn
            .execute(
                "INSERT INTO feed_tag_links (account_id, feed_id, tag_id) VALUES (?1, 'h', ?2)",
                [account, &tag],
            )
            .expect_err("feed and tag must belong to the link account");
        assert!(matches!(err, rusqlite::Error::SqliteFailure(e, _)
            if e.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY));
    }
    a.change_links(
        FeedTagChange::Add,
        std::slice::from_ref(&tag),
        &["f".into(), "g".into()],
    )
    .unwrap();
    conn.execute("DELETE FROM feeds WHERE id = 'f'", [])
        .unwrap();
    assert_eq!(a.list().unwrap()[0].feed_ids, ["g"]);
    a.delete(&tag).unwrap();
    assert!(!conn
        .prepare("SELECT 1 FROM feed_tag_links")
        .unwrap()
        .exists([])
        .unwrap());
    let remaining = a.create("Other").unwrap();
    a.change_links(FeedTagChange::Add, &[remaining.id], &["g".into()])
        .unwrap();
    conn.execute("DELETE FROM accounts WHERE id = 'a'", [])
        .unwrap();
    assert!(a.list().unwrap().is_empty());
    assert!(!conn
        .prepare("PRAGMA foreign_key_check")
        .unwrap()
        .exists([])
        .unwrap());
}
