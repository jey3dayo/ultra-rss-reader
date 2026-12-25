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

#[test]
fn reorder_persists_manual_order_while_legacy_name_order_remains_for_internal_reads() {
    let conn = fixture();
    let a = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let zulu = a.create("Zulu").unwrap();
    let alpha = a.create("Alpha").unwrap();
    let mike = a.create("Mike").unwrap();
    a.change_links(
        FeedTagChange::Add,
        std::slice::from_ref(&zulu.id),
        &["f".into(), "g".into()],
    )
    .unwrap();

    let names = |tags: Vec<crate::domain::feed_tag::FeedTag>| {
        tags.into_iter().map(|tag| tag.name).collect::<Vec<_>>()
    };
    assert_eq!(names(a.list_ordered().unwrap()), ["Alpha", "Mike", "Zulu"]);
    assert_eq!(names(a.list().unwrap()), ["Alpha", "Mike", "Zulu"]);

    let reordered = a
        .reorder(&[zulu.id.clone(), mike.id.clone(), alpha.id.clone()])
        .unwrap();
    assert_eq!(reordered[0].feed_ids, ["f", "g"]);
    assert_eq!(names(reordered), ["Zulu", "Mike", "Alpha"]);
    assert_eq!(names(a.list_ordered().unwrap()), ["Zulu", "Mike", "Alpha"]);
    assert_eq!(names(a.list().unwrap()), ["Alpha", "Mike", "Zulu"]);

    let beta = a.create("Beta").unwrap();
    assert_eq!(
        names(a.list_ordered().unwrap()),
        ["Zulu", "Mike", "Alpha", "Beta"]
    );
    a.rename(&zulu.id, "Aardvark").unwrap();
    assert_eq!(
        names(a.list_ordered().unwrap()),
        ["Aardvark", "Mike", "Alpha", "Beta"]
    );
    a.delete(&mike.id).unwrap();
    assert_eq!(
        names(a.list_ordered().unwrap()),
        ["Aardvark", "Alpha", "Beta"]
    );
    assert!(a.delete(&beta.id).is_ok());
}

#[test]
fn reorder_rejects_non_permutations_and_keeps_accounts_separate() {
    let conn = fixture();
    let a = SqliteFeedTagRepository::new(&conn, "a").unwrap();
    let b = SqliteFeedTagRepository::new(&conn, "b").unwrap();
    let zulu = a.create("Zulu").unwrap();
    let alpha = a.create("Alpha").unwrap();
    let other = b.create("Zulu").unwrap();

    for ordered in [
        vec![zulu.id.clone()],
        vec![zulu.id.clone(), zulu.id.clone()],
        vec![zulu.id.clone(), "missing".into()],
        vec![zulu.id.clone(), other.id.clone()],
        vec![],
    ] {
        let error = a
            .reorder(&ordered)
            .expect_err("invalid feed tag permutation should be rejected");
        assert!(matches!(
            error,
            DomainError::Validation(message)
                if message == "Feed tag list is out of date. Try again."
        ));
    }
    assert_eq!(
        a.list_ordered()
            .unwrap()
            .into_iter()
            .map(|tag| tag.name)
            .collect::<Vec<_>>(),
        ["Alpha", "Zulu"]
    );

    a.reorder(&[zulu.id, alpha.id]).unwrap();
    assert_eq!(
        a.list_ordered()
            .unwrap()
            .into_iter()
            .map(|tag| tag.name)
            .collect::<Vec<_>>(),
        ["Zulu", "Alpha"]
    );
    assert_eq!(
        b.list_ordered()
            .unwrap()
            .into_iter()
            .map(|tag| tag.name)
            .collect::<Vec<_>>(),
        ["Zulu"]
    );
    assert!(matches!(
        SqliteFeedTagRepository::new(&conn, "missing")
            .unwrap()
            .reorder(&[]),
        Err(DomainError::Validation(message)) if message == "Account not found"
    ));
}
