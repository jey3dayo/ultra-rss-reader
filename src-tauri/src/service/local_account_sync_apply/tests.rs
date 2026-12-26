use chrono::{DateTime, Utc};
use rusqlite::params;

use super::*;
use crate::domain::local_account_sync::{
    merge_local_account_sync_operations, normalize_feed_url, normalize_mute_keyword,
    normalize_tag_name, LocalSyncAction, LocalSyncArticleKey, LocalSyncDeviceId,
    LocalSyncEntityKey, LocalSyncOperationId,
};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_folder::SqliteFolderRepository;
use crate::repository::folder::FolderRepository;

fn ts(seconds: i64) -> DateTime<Utc> {
    DateTime::from_timestamp(seconds, 0).expect("test timestamp should be valid")
}

fn seed_account(conn: &Connection, account_id: &AccountId) {
    conn.execute(
        "INSERT INTO accounts (id, kind, name) VALUES (?1, 'Local', 'Local')",
        params![account_id.0],
    )
    .unwrap();
}

fn operation(
    id: &str,
    sync_account_id: &LocalSyncAccountId,
    entity_key: LocalSyncEntityKey,
    action: LocalSyncAction,
) -> crate::domain::local_account_sync::LocalAccountSyncOperation {
    crate::domain::local_account_sync::LocalAccountSyncOperation {
        sync_account_id: sync_account_id.clone(),
        device_id: LocalSyncDeviceId("device-a".to_string()),
        operation_id: LocalSyncOperationId(id.to_string()),
        occurred_at: ts(10),
        entity_key,
        action,
    }
}

#[test]
fn applies_feed_folder_tag_mute_keyword_and_article_state_projection() {
    use crate::infra::db::test_fixtures::assert_mute_matches_and_unread_counts;

    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute(
        "INSERT INTO feeds (id, account_id, title, url, site_url, icon_url, reader_mode, web_preview_mode)
         VALUES ('feed-existing', ?1, 'Old Feed', 'https://example.com/feed.xml', '', NULL, 'inherit', 'inherit')",
        params![account_id.0],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO articles (
            id, feed_id, remote_id, title, published_at, fetched_at, is_read, is_starred
         )
         VALUES ('article-existing', 'feed-existing', 'guid-1', 'Article spoiler', ?1, ?1, 0, 0)",
        params![ts(1).to_rfc3339()],
    )
    .unwrap();
    let article_key = crate::domain::local_account_sync::generate_local_sync_article_key(
        &sync_account_id,
        "https://example.com/feed.xml",
        crate::domain::local_account_sync::LocalSyncEntryIdentity {
            guid: Some("guid-1".to_string()),
            url: None,
            title: None,
        },
    )
    .unwrap()
    .key;
    let feed_url = normalize_feed_url("https://example.com/new.xml").unwrap();
    let folder_name = normalize_tag_name(" Tech ").unwrap();
    let tag_name = normalize_tag_name(" Read Later ").unwrap();
    let keyword = normalize_mute_keyword(" Spoiler ").unwrap();
    let projection = merge_local_account_sync_operations([
        operation(
            "folder",
            &sync_account_id,
            LocalSyncEntityKey::Folder {
                normalized_name: folder_name.clone(),
            },
            LocalSyncAction::UpsertFolder {
                display_name: "Tech".to_string(),
                sort_order: 1,
            },
        ),
        operation(
            "feed",
            &sync_account_id,
            LocalSyncEntityKey::Feed {
                normalized_feed_url: feed_url.clone(),
            },
            LocalSyncAction::UpsertFeed {
                title: "New Feed".to_string(),
                site_url: "https://example.com".to_string(),
                icon_url: Some("https://example.com/icon.png".to_string()),
                folder_name: Some("Tech".to_string()),
            },
        ),
        operation(
            "read",
            &sync_account_id,
            LocalSyncEntityKey::Article {
                article_key: article_key.clone(),
            },
            LocalSyncAction::SetRead { is_read: true },
        ),
        operation(
            "star",
            &sync_account_id,
            LocalSyncEntityKey::Article {
                article_key: article_key.clone(),
            },
            LocalSyncAction::SetStarred { is_starred: true },
        ),
        operation(
            "tag",
            &sync_account_id,
            LocalSyncEntityKey::Tag {
                normalized_name: tag_name.clone(),
            },
            LocalSyncAction::AddTag {
                display_name: "Read Later".to_string(),
            },
        ),
        operation(
            "article-tag",
            &sync_account_id,
            LocalSyncEntityKey::ArticleTag {
                article_key: article_key.clone(),
                normalized_tag_name: tag_name.clone(),
            },
            LocalSyncAction::AddArticleTag,
        ),
        operation(
            "mute",
            &sync_account_id,
            LocalSyncEntityKey::MuteKeyword {
                normalized_keyword: keyword.clone(),
                scope: "title".to_string(),
            },
            LocalSyncAction::UpsertMuteKeyword,
        ),
    ])
    .projection;

    let report =
        apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection)
            .unwrap();

    assert_eq!(report.folders_upserted, 1);
    assert_eq!(report.feeds_upserted, 1);
    assert_eq!(report.article_states_applied, 2);
    assert_eq!(report.tags_upserted, 1);
    assert_eq!(report.article_tags_added, 1);
    assert_eq!(report.mute_keywords_upserted, 1);
    let article_state: (i64, i64) = conn
        .query_row(
            "SELECT is_read, is_starred FROM articles WHERE id = 'article-existing'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(article_state, (1, 1));
    let feed_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM feeds WHERE account_id = ?1 AND url = ?2",
            params![account_id.0, feed_url],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(feed_count, 1);
    let icon_url: Option<String> = conn
        .query_row(
            "SELECT icon_url FROM feeds WHERE account_id = ?1 AND url = ?2",
            params![account_id.0, feed_url],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(icon_url.as_deref(), Some("https://example.com/icon.png"));
    let article_tag_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM article_tags", [], |row| row.get(0))
        .unwrap();
    assert_eq!(article_tag_count, 1);
    let mute_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM mute_keywords", [], |row| row.get(0))
        .unwrap();
    assert_eq!(mute_count, 1);
    assert_mute_matches_and_unread_counts(conn);
}

#[test]
fn apply_preserves_existing_feed_icon_when_legacy_operation_omits_icon_url() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute(
        "INSERT INTO feeds (id, account_id, title, url, site_url, icon_url, reader_mode, web_preview_mode)
         VALUES ('feed-existing', ?1, 'Old Feed', ?2, '', ?3, 'inherit', 'inherit')",
        params![
            account_id.0,
            "https://example.com/existing.xml",
            "https://example.com/old-icon.png"
        ],
    )
    .unwrap();

    let legacy_operation: crate::domain::local_account_sync::LocalAccountSyncOperation =
        serde_json::from_str(
            r#"
            {
              "sync_account_id": "sync-account",
              "device_id": "device-a",
              "operation_id": "legacy-feed",
              "occurred_at": "1970-01-01T00:00:10Z",
              "entity_key": {
                "kind": "feed",
                "normalized_feed_url": "https://example.com/existing.xml"
              },
              "action": {
                "type": "upsert_feed",
                "title": "Updated Feed",
                "site_url": "https://example.com",
                "folder_name": null
              }
            }
            "#,
        )
        .unwrap();
    let projection = merge_local_account_sync_operations([legacy_operation]).projection;

    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection).unwrap();

    let icon_url: Option<String> = conn
        .query_row(
            "SELECT icon_url FROM feeds WHERE account_id = ?1 AND url = ?2",
            params![account_id.0, "https://example.com/existing.xml"],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(
        icon_url.as_deref(),
        Some("https://example.com/old-icon.png")
    );
}

#[test]
fn apply_reports_unmatched_article_key_and_does_not_delete_removed_tags() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute(
        "INSERT INTO tags (id, name) VALUES ('tag-existing', 'Keep Me')",
        [],
    )
    .unwrap();
    let normalized_name = normalize_tag_name("Keep Me").unwrap();
    let projection = merge_local_account_sync_operations([
        operation(
            "remove-tag",
            &sync_account_id,
            LocalSyncEntityKey::Tag {
                normalized_name: normalized_name.clone(),
            },
            LocalSyncAction::RemoveTag,
        ),
        operation(
            "read-missing",
            &sync_account_id,
            LocalSyncEntityKey::Article {
                article_key: LocalSyncArticleKey("missing".to_string()),
            },
            LocalSyncAction::SetRead { is_read: true },
        ),
    ])
    .projection;

    let report =
        apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection)
            .unwrap();

    assert_eq!(report.skipped_removed_tags, 1);
    assert_eq!(report.unmatched_article_keys, 1);
    let tag_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM tags WHERE id = 'tag-existing'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(tag_count, 1);
}

#[test]
fn apply_recalculates_unread_count_after_read_state_changes() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute(
        "INSERT INTO feeds (id, account_id, title, url, site_url, unread_count, reader_mode, web_preview_mode)
         VALUES ('feed-existing', ?1, 'Feed', 'https://example.com/feed.xml', '', 1, 'inherit', 'inherit')",
        params![account_id.0],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO articles (
            id, feed_id, remote_id, title, published_at, fetched_at, is_read, is_starred
         )
         VALUES ('article-existing', 'feed-existing', 'guid-1', 'Article', ?1, ?1, 0, 0)",
        params![ts(1).to_rfc3339()],
    )
    .unwrap();
    let article_key = crate::domain::local_account_sync::generate_local_sync_article_key(
        &sync_account_id,
        "https://example.com/feed.xml",
        crate::domain::local_account_sync::LocalSyncEntryIdentity {
            guid: Some("guid-1".to_string()),
            url: None,
            title: None,
        },
    )
    .unwrap()
    .key;

    apply_read_at(
        &db,
        &account_id,
        &sync_account_id,
        &article_key,
        true,
        ts(10),
    );
    let unread_count_after_read: i64 = conn
        .query_row(
            "SELECT unread_count FROM feeds WHERE id = 'feed-existing'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(unread_count_after_read, 0);

    apply_read_at(
        &db,
        &account_id,
        &sync_account_id,
        &article_key,
        false,
        ts(20),
    );
    let unread_count_after_unread: i64 = conn
        .query_row(
            "SELECT unread_count FROM feeds WHERE id = 'feed-existing'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(unread_count_after_unread, 1);
}

#[test]
fn apply_rolls_back_when_later_mute_keyword_upsert_violates_constraints() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute_batch(
        "CREATE TRIGGER fail_invalid_mute_keyword
         BEFORE INSERT ON mute_keywords
         WHEN NEW.scope = 'invalid'
         BEGIN
           SELECT RAISE(ABORT, 'invalid mute keyword scope');
         END;",
    )
    .unwrap();
    let alpha_name = normalize_tag_name("Alpha").unwrap();
    let keyword = normalize_mute_keyword("Boom").unwrap();
    let projection = merge_local_account_sync_operations([
        operation(
            "folder-alpha",
            &sync_account_id,
            LocalSyncEntityKey::Folder {
                normalized_name: alpha_name.clone(),
            },
            LocalSyncAction::UpsertFolder {
                display_name: "Alpha".to_string(),
                sort_order: 1,
            },
        ),
        operation(
            "mute-invalid",
            &sync_account_id,
            LocalSyncEntityKey::MuteKeyword {
                normalized_keyword: keyword,
                scope: "invalid".to_string(),
            },
            LocalSyncAction::UpsertMuteKeyword,
        ),
    ])
    .projection;

    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection)
        .expect_err("later apply failure should abort the transaction");

    let alpha_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM folders WHERE account_id = ?1 AND lower(trim(name)) = ?2",
            params![account_id.0, alpha_name],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(alpha_count, 0);
}

fn folder_upsert(
    id: &str,
    sync_account_id: &LocalSyncAccountId,
    name: &str,
    sort_order: i32,
) -> crate::domain::local_account_sync::LocalAccountSyncOperation {
    operation(
        id,
        sync_account_id,
        LocalSyncEntityKey::Folder {
            normalized_name: normalize_tag_name(name).unwrap(),
        },
        LocalSyncAction::UpsertFolder {
            display_name: name.to_string(),
            sort_order,
        },
    )
}

fn enforce_folder_order_contract(conn: &Connection, account_id: &AccountId) {
    SqliteFolderRepository::new(conn)
        .find_by_account(account_id)
        .unwrap();
}

fn folder_names_in_order(conn: &Connection, account_id: &AccountId) -> Vec<String> {
    let mut stmt = conn
        .prepare("SELECT name FROM folders WHERE account_id = ?1 ORDER BY sort_order")
        .unwrap();
    let rows = stmt
        .query_map(params![account_id.0], |row| row.get::<_, String>(0))
        .unwrap();
    rows.collect::<Result<Vec<_>, _>>().unwrap()
}

#[test]
fn apply_reorders_existing_folders_despite_the_unique_sort_order_index() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute(
        "INSERT INTO folders (id, account_id, name, sort_order, changed_at)
         VALUES ('folder-a', ?1, 'A', 0, '1970-01-01T00:00:00.000Z'),
                ('folder-b', ?1, 'B', 1, '1970-01-01T00:00:00.000Z')",
        params![account_id.0],
    )
    .unwrap();
    enforce_folder_order_contract(conn, &account_id);
    let projection = merge_local_account_sync_operations([
        folder_upsert("a", &sync_account_id, "A", 1),
        folder_upsert("b", &sync_account_id, "B", 0),
    ])
    .projection;

    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection).unwrap();

    assert_eq!(folder_names_in_order(conn, &account_id), ["B", "A"]);
}

#[test]
fn apply_inserts_a_folder_whose_sort_order_is_already_taken_locally() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute(
        "INSERT INTO folders (id, account_id, name, sort_order)
         VALUES ('folder-a', ?1, 'A', 0), ('folder-c', ?1, 'C', 1)",
        params![account_id.0],
    )
    .unwrap();
    enforce_folder_order_contract(conn, &account_id);
    let projection =
        merge_local_account_sync_operations([folder_upsert("b", &sync_account_id, "B", 1)])
            .projection;

    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection).unwrap();

    assert_eq!(folder_names_in_order(conn, &account_id), ["A", "B", "C"]);
}

fn seed_unread_article_with_key(
    conn: &Connection,
    account_id: &AccountId,
    sync_account_id: &LocalSyncAccountId,
) -> LocalSyncArticleKey {
    seed_account(conn, account_id);
    conn.execute(
        "INSERT INTO feeds (id, account_id, title, url, site_url, unread_count, reader_mode, web_preview_mode)
         VALUES ('feed-existing', ?1, 'Feed', 'https://example.com/feed.xml', '', 1, 'inherit', 'inherit')",
        params![account_id.0],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO articles (
            id, feed_id, remote_id, title, published_at, fetched_at, is_read, is_starred
         )
         VALUES ('article-existing', 'feed-existing', 'guid-1', 'Article', ?1, ?1, 0, 0)",
        params![ts(1).to_rfc3339()],
    )
    .unwrap();
    crate::domain::local_account_sync::generate_local_sync_article_key(
        sync_account_id,
        "https://example.com/feed.xml",
        crate::domain::local_account_sync::LocalSyncEntryIdentity {
            guid: Some("guid-1".to_string()),
            url: None,
            title: None,
        },
    )
    .unwrap()
    .key
}

fn apply_read_at(
    db: &DbManager,
    account_id: &AccountId,
    sync_account_id: &LocalSyncAccountId,
    article_key: &LocalSyncArticleKey,
    is_read: bool,
    occurred_at: DateTime<Utc>,
) {
    let mut read_operation = operation(
        "read",
        sync_account_id,
        LocalSyncEntityKey::Article {
            article_key: article_key.clone(),
        },
        LocalSyncAction::SetRead { is_read },
    );
    read_operation.occurred_at = occurred_at;
    let projection = merge_local_account_sync_operations([read_operation]).projection;
    apply_local_account_sync_projection(db, account_id, sync_account_id, &projection).unwrap();
}

fn article_is_read(db: &DbManager) -> bool {
    db.writer()
        .query_row(
            "SELECT is_read FROM articles WHERE id = 'article-existing'",
            [],
            |row| row.get(0),
        )
        .unwrap()
}

fn set_local_read_change(db: &DbManager, changed_at: DateTime<Utc>) {
    db.writer()
        .execute(
            "UPDATE articles SET is_read = 1, read_changed_at = ?1 WHERE id = 'article-existing'",
            params![format_change_time(changed_at)],
        )
        .unwrap();
}

#[test]
fn apply_keeps_a_local_read_state_changed_after_the_file_change() {
    let db = DbManager::new_in_memory().unwrap();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    let article_key = seed_unread_article_with_key(db.writer(), &account_id, &sync_account_id);
    set_local_read_change(&db, ts(20));

    apply_read_at(
        &db,
        &account_id,
        &sync_account_id,
        &article_key,
        false,
        ts(10),
    );

    assert!(
        article_is_read(&db),
        "a file change older than the local change must not overwrite it"
    );
}

#[test]
fn apply_overwrites_a_local_read_state_changed_before_the_file_change() {
    let db = DbManager::new_in_memory().unwrap();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    let article_key = seed_unread_article_with_key(db.writer(), &account_id, &sync_account_id);
    set_local_read_change(&db, ts(10));

    apply_read_at(
        &db,
        &account_id,
        &sync_account_id,
        &article_key,
        false,
        ts(20),
    );

    assert!(
        !article_is_read(&db),
        "a file change newer than the local change must be applied"
    );
}

#[test]
fn apply_keeps_local_read_true_when_both_changes_share_a_time() {
    for local_time in [None, Some(ts(10))] {
        let db = DbManager::new_in_memory().unwrap();
        let account_id = AccountId("local-account".to_string());
        let sync_account_id = LocalSyncAccountId("sync-account".to_string());
        let article_key = seed_unread_article_with_key(db.writer(), &account_id, &sync_account_id);
        let file_time = local_time.unwrap_or(DateTime::UNIX_EPOCH);
        set_local_read_change(&db, file_time);
        db.writer()
            .execute(
                "UPDATE articles SET read_changed_at = ?1 WHERE id = 'article-existing'",
                [local_time.map(format_change_time)],
            )
            .unwrap();

        apply_read_at(
            &db,
            &account_id,
            &sync_account_id,
            &article_key,
            false,
            file_time,
        );

        assert!(
            article_is_read(&db),
            "local true must win with {local_time:?}"
        );
    }
}

#[test]
fn apply_records_the_file_change_time_and_no_local_tombstone() {
    use crate::infra::db::test_fixtures::{
        assert_mute_matches_and_unread_counts, ArticleFixture, FeedFixture,
    };

    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    let feed = FeedFixture::new(&account_id, "mute-feed");
    feed.insert(conn);
    let mut article = ArticleFixture::new(&feed.id, "spam-article");
    article.title = "Spam article";
    article.insert(conn);
    conn.execute(
        "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
         VALUES ('mute-1', 'spam', 'title', '1970-01-01T00:00:00Z', '1970-01-01T00:00:00Z')",
        [],
    )
    .unwrap();
    assert_mute_matches_and_unread_counts(conn);
    let projection = merge_local_account_sync_operations([
        folder_upsert("folder", &sync_account_id, "Tech", 0),
        operation(
            "mute",
            &sync_account_id,
            LocalSyncEntityKey::MuteKeyword {
                normalized_keyword: normalize_mute_keyword("spam").unwrap(),
                scope: "title".to_string(),
            },
            LocalSyncAction::RemoveMuteKeyword,
        ),
    ])
    .projection;

    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection).unwrap();

    let changed_at: String = conn
        .query_row(
            "SELECT changed_at FROM folders WHERE name = 'Tech'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(changed_at, format_change_time(ts(10)));
    let tombstones: i64 = conn
        .query_row("SELECT COUNT(*) FROM local_sync_tombstones", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(tombstones, 0, "an import deletion is not a local deletion");
    assert_mute_matches_and_unread_counts(conn);
}

#[test]
fn apply_refreshes_an_existing_article_tag_time_so_a_later_add_beats_an_older_removal() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    let article_key = seed_unread_article_with_key(conn, &account_id, &sync_account_id);
    conn.execute(
        "INSERT INTO tags (id, name) VALUES ('tag-rust', 'rust')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO article_tags (article_id, tag_id, changed_at)
         VALUES ('article-existing', 'tag-rust', ?1)",
        params![format_change_time(ts(5))],
    )
    .unwrap();
    let entity_key = LocalSyncEntityKey::ArticleTag {
        article_key,
        normalized_tag_name: normalize_tag_name("rust").unwrap(),
    };
    let mut removal = operation(
        "remove",
        &sync_account_id,
        entity_key.clone(),
        LocalSyncAction::RemoveArticleTag,
    );
    removal.occurred_at = ts(10);
    let mut addition = operation(
        "add",
        &sync_account_id,
        entity_key,
        LocalSyncAction::AddArticleTag,
    );
    addition.occurred_at = ts(20);
    let projection = merge_local_account_sync_operations([removal, addition]).projection;

    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection).unwrap();

    let changed_at: Option<String> = conn
        .query_row(
            "SELECT changed_at FROM article_tags
             WHERE article_id = 'article-existing' AND tag_id = 'tag-rust'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(
        changed_at,
        Some(format_change_time(ts(20))),
        "the latest add in the projection must win over its older removal"
    );
}

#[test]
fn local_sync_preserves_matching_site_domain_approval_and_revokes_on_candidate_change() {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    let account_id = AccountId("local-account".to_string());
    let sync_account_id = LocalSyncAccountId("sync-account".to_string());
    seed_account(conn, &account_id);
    conn.execute(
        "INSERT INTO feeds (
            id, account_id, title, url, site_url, reader_mode, web_preview_mode,
            source_kind, source_provenance, public_site_domain, changed_at
         )
         VALUES (
            'feed-approved', ?1, 'Approved', 'https://example.com/feed.xml',
            'https://example.com', 'inherit', 'inherit',
            'publisher', 'user_confirmed', 'example.com', '2000-01-01T00:00:00.000Z'
         )",
        params![account_id.0],
    )
    .unwrap();
    let normalized = normalize_feed_url("https://example.com/feed.xml").unwrap();

    let mut same_candidate = operation(
        "same",
        &sync_account_id,
        LocalSyncEntityKey::Feed {
            normalized_feed_url: normalized.clone(),
        },
        LocalSyncAction::UpsertFeed {
            title: "Renamed by sync".to_string(),
            site_url: "https://Example.COM./".to_string(),
            icon_url: None,
            folder_name: None,
        },
    );
    same_candidate.occurred_at = ts(1_700_000_000);
    let projection = merge_local_account_sync_operations([same_candidate]).projection;
    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection).unwrap();

    let approval = |conn: &Connection| -> (String, String, Option<String>) {
        conn.query_row(
            "SELECT source_kind, source_provenance, public_site_domain
             FROM feeds WHERE id = 'feed-approved'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap()
    };
    assert_eq!(
        approval(conn),
        (
            "publisher".to_string(),
            "user_confirmed".to_string(),
            Some("example.com".to_string())
        ),
        "syncing with the same normalized site candidate keeps approval"
    );

    let mut changed_candidate = operation(
        "changed",
        &sync_account_id,
        LocalSyncEntityKey::Feed {
            normalized_feed_url: normalized,
        },
        LocalSyncAction::UpsertFeed {
            title: "Renamed again".to_string(),
            site_url: "https://other.example.org/".to_string(),
            icon_url: None,
            folder_name: None,
        },
    );
    changed_candidate.occurred_at = ts(1_700_000_100);
    let projection = merge_local_account_sync_operations([changed_candidate]).projection;
    apply_local_account_sync_projection(&db, &account_id, &sync_account_id, &projection).unwrap();
    assert_eq!(
        approval(conn),
        ("unknown".to_string(), "unknown".to_string(), None),
        "a changed site candidate revokes approval"
    );
}
