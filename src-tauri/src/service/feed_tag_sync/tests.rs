use super::*;
use crate::domain::feed_tag::FeedTagChange;
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
use crate::infra::db::test_fixtures::{AccountFixture, FeedFixture};

fn member(db_path: &Path, folder: &Path) -> Mutex<DbManager> {
    let db = DbManager::new(db_path).unwrap();
    let account = AccountFixture::local("a");
    account.insert(db.writer());
    FeedFixture::new(&account.id, "feed")
        .remote_id("feed/17")
        .insert(db.writer());
    db.writer().execute(
        "UPDATE accounts SET kind='FreshRss',server_url='https://example.test',username='fixture'",
        [],
    ).unwrap();
    let db = Mutex::new(db);
    configure(
        &db,
        "a",
        Setting::Choose,
        Some(folder.to_str().unwrap().into()),
    )
    .unwrap();
    db
}

fn tags<T>(db: &Mutex<DbManager>, action: impl FnOnce(SqliteFeedTagRepository<'_>) -> T) -> T {
    let guard = db.lock().unwrap();
    action(SqliteFeedTagRepository::new(guard.writer(), "a").unwrap())
}

fn names(db: &Mutex<DbManager>) -> Vec<String> {
    tags(db, |repo| {
        repo.list()
            .unwrap()
            .into_iter()
            .map(|tag| tag.name)
            .collect()
    })
}

fn channel(db: &Mutex<DbManager>) -> daily::Channel {
    daily::channel(db.lock().unwrap().reader(), "a")
        .unwrap()
        .unwrap()
}

fn sync(db: &Mutex<DbManager>) -> bool {
    let result = run(db).unwrap();
    assert_eq!(result.len(), 1);
    assert!(!result[0].failed, "{:?}", result[0].reason);
    assert_eq!(result[0].rejected, 0);
    let ch = channel(db);
    assert!(daily::outbox(db.lock().unwrap().reader(), &ch)
        .unwrap()
        .is_empty());
    result[0].changed
}

#[test]
fn copied_database_publishes_both_edits_after_a_sequence_collision() {
    let root = tempfile::tempdir().unwrap();
    let first = root.path().join("a.db");
    let second = root.path().join("b.db");
    drop(member(&first, root.path()));
    std::fs::copy(&first, &second).unwrap();
    let a = Mutex::new(DbManager::new(&first).unwrap());
    let b = Mutex::new(DbManager::new(&second).unwrap());
    assert_eq!(channel(&a).device, channel(&b).device);
    tags(&a, |repo| repo.create("Mac").unwrap());
    tags(&b, |repo| repo.create("Windows").unwrap());
    sync(&a);
    assert!(sync(&b));
    assert_ne!(channel(&a).device, channel(&b).device);
    assert!(sync(&a));
    assert_eq!(names(&a), ["Mac", "Windows"]);
    assert_eq!(names(&b), names(&a));
    assert!(!sync(&b));
}

#[test]
fn no_new_files_are_needed_to_release_a_held_name_after_a_local_edit() {
    for delete in [false, true] {
        let root = tempfile::tempdir().unwrap();
        let a = member(&root.path().join("a.db"), root.path());
        let b = member(&root.path().join("b.db"), root.path());
        let local = tags(&a, |repo| repo.create("Comic").unwrap());
        let incoming = tags(&b, |repo| {
            let tag = repo.create("Comic").unwrap();
            repo.change_links(
                FeedTagChange::Add,
                std::slice::from_ref(&tag.id),
                &["feed".into()],
            )
            .unwrap();
            tag
        });
        sync(&b);
        sync(&a);
        assert_eq!(status(&a, "a").unwrap().report.conflicts.len(), 1);
        tags(&a, |repo| {
            if delete {
                repo.delete(&local.id).unwrap();
            } else {
                repo.rename(&local.id, "Archive").unwrap();
            }
        });
        assert!(sync(&a));
        assert!(tags(&a, |repo| repo
            .list()
            .unwrap()
            .iter()
            .any(|tag| tag.id == incoming.id && tag.feed_ids == ["feed"])));
        assert!(!sync(&a));
    }
}

#[test]
fn changing_folders_carries_all_devices_tombstones_and_merges_but_not_private_edits() {
    let old = tempfile::tempdir().unwrap();
    let new = tempfile::tempdir().unwrap();
    let a = member(&old.path().join("a.db"), old.path());
    let b = member(&old.path().join("b.db"), old.path());
    tags(&a, |repo| repo.create("Comic").unwrap());
    tags(&b, |repo| {
        repo.create("Comic").unwrap();
        let removed = repo.create("Old").unwrap();
        repo.delete(&removed.id).unwrap();
    });
    sync(&b);
    sync(&a);
    let conflict = status(&a, "a").unwrap().report.conflicts.pop().unwrap();
    configure(
        &a,
        "a",
        Setting::Merge {
            first: conflict.first,
            second: conflict.second,
            name: conflict.name,
        },
        None,
    )
    .unwrap();
    sync(&a);
    let group = channel(&a).group;
    let mut original = scan(old.path(), &group).unwrap().received;
    configure(&a, "a", Setting::Pause, None).unwrap();
    tags(&a, |repo| repo.create("Private").unwrap());
    configure(
        &a,
        "a",
        Setting::ChangeFolder,
        Some(new.path().to_str().unwrap().into()),
    )
    .unwrap();
    let reviewed = status(&a, "a")
        .unwrap()
        .changes
        .into_iter()
        .map(|edit| edit.id)
        .collect();
    configure(
        &a,
        "a",
        Setting::Resume {
            reviewed,
            selected: vec![],
        },
        None,
    )
    .unwrap();
    sync(&a);
    let mut copied = scan(new.path(), &group).unwrap().received;
    for ops in [&mut original, &mut copied] {
        ops.sort_by(|a, b| (&a.device, a.sequence).cmp(&(&b.device, b.sequence)));
    }
    assert_eq!(copied, original);
    let c = member(&new.path().join("c.db"), new.path());
    assert!(sync(&c));
    assert_eq!(names(&c), ["Comic"]);
    assert!(status(&c, "a").unwrap().report.conflicts.is_empty());
}

#[test]
fn changing_an_active_folder_also_copies_files_not_yet_seen_by_this_device() {
    let old = tempfile::tempdir().unwrap();
    let new = tempfile::tempdir().unwrap();
    let a = member(&old.path().join("a.db"), old.path());
    let b = member(&old.path().join("b.db"), old.path());
    tags(&b, |repo| repo.create("Old").unwrap());
    sync(&b);
    sync(&a);
    let id = tags(&b, |repo| repo.list().unwrap()[0].id.clone());
    tags(&b, |repo| repo.delete(&id).unwrap());
    sync(&b);
    assert_eq!(names(&a), ["Old"]);
    configure(
        &a,
        "a",
        Setting::ChangeFolder,
        Some(new.path().to_str().unwrap().into()),
    )
    .unwrap();
    assert!(sync(&a));
    assert!(names(&a).is_empty());
    let c = member(&new.path().join("c.db"), new.path());
    sync(&c);
    assert!(names(&c).is_empty());
}

#[test]
fn changing_to_a_clones_folder_keeps_already_shared_operation_identities() {
    let old = tempfile::tempdir().unwrap();
    let new = tempfile::tempdir().unwrap();
    let first = old.path().join("first.db");
    let second = new.path().join("second.db");
    let db = member(&first, old.path());
    tags(&db, |repo| repo.create("Shared").unwrap());
    sync(&db);
    let original = channel(&db);
    let published = scan(old.path(), &original.group)
        .unwrap()
        .received
        .remove(0);
    drop(db);
    std::fs::copy(&first, &second).unwrap();
    let db = Mutex::new(DbManager::new(&first).unwrap());
    let clone = Mutex::new(DbManager::new(&second).unwrap());
    let change = |db| {
        configure(
            db,
            "a",
            Setting::ChangeFolder,
            Some(new.path().to_str().unwrap().into()),
        )
        .unwrap()
    };
    change(&clone);
    tags(&clone, |repo| repo.create("Second").unwrap());
    sync(&clone);
    change(&db);
    assert!(sync(&db));
    assert_ne!(channel(&db).device, original.device);
    assert_eq!(names(&db), names(&clone));
    let files = scan(new.path(), &original.group).unwrap().received;
    let copies = files
        .iter()
        .filter(|op| op.clock > 0 && op.changes == published.changes)
        .collect::<Vec<_>>();
    assert_eq!(copies, [&published]);
}

#[test]
fn rejected_history_is_not_overwritten_or_allowed_to_block_repair_and_new_edits() {
    let root = tempfile::tempdir().unwrap();
    let db = member(&root.path().join("test.db"), root.path());
    tags(&db, |repo| {
        repo.create("First").unwrap();
        repo.create("Second").unwrap();
    });
    sync(&db);
    let ch = channel(&db);
    let dir = root
        .path()
        .join("urr-feed-tags-v1")
        .join(&ch.group)
        .join("ops")
        .join(&ch.device);
    let damaged = dir.join("00000001.json");
    let missing = dir.join("00000002.json");
    let previous = std::fs::read(&missing).unwrap();
    std::fs::write(&damaged, "[").unwrap();
    std::fs::remove_file(&missing).unwrap();
    tags(&db, |repo| repo.create("Third").unwrap());
    let outcome = run(&db).unwrap().remove(0);
    assert!(!outcome.failed);
    assert_eq!(outcome.rejected, 1);
    assert_eq!(std::fs::read(&damaged).unwrap(), b"[");
    assert_eq!(std::fs::read(&missing).unwrap(), previous);
    assert!(dir.join("00000003.json").is_file());
    assert!(daily::outbox(db.lock().unwrap().reader(), &ch)
        .unwrap()
        .is_empty());
}
