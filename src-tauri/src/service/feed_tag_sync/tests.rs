use super::*;
use crate::domain::feed_tag::FeedTagChange;
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
use crate::infra::db::test_fixtures::{AccountFixture, FeedFixture};

fn member_with_username(db_path: &Path, folder: &Path, username: &str) -> Mutex<DbManager> {
    let db = DbManager::new(db_path).unwrap();
    let account = AccountFixture::local("a");
    account.insert(db.writer());
    FeedFixture::new(&account.id, "feed")
        .remote_id("feed/17")
        .insert(db.writer());
    db.writer()
        .execute(
            "UPDATE accounts SET kind='FreshRss',server_url='https://example.test',username=?1",
            [username],
        )
        .unwrap();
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

fn member(db_path: &Path, folder: &Path) -> Mutex<DbManager> {
    member_with_username(db_path, folder, "fixture")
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

fn operations(root: &Path, ch: &daily::Channel) -> std::path::PathBuf {
    root.join("urr-feed-tags-v1")
        .join(&ch.group)
        .join("ops")
        .join(&ch.device)
}

const OLD_SYNC: &str = "2000-01-01T00:00:00.000Z";

fn set_last_sync_at(db: &Mutex<DbManager>, value: &str) {
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "UPDATE feed_tag_sync SET last_sync_at=?1 WHERE account_id='a'",
            [value],
        )
        .unwrap();
}

fn last_sync_at(db: &Mutex<DbManager>) -> Option<String> {
    daily::last_sync_at(db.lock().unwrap().reader(), "a").unwrap()
}

fn assert_last_sync_unchanged(db: &Mutex<DbManager>) {
    assert_eq!(last_sync_at(db).as_deref(), Some(OLD_SYNC));
}

fn assert_last_sync_advanced(db: &Mutex<DbManager>) {
    let value = last_sync_at(db).expect("last_sync_at should be set");
    assert_ne!(value, OLD_SYNC);
    assert!(value.as_str() > OLD_SYNC);
    assert!(
        chrono::DateTime::parse_from_rfc3339(&value).is_ok(),
        "{value}"
    );
}

#[test]
fn stale_account_identity_requires_label_sync_to_be_reconfigured() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("sync");
    std::fs::create_dir(&folder).unwrap();
    let db = member(&root.path().join("member.db"), &folder);
    assert!(status(&db, "a").unwrap().enabled);

    db.lock()
        .unwrap()
        .writer()
        .execute("UPDATE accounts SET username='changed' WHERE id='a'", [])
        .unwrap();
    let stale = status(&db, "a").unwrap();
    assert!(stale.reconnect_required);
    assert!(!stale.enabled);

    configure(&db, "a", Setting::Disconnect, None).unwrap();
    configure(
        &db,
        "a",
        Setting::Choose,
        Some(folder.to_str().unwrap().into()),
    )
    .unwrap();
    assert!(status(&db, "a").unwrap().enabled);
}

#[test]
fn a_third_device_ignores_the_replaced_operation_without_warning_and_keeps_syncing() {
    let root = tempfile::tempdir().unwrap();
    let clone_root = tempfile::tempdir().unwrap();
    let first = root.path().join("a.db");
    let second = clone_root.path().join("b.db");
    drop(member(&first, root.path()));
    std::fs::copy(&first, &second).unwrap();
    let a = Mutex::new(DbManager::new(&first).unwrap());
    let b = Mutex::new(DbManager::new(&second).unwrap());
    let c = member(&root.path().join("c.db"), root.path());
    configure(
        &b,
        "a",
        Setting::ChangeFolder,
        Some(clone_root.path().to_str().unwrap().into()),
    )
    .unwrap();
    tags(&a, |repo| repo.create("First").unwrap());
    sync(&a);
    assert!(sync(&c));
    tags(&b, |repo| {
        repo.create("Replacement").unwrap();
        repo.create("Later").unwrap();
    });
    sync(&b);
    let original = operations(root.path(), &channel(&a));
    let cloned = operations(clone_root.path(), &channel(&b));
    for name in ["00000001.json", "00000002.json"] {
        std::fs::copy(cloned.join(name), original.join(name)).unwrap();
    }
    tags(&c, |repo| repo.create("Local").unwrap());
    for changed in [true, false] {
        let outcome = run(&c).unwrap().remove(0);
        assert!(!outcome.failed);
        assert_eq!(outcome.rejected, 0);
        assert_eq!(outcome.changed, changed);
        assert_eq!(names(&c), ["First", "Later", "Local"]);
    }
    assert!(operations(root.path(), &channel(&c))
        .join("00000001.json")
        .is_file());
}

#[test]
fn restoring_an_old_database_rekeys_and_publishes_both_generations() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("original.db");
    let backup = root.path().join("backup.db");
    let db = member(&path, root.path());
    tags(&db, |repo| repo.create("Base").unwrap());
    sync(&db);
    let original = channel(&db);
    drop(db);
    std::fs::copy(&path, &backup).unwrap();
    let db = Mutex::new(DbManager::new(&path).unwrap());
    tags(&db, |repo| repo.create("Before restore").unwrap());
    sync(&db);
    drop(db);
    std::fs::copy(&backup, &path).unwrap();
    let restored = Mutex::new(DbManager::new(&path).unwrap());
    tags(&restored, |repo| repo.create("After restore").unwrap());
    assert!(sync(&restored));
    assert_ne!(channel(&restored).device, original.device);
    let peer = member(&root.path().join("peer.db"), root.path());
    assert!(sync(&peer));
    assert_eq!(names(&peer), ["After restore", "Base", "Before restore"]);
    assert_eq!(names(&restored), names(&peer));
}

#[test]
fn idle_exchange_marks_last_sync_time_without_changing_data() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("test.db");
    let db = member(&path, root.path());
    tags(&db, |repo| repo.create("Local").unwrap());
    sync(&db);
    set_last_sync_at(&db, OLD_SYNC);

    let outcome = run(&db).unwrap().remove(0);
    assert!(!outcome.failed, "{:?}", outcome.reason);
    assert!(!outcome.changed);
    assert_eq!(outcome.rejected, 0);
    assert_last_sync_advanced(&db);
}

#[test]
fn status_exposes_the_saved_folder_path_while_configured_and_paused() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("Shared Sync");
    std::fs::create_dir(&folder).unwrap();
    let db = member(&root.path().join("member.db"), &folder);
    let configured = status(&db, "a").unwrap();
    assert_eq!(configured.sync_folder_name.as_deref(), Some("Shared Sync"));
    assert_eq!(
        configured.sync_folder_path.as_deref(),
        Some(folder.to_str().unwrap())
    );
    configure(&db, "a", Setting::Pause, None).unwrap();
    let paused = status(&db, "a").unwrap();
    assert!(!paused.enabled);
    assert_eq!(paused.sync_folder_name.as_deref(), Some("Shared Sync"));
    assert_eq!(
        paused.sync_folder_path.as_deref(),
        Some(folder.to_str().unwrap())
    );
    configure(&db, "a", Setting::Disconnect, None).unwrap();
    let disconnected = status(&db, "a").unwrap();
    assert!(disconnected.sync_folder_name.is_none());
    assert!(disconnected.sync_folder_path.is_none());
}

#[test]
fn status_warns_when_the_folder_has_history_from_another_group() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("shared");
    std::fs::create_dir(&folder).unwrap();
    let first = member_with_username(&root.path().join("first.db"), &folder, "fixture");
    tags(&first, |repo| repo.create("Comic").unwrap());
    sync(&first);
    assert!(!status(&first, "a").unwrap().other_group_history_only);

    let second = member_with_username(&root.path().join("second.db"), &folder, "Fixture");
    assert_ne!(channel(&first).group, channel(&second).group);
    assert!(status(&second, "a").unwrap().other_group_history_only);
    configure(&second, "a", Setting::Pause, None).unwrap();
    assert!(!status(&second, "a").unwrap().other_group_history_only);
    configure(
        &second,
        "a",
        Setting::Resume {
            reviewed: vec![],
            selected: vec![],
        },
        None,
    )
    .unwrap();
    assert!(status(&second, "a").unwrap().other_group_history_only);

    tags(&second, |repo| repo.create("Archive").unwrap());
    sync(&second);
    assert!(status(&second, "a").unwrap().other_group_history_only);
    let foreign = operations(&folder, &channel(&first));
    for entry in std::fs::read_dir(&foreign).unwrap() {
        std::fs::remove_file(entry.unwrap().path()).unwrap();
    }
    assert!(!status(&second, "a").unwrap().other_group_history_only);
}

#[test]
fn status_reports_last_sync_time_and_pending_outbox_count() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("sync");
    std::fs::create_dir(&folder).unwrap();
    let db = member(&root.path().join("member.db"), &folder);
    let before = status(&db, "a").unwrap();
    assert!(before.last_sync_at.is_none());
    assert_eq!(before.outbox_count, 0);

    tags(&db, |repo| repo.create("Local").unwrap());
    let pending = status(&db, "a").unwrap();
    assert!(pending.last_sync_at.is_none());
    assert_eq!(pending.outbox_count, 1);

    sync(&db);
    let after = status(&db, "a").unwrap();
    assert!(after.last_sync_at.is_some());
    assert_eq!(after.outbox_count, 0);

    let next_folder = root.path().join("next-sync");
    std::fs::create_dir(&next_folder).unwrap();
    configure(
        &db,
        "a",
        Setting::ChangeFolder,
        Some(next_folder.to_str().unwrap().into()),
    )
    .unwrap();
    let changed = status(&db, "a").unwrap();
    assert!(changed.last_sync_at.is_none());
}

#[test]
fn a_corrupt_remote_clock_does_not_disable_local_edits_even_when_paused() {
    let root = tempfile::tempdir().unwrap();
    let a = member(&root.path().join("a.db"), root.path());
    let b = member(&root.path().join("b.db"), root.path());
    tags(&a, |repo| repo.create("Remote").unwrap());
    sync(&a);
    let path = operations(root.path(), &channel(&a)).join("00000001.json");
    let mut op: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    op["clock"] = (i64::MAX - 1).into();
    std::fs::write(path, serde_json::to_vec(&op).unwrap()).unwrap();
    let outcome = run(&b).unwrap().remove(0);
    assert!(!outcome.failed);
    assert_eq!(outcome.rejected, 1);
    assert!(names(&b).is_empty());
    let tag = tags(&b, |repo| repo.create("Local").unwrap());
    configure(&b, "a", Setting::Pause, None).unwrap();
    tags(&b, |repo| {
        repo.rename(&tag.id, "Private").unwrap();
        repo.delete(&tag.id).unwrap();
    });
    assert!(names(&b).is_empty());
}

#[test]
fn a_missing_source_can_be_replaced_without_discarding_the_deletion_history() {
    let root = tempfile::tempdir().unwrap();
    let old = root.path().join("original");
    std::fs::create_dir(&old).unwrap();
    let db = member(&root.path().join("test.db"), &old);
    tags(&db, |repo| {
        let tag = repo.create("Removed").unwrap();
        repo.delete(&tag.id).unwrap();
    });
    sync(&db);
    let group = channel(&db).group;
    let history = scan(&old, &group).unwrap().received;
    std::fs::rename(old, root.path().join("moved")).unwrap();
    let new = tempfile::tempdir().unwrap();
    configure(
        &db,
        "a",
        Setting::ChangeFolder,
        Some(new.path().to_str().unwrap().into()),
    )
    .unwrap();
    sync(&db);
    let restored = scan(new.path(), &group).unwrap().received;
    assert_eq!(restored.len(), 2);
    assert!(history.iter().all(|op| restored.contains(op)));
}

#[test]
fn changing_from_an_evicted_folder_preserves_the_source_until_downloaded() {
    let old = tempfile::tempdir().unwrap();
    let new = tempfile::tempdir().unwrap();
    let db = member(&old.path().join("test.db"), old.path());
    tags(&db, |repo| {
        let tag = repo.create("Removed").unwrap();
        repo.delete(&tag.id).unwrap();
    });
    sync(&db);
    let ch = channel(&db);
    let previous = scan(old.path(), &ch.group).unwrap().received;
    let dir = operations(old.path(), &ch);
    std::fs::rename(dir.join("00000002.json"), dir.join(".00000002.json.icloud")).unwrap();
    let destination = new.path().to_str().unwrap();
    assert!(matches!(
        configure(&db, "a", Setting::ChangeFolder, Some(destination.into())),
        Err(AppError::UserVisibleWithKind {
            kind: AppErrorKind::FeedTagSyncDownloadPending,
            ..
        })
    ));
    assert_eq!(channel(&db), ch);
    std::fs::rename(dir.join(".00000002.json.icloud"), dir.join("00000002.json")).unwrap();
    configure(&db, "a", Setting::ChangeFolder, Some(destination.into())).unwrap();
    sync(&db);
    let restored = scan(new.path(), &ch.group).unwrap().received;
    assert_eq!(restored.len(), previous.len());
    assert!(previous.iter().all(|op| restored.contains(op)));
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

#[test]
fn an_unreadable_shared_sequence_requires_repair_or_an_explicit_pause() {
    let old = tempfile::tempdir().unwrap();
    let new = tempfile::tempdir().unwrap();
    let a = member(&old.path().join("a.db"), old.path());
    let b = member(&old.path().join("b.db"), old.path());
    tags(&a, |repo| {
        let tag = repo.create("Known").unwrap();
        repo.delete(&tag.id).unwrap();
    });
    sync(&a);
    let unseen = tags(&b, |repo| repo.create("Unseen").unwrap());
    sync(&b);
    sync(&a);
    tags(&b, |repo| repo.delete(&unseen.id).unwrap());
    sync(&b);
    assert_eq!(names(&a), ["Unseen"]);

    let ch = channel(&a);
    let history = scan(old.path(), &ch.group).unwrap().received;
    let damaged = operations(old.path(), &ch).join("00000002.json");
    std::fs::write(&damaged, "[").unwrap();
    let destination = new.path().to_str().unwrap();
    assert!(matches!(
        configure(&a, "a", Setting::ChangeFolder, Some(destination.into())),
        Err(AppError::UserVisibleWithKind {
            kind: AppErrorKind::FeedTagSyncIncompleteHistory,
            ..
        })
    ));
    assert_eq!(channel(&a), ch);
    assert!(std::fs::read_dir(new.path()).unwrap().next().is_none());

    let outcome = run(&a).unwrap().remove(0);
    assert!(!outcome.failed);
    assert_eq!(outcome.rejected, 1);
    assert!(outcome.changed);
    configure(&a, "a", Setting::Pause, None).unwrap();
    configure(&a, "a", Setting::ChangeFolder, Some(destination.into())).unwrap();
    assert!(!status(&a, "a").unwrap().enabled);
    configure(
        &a,
        "a",
        Setting::Resume {
            reviewed: vec![],
            selected: vec![],
        },
        None,
    )
    .unwrap();
    sync(&a);
    let copied = scan(new.path(), &ch.group).unwrap();
    assert_eq!(copied.rejected, 0);
    assert_eq!(copied.received.len(), history.len());
    assert!(history.iter().all(|op| copied.received.contains(op)));
    assert_eq!(std::fs::read(&damaged).unwrap(), b"[");
    assert!(names(&a).is_empty());
}

#[test]
fn a_folder_change_waits_for_an_unseen_deletion_to_be_readable() {
    let old = tempfile::tempdir().unwrap();
    let new = tempfile::tempdir().unwrap();
    let a = member(&old.path().join("a.db"), old.path());
    let b = member(&old.path().join("b.db"), old.path());
    let tag = tags(&b, |repo| repo.create("Shared").unwrap());
    sync(&b);
    sync(&a);
    tags(&b, |repo| repo.delete(&tag.id).unwrap());
    sync(&b);
    let ch = channel(&a);
    let dir = operations(old.path(), &channel(&b));
    let file = dir.join("00000002.json");
    let deletion = std::fs::read(&file).unwrap();
    let change = || {
        configure(
            &a,
            "a",
            Setting::ChangeFolder,
            Some(new.path().to_str().unwrap().into()),
        )
    };
    let check_blocked = || {
        assert!(matches!(
            change(),
            Err(AppError::UserVisibleWithKind {
                kind: AppErrorKind::FeedTagSyncIncompleteHistory,
                ..
            })
        ));
        assert_eq!(channel(&a), ch);
        assert_eq!(names(&a), ["Shared"]);
        assert!(std::fs::read_dir(new.path()).unwrap().next().is_none());
    };

    std::fs::write(&file, "[").unwrap();
    check_blocked();
    std::fs::write(&file, deletion).unwrap();
    let backup = old.path().join("backup");
    std::fs::rename(&dir, &backup).unwrap();
    std::fs::write(&dir, "not a directory").unwrap();
    check_blocked();
    std::fs::remove_file(&dir).unwrap();
    std::fs::rename(&backup, &dir).unwrap();
    change().unwrap();
    assert!(sync(&a));
    assert!(names(&a).is_empty());
}

#[test]
fn choosing_an_unusable_folder_does_not_store_settings() {
    let root = tempfile::tempdir().unwrap();
    let db = Mutex::new(DbManager::new(&root.path().join("test.db")).unwrap());
    let account = AccountFixture::local("a");
    let missing = root.path().join("missing");
    {
        let guard = db.lock().unwrap();
        account.insert(guard.writer());
        guard
            .writer()
            .execute(
                "UPDATE accounts SET kind='FreshRss',server_url='https://example.test',username='fixture'",
                [],
            )
            .unwrap();
    }
    let error = configure(
        &db,
        "a",
        Setting::Choose,
        Some(missing.to_str().unwrap().into()),
    )
    .unwrap_err();
    assert!(matches!(
        error,
        AppError::UserVisibleWithKind {
            kind: AppErrorKind::FeedTagSyncFolderUnavailable,
            ..
        }
    ));
    assert!(daily::channel(db.lock().unwrap().reader(), "a")
        .unwrap()
        .is_none());
}

#[test]
fn choosing_a_writable_folder_leaves_no_probe_files() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("folder");
    std::fs::create_dir(&folder).unwrap();
    let db = Mutex::new(DbManager::new(&root.path().join("test.db")).unwrap());
    let account = AccountFixture::local("a");
    {
        let guard = db.lock().unwrap();
        account.insert(guard.writer());
        guard
            .writer()
            .execute(
                "UPDATE accounts SET kind='FreshRss',server_url='https://example.test',username='fixture'",
                [],
            )
            .unwrap();
    }
    configure(
        &db,
        "a",
        Setting::Choose,
        Some(folder.to_str().unwrap().into()),
    )
    .unwrap();
    assert!(std::fs::read_dir(&folder).unwrap().next().is_none());
}

#[test]
fn changing_to_an_unusable_folder_keeps_the_existing_folder() {
    let root = tempfile::tempdir().unwrap();
    let old = root.path().join("old");
    let new = root.path().join("new");
    std::fs::create_dir(&old).unwrap();
    let db = member(&root.path().join("test.db"), &old);
    let ch = channel(&db);
    let error = configure(
        &db,
        "a",
        Setting::ChangeFolder,
        Some(new.to_str().unwrap().into()),
    )
    .unwrap_err();
    assert!(matches!(
        error,
        AppError::UserVisibleWithKind {
            kind: AppErrorKind::FeedTagSyncFolderUnavailable,
            ..
        }
    ));
    assert_eq!(channel(&db), ch);
    assert!(!new.exists());
}

#[test]
fn a_restore_only_failure_reports_a_folder_issue_without_queued_operations() {
    let root = tempfile::tempdir().unwrap();
    let db = member(&root.path().join("test.db"), root.path());
    tags(&db, |repo| repo.create("Shared").unwrap());
    sync(&db);
    let ch = channel(&db);
    let op = operations(root.path(), &ch).join("00000001.json");
    std::fs::remove_file(&op).unwrap();
    let guard = db.lock().unwrap();
    guard
        .writer()
        .execute(
            "UPDATE feed_tag_sync_events SET payload=json_set(payload,'$.group',?1)
             WHERE account_id=?2 AND state='shared'",
            rusqlite::params!["0".repeat(64), ch.account],
        )
        .unwrap();
    assert!(daily::outbox(guard.reader(), &ch).unwrap().is_empty());
    drop(guard);

    let outcome = run(&db).unwrap().remove(0);
    assert!(outcome.failed);
    assert!(matches!(outcome.reason, Some(FolderIssue::Unavailable)));
    assert_eq!(outcome.rejected, 0);
    assert!(!op.exists());
    assert_eq!(names(&db), ["Shared"]);
}

#[test]
fn successful_exchange_with_changes_advances_last_sync_time() {
    let root = tempfile::tempdir().unwrap();
    let a = member(&root.path().join("a.db"), root.path());
    let b = member(&root.path().join("b.db"), root.path());
    tags(&a, |repo| repo.create("Remote").unwrap());
    sync(&a);
    set_last_sync_at(&b, OLD_SYNC);

    let outcome = run(&b).unwrap().remove(0);
    assert!(!outcome.failed, "{:?}", outcome.reason);
    assert!(outcome.changed);
    assert_last_sync_advanced(&b);
}

#[test]
fn outbox_failure_after_receiving_incoming_does_not_advance_last_sync_time() {
    let root = tempfile::tempdir().unwrap();
    let a = member(&root.path().join("a.db"), root.path());
    let b = member(&root.path().join("b.db"), root.path());
    tags(&a, |repo| repo.create("Remote").unwrap());
    sync(&a);
    tags(&b, |repo| repo.create("Local").unwrap());
    let blocked = operations(root.path(), &channel(&b)).join("00000001.json");
    std::fs::create_dir_all(&blocked).unwrap();
    set_last_sync_at(&b, OLD_SYNC);

    let outcome = run(&b).unwrap().remove(0);
    assert!(outcome.changed);
    assert!(outcome.failed);
    assert!(matches!(outcome.reason, Some(FolderIssue::Unavailable)));
    assert_eq!(names(&b), ["Local", "Remote"]);
    assert_last_sync_unchanged(&b);
}

#[test]
fn rejected_scan_entries_do_not_advance_last_sync_time() {
    let root = tempfile::tempdir().unwrap();
    let db = member(&root.path().join("test.db"), root.path());
    tags(&db, |repo| repo.create("Shared").unwrap());
    sync(&db);
    let damaged = operations(root.path(), &channel(&db)).join("00000001.json");
    std::fs::write(&damaged, "[").unwrap();
    set_last_sync_at(&db, OLD_SYNC);

    let outcome = run(&db).unwrap().remove(0);
    assert!(!outcome.failed);
    assert_eq!(outcome.rejected, 1);
    assert_eq!(std::fs::read(&damaged).unwrap(), b"[");
    assert_last_sync_unchanged(&db);
}

#[test]
fn scan_error_does_not_advance_last_sync_time() {
    let root = tempfile::tempdir().unwrap();
    let db = member(&root.path().join("test.db"), root.path());
    tags(&db, |repo| repo.create("Shared").unwrap());
    sync(&db);
    let op = operations(root.path(), &channel(&db)).join("00000001.json");
    std::fs::rename(&op, op.with_file_name(".00000001.json.icloud")).unwrap();
    set_last_sync_at(&db, OLD_SYNC);

    let outcome = run(&db).unwrap().remove(0);
    assert!(outcome.failed);
    assert!(matches!(outcome.reason, Some(FolderIssue::DownloadPending)));
    assert_eq!(outcome.rejected, 0);
    assert_last_sync_unchanged(&db);
}

#[test]
fn restore_failure_after_outbox_acknowledge_does_not_advance_last_sync_time() {
    let root = tempfile::tempdir().unwrap();
    let db = member(&root.path().join("test.db"), root.path());
    tags(&db, |repo| repo.create("Shared").unwrap());
    sync(&db);
    let ch = channel(&db);
    let op = operations(root.path(), &ch).join("00000001.json");
    std::fs::remove_file(&op).unwrap();
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "UPDATE feed_tag_sync_events SET payload=json_set(payload,'$.group',?1)
             WHERE account_id=?2 AND state='shared'",
            rusqlite::params!["0".repeat(64), ch.account],
        )
        .unwrap();
    tags(&db, |repo| repo.create("Local").unwrap());
    set_last_sync_at(&db, OLD_SYNC);

    let outcome = run(&db).unwrap().remove(0);
    assert!(outcome.failed);
    assert!(matches!(outcome.reason, Some(FolderIssue::Unavailable)));
    assert!(daily::outbox(db.lock().unwrap().reader(), &ch)
        .unwrap()
        .is_empty());
    assert!(operations(root.path(), &ch).join("00000002.json").is_file());
    assert_last_sync_unchanged(&db);
}

#[test]
fn legacy_inbox_files_and_requests_are_left_untouched_and_not_consumed() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("sync");
    std::fs::create_dir(&folder).unwrap();
    let db = member(&root.path().join("member.db"), &folder);
    let receiver = uuid::Uuid::new_v4().to_string();
    db.lock()
        .unwrap()
        .writer()
        .execute(
            "INSERT INTO feed_tag_inbox(account_id,receiver_id) VALUES('a',?1)",
            [&receiver],
        )
        .unwrap();
    let ch = channel(&db);
    let group_dir = folder
        .join("urr-feed-tags-v1")
        .join(&ch.group)
        .join("agents")
        .join(&receiver);
    let inbox = group_dir.join("inbox");
    let results = group_dir.join("results");
    std::fs::create_dir_all(&inbox).unwrap();
    std::fs::create_dir_all(&results).unwrap();
    let request_id = uuid::Uuid::new_v4().to_string();
    let payload = serde_json::json!({
        "version": 1,
        "receiver_id": receiver,
        "request_id": request_id,
        "mode": "apply",
        "tags": [{"id": uuid::Uuid::new_v4().to_string(), "name": "Legacy"}],
        "assignments": [],
    })
    .to_string();
    let request_path = inbox.join(format!("{request_id}.json"));
    std::fs::write(&request_path, &payload).unwrap();
    let existing_result = results.join("existing.json");
    std::fs::write(&existing_result, b"{}").unwrap();

    let outcome = run(&db).unwrap().remove(0);
    assert!(!outcome.failed);
    assert!(!outcome.changed);
    assert_eq!(outcome.rejected, 0);
    assert!(names(&db).is_empty());
    assert_eq!(std::fs::read(&request_path).unwrap(), payload.as_bytes());
    assert!(!results.join(format!("{request_id}.json")).exists());
    assert_eq!(std::fs::read(&existing_result).unwrap(), b"{}");
    assert!(!group_dir.join("catalog.json").exists());
    let stored: i64 = db
        .lock()
        .unwrap()
        .reader()
        .query_row("SELECT COUNT(*) FROM feed_tag_inbox_requests", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(stored, 0);
}

#[test]
fn outcome_and_errors_do_not_expose_the_saved_folder_path() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("private-sync-location");
    std::fs::create_dir(&folder).unwrap();
    let db = member(&root.path().join("member.db"), &folder);
    let outcome = run(&db).unwrap().remove(0);
    let serialized = serde_json::to_string(&outcome).unwrap();
    assert!(!serialized.contains(folder.to_str().unwrap()));
    assert!(!serialized.contains("private-sync-location"));

    let missing = root.path().join("missing-private-location");
    let error = configure(
        &db,
        "a",
        Setting::ChangeFolder,
        Some(missing.to_str().unwrap().into()),
    )
    .unwrap_err();
    let message = format!("{error:?}");
    assert!(!message.contains("missing-private-location"));
}
