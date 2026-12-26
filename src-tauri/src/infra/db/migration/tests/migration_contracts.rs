use super::super::consts::*;
use super::super::*;
use super::{
    migrate_to_v28, migrate_to_v29, migrate_to_v32, migrate_to_v43, normalize_sql, open_in_memory,
};

#[test]
fn fresh_db_migrates_to_latest() {
    let mut conn = open_in_memory();
    let result = run_migrations(&mut conn).unwrap();
    assert_eq!(result.from_version, 0);
    assert_eq!(result.to_version, LATEST_VERSION);
    assert!(result.migrated());
}

#[test]
fn already_current_is_noop() {
    let mut conn = open_in_memory();
    run_migrations(&mut conn).unwrap();
    let result = run_migrations(&mut conn).unwrap();
    assert_eq!(result.from_version, LATEST_VERSION);
    assert_eq!(result.to_version, LATEST_VERSION);
    assert!(!result.migrated());
}

#[test]
fn v42_keeps_existing_read_grants_and_requires_opt_in_for_organization() {
    let mut conn = open_in_memory();
    migrate_to_v32(&conn);
    for sql in [
        MIGRATION_V33,
        MIGRATION_V34,
        MIGRATION_V35,
        MIGRATION_V36,
        MIGRATION_V37,
        MIGRATION_V38,
        MIGRATION_V39,
        MIGRATION_V41,
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO accounts (id, kind, name) VALUES ('local', 'Local', 'Fixture');
         INSERT INTO local_mcp_read_grants (account_id, grant_id) VALUES ('local', 'existing-read');",
    ).unwrap();
    let result = run_migrations(&mut conn).unwrap();
    assert_eq!(result.from_version, 41);
    let read: String = conn
        .query_row(
            "SELECT grant_id FROM local_mcp_read_grants WHERE account_id='local'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(read, "existing-read");
    let elevated: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM local_mcp_organization_grants)",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert!(!elevated);
}

#[test]
fn v39_preserves_v38_tag_sync_and_does_not_enable_the_inbox() {
    use crate::infra::db::sqlite_feed_tag::{daily, inbox, SqliteFeedTagRepository};

    let mut conn = open_in_memory();
    migrate_to_v32(&conn);
    for sql in [
        MIGRATION_V33,
        MIGRATION_V34,
        MIGRATION_V35,
        MIGRATION_V36,
        MIGRATION_V37,
        MIGRATION_V38,
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO accounts(id, kind, name, server_url, username)
         VALUES ('a', 'FreshRss', 'Test', 'https://example.test', 'fixture');",
    )
    .unwrap();
    let tag = SqliteFeedTagRepository::new(&conn, "a")
        .unwrap()
        .create("Comic")
        .unwrap();
    let tx = conn.transaction().unwrap();
    daily::join(&tx, "a", "/mock").unwrap();
    tx.commit().unwrap();
    let before = daily::channel(&conn, "a").unwrap().unwrap();
    let queue = daily::outbox(&conn, &before).unwrap();
    assert!(!queue.is_empty());
    let migrated = run_migrations(&mut conn).unwrap();
    assert_eq!(migrated.from_version, 38);
    assert_eq!(daily::channel(&conn, "a").unwrap(), Some(before.clone()));
    assert_eq!(daily::outbox(&conn, &before).unwrap(), queue);
    assert_eq!(
        SqliteFeedTagRepository::new(&conn, "a")
            .unwrap()
            .list()
            .unwrap(),
        [tag]
    );
    assert_eq!(inbox::receiver(&conn, "a").unwrap(), None);
}

#[test]
fn experimental_v40_requires_a_separate_profile_or_backup() {
    let mut conn = open_in_memory();
    run_migrations(&mut conn).unwrap();
    conn.execute(
        "UPDATE schema_version SET version=?1",
        [RESERVED_PREVIEW_SCHEMA_VERSION],
    )
    .unwrap();
    for rejected in [
        schema_needs_migration(&conn).unwrap_err(),
        run_migrations(&mut conn).unwrap_err(),
    ] {
        assert!(matches!(
            rejected,
            DomainError::UnsupportedPreviewDatabaseSchema { .. }
        ));
    }
    assert_eq!(get_schema_version(&conn), RESERVED_PREVIEW_SCHEMA_VERSION);
}

#[test]
fn disconnect_keeps_used_request_ids_but_clears_private_receipt_fields() {
    use crate::infra::db::sqlite_feed_tag::daily;

    let mut conn = open_in_memory();
    run_migrations(&mut conn).unwrap();
    conn.execute_batch(
        "INSERT INTO accounts(id,kind,name) VALUES ('a','FreshRss','Test');
         INSERT INTO feed_tag_sync(account_id,group_digest,device_id,folder) VALUES ('a','digest','device','/mock');
         INSERT INTO feed_tag_inbox(account_id,receiver_id) VALUES ('a','receiver');
         INSERT INTO feed_tag_inbox_requests(account_id,receiver_id,request_id,request_digest,receipt)
         VALUES ('a','receiver','request','hash','{}');",
    ).unwrap();
    let tx = conn.transaction().unwrap();
    daily::disconnect(&tx, "a").unwrap();
    tx.commit().unwrap();
    assert!(conn
        .prepare(
            "SELECT 1 FROM feed_tag_inbox_requests WHERE account_id='a' AND request_id='request'
          AND receiver_id IS NULL AND request_digest IS NULL AND receipt IS NULL",
        )
        .unwrap()
        .exists([])
        .unwrap());
}

#[test]
fn v37_preserves_existing_feeds_and_keeps_article_tags_separate() {
    let mut conn = open_in_memory();
    migrate_to_v32(&conn);
    for sql in [MIGRATION_V33, MIGRATION_V34, MIGRATION_V35, MIGRATION_V36] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO accounts(id, kind, name) VALUES ('a', 'Local', 'Test');
         INSERT INTO feeds(id, account_id, title, url) VALUES ('f', 'a', 'Feed', 'https://example.test');
         INSERT INTO tags(id, name) VALUES ('legacy', 'News');",
    ).unwrap();

    run_migrations(&mut conn).unwrap();
    let tags = crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository::new(&conn, "a").unwrap();
    assert!(tags.list().unwrap().is_empty());
    let tag = tags.create("News").unwrap();
    tags.change_links(
        crate::domain::feed_tag::FeedTagChange::Add,
        &[tag.id],
        &["f".into()],
    )
    .unwrap();
    assert_eq!(tags.list().unwrap()[0].feed_ids, ["f"]);
    assert!(conn
        .prepare("SELECT 1 FROM tags WHERE id = 'legacy' AND name = 'News'")
        .unwrap()
        .exists([])
        .unwrap());
}

#[test]
fn v36_preserves_legacy_sync_settings_without_inventing_an_export_snapshot() {
    let mut conn = open_in_memory();
    migrate_to_v32(&conn);
    for sql in [MIGRATION_V33, MIGRATION_V34, MIGRATION_V35] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO accounts(id, kind, name) VALUES ('a', 'Local', 'Test');
         INSERT INTO local_account_sync_settings (
             account_id, sync_folder_path, sync_account_id, device_id, last_export_digest
         ) VALUES ('a', '/sync', 'sync-account', 'device', 'legacy-digest');",
    )
    .unwrap();

    let result = run_migrations(&mut conn).unwrap();
    assert_eq!(
        (result.from_version, result.to_version),
        (35, LATEST_VERSION)
    );
    let export_state: (String, Option<String>) = conn
        .query_row(
            "SELECT last_export_digest, last_export_snapshot
         FROM local_account_sync_settings WHERE account_id = 'a'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(export_state, ("legacy-digest".to_string(), None));
}

#[test]
fn v35_backfills_mute_matches_for_existing_articles() {
    use crate::infra::db::test_fixtures::assert_mute_matches_and_unread_counts;

    let mut conn = open_in_memory();
    migrate_to_v32(&conn);
    conn.execute_batch(MIGRATION_V33).unwrap();
    conn.execute_batch(MIGRATION_V34).unwrap();
    conn.execute_batch(
        "INSERT INTO accounts(id, kind, name) VALUES ('a', 'Local', 'Test');
         INSERT INTO feeds(id, account_id, title, url) VALUES ('f', 'a', 'Feed', 'https://example.com');
         INSERT INTO articles(id, account_id, feed_id, title, content_text, summary, published_at, fetched_at)
         VALUES ('title', 'a', 'f', 'SPOILER', '', NULL, datetime('now'), datetime('now')),
                ('summary', 'a', 'f', 'News', '', 'SPOILER', datetime('now'), datetime('now')),
                ('body', 'a', 'f', 'News', 'Ordinary', 'SPOILER', datetime('now'), datetime('now'));
         INSERT INTO mute_keywords(id, keyword, scope, created_at, updated_at)
         VALUES ('mk', 'spoiler', 'title_and_body', datetime('now'), datetime('now'));",
    )
    .unwrap();

    let result = run_migrations(&mut conn).unwrap();

    assert_eq!(
        (result.from_version, result.to_version),
        (34, LATEST_VERSION)
    );
    assert_mute_matches_and_unread_counts(&conn);
}

#[test]
fn v34_backfills_and_maintains_trigram_search_for_existing_articles() {
    use crate::domain::types::AccountId;
    use crate::infra::db::sqlite_article::SqliteArticleRepository;
    use crate::repository::article::{ArticleListRepository, Pagination};

    let mut conn = open_in_memory();
    migrate_to_v32(&conn);
    conn.execute_batch(MIGRATION_V33).unwrap();
    conn.execute_batch(
        "INSERT INTO accounts(id, kind, name) VALUES ('a', 'Local', 'Test');
         INSERT INTO feeds(id, account_id, title, url) VALUES ('f', 'a', 'Feed', 'https://example.com');
         INSERT INTO articles(id, account_id, feed_id, title, summary, published_at, fetched_at)
         VALUES ('discarded', 'a', 'f', '削除済み', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
                ('old', 'a', 'f', '旧記事', '序検索語末', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
         DELETE FROM articles WHERE id = 'discarded';",
    )
    .unwrap();
    conn.execute_batch(
        "WITH RECURSIVE fixture(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM fixture WHERE n < 256)
         INSERT INTO articles(id, account_id, feed_id, title, published_at, fetched_at)
         SELECT 'unrelated-' || n, 'a', 'f', '無関係', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'
         FROM fixture;",
    )
    .unwrap();

    let result = run_migrations(&mut conn).unwrap();
    assert_eq!(
        (result.from_version, result.to_version),
        (33, LATEST_VERSION)
    );
    let repo = SqliteArticleRepository::new(&conn);
    let search_ids = |query: &str| {
        repo.search_list(&AccountId("a".into()), query, &Pagination::default())
            .unwrap()
            .into_iter()
            .map(|article| article.id.0)
            .collect::<Vec<_>>()
    };
    assert_eq!(search_ids("検索語"), ["old"]);

    conn.execute_batch(
        "INSERT INTO articles(id, account_id, feed_id, title, content_text, published_at, fetched_at)
         VALUES ('new', 'a', 'f', '新記事', '序検索語末', '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z');
         VACUUM;",
    )
    .unwrap();
    assert_eq!(search_ids("検索語"), ["new", "old"]);

    conn.execute_batch(
        "UPDATE articles SET summary = '序更新語末' WHERE id = 'old';
         DELETE FROM articles WHERE id = 'new';",
    )
    .unwrap();
    assert!(search_ids("検索語").is_empty());
    assert_eq!(search_ids("更新語"), ["old"]);
    let removed_candidates: i64 = conn
        .query_row(
            "SELECT count(*) FROM articles_trigram WHERE articles_trigram MATCH '検索語'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(removed_candidates, 0);
}

#[test]
fn latest_version_matches_migration_file_sequence() {
    let migration_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("migrations");
    let mut versions = std::fs::read_dir(&migration_dir)
        .unwrap()
        .map(|entry| {
            let entry = entry.unwrap();
            let file_name = entry.file_name();
            let file_name = file_name.to_string_lossy();
            let version = file_name
                .strip_prefix('V')
                .and_then(|name| name.split_once("__"))
                .map(|(version, _)| version)
                .unwrap_or_else(|| panic!("invalid migration filename: {file_name}"));
            version
                .parse::<i32>()
                .unwrap_or_else(|_| panic!("invalid migration version: {file_name}"))
        })
        .collect::<Vec<_>>();
    versions.sort_unstable();

    assert_eq!(versions.last().copied(), Some(LATEST_VERSION));
    assert!(
        versions.windows(2).all(|window| window[0] < window[1]),
        "migration versions should be strictly increasing: {versions:?}"
    );

    let inline_versions = [10];
    for version in 1..=LATEST_VERSION {
        assert!(
            versions.binary_search(&version).is_ok()
                || inline_versions.contains(&version)
                || version == RESERVED_PREVIEW_SCHEMA_VERSION,
            "migration version {version} is not represented by a file, inline repair, or reservation"
        );
    }
}

#[test]
fn v16_file_migration_matches_inline_contract() {
    let inline_v16_sql = format!(
        "{V16_CONNECTION_VERIFICATION_STATUS_SQL};
          {V16_CONNECTION_VERIFIED_AT_SQL};
          {V16_CONNECTION_VERIFICATION_ERROR_SQL};
          DELETE FROM schema_version;
          INSERT INTO schema_version (version) VALUES (16);"
    );

    assert_eq!(
        normalize_sql(MIGRATION_V16),
        normalize_sql(&inline_v16_sql),
        "file-based V16 migration must stay in sync with the inline migration"
    );
}

#[test]
fn v22_file_migration_matches_inline_contract() {
    let inline_v22_sql = format!(
        "{V22_LAST_EXPORT_DIGEST_SQL};
          DELETE FROM schema_version;
          INSERT INTO schema_version (version) VALUES (22);"
    );

    assert_eq!(
        normalize_sql(MIGRATION_V22),
        normalize_sql(&inline_v22_sql),
        "file-based V22 migration must stay in sync with the inline migration"
    );
}

#[test]
fn v22_allows_duplicate_last_export_digest_column_only() {
    let mut conn = open_in_memory();
    migrate_to_v29(&conn);
    set_schema_version(&conn, 21).unwrap();

    let result = run_migrations(&mut conn).unwrap();
    assert_eq!(result.from_version, 21);
    assert_eq!(result.to_version, LATEST_VERSION);
    assert!(conn
        .prepare("SELECT last_export_digest FROM local_account_sync_settings LIMIT 0")
        .is_ok());
}

#[test]
fn v24_file_migration_matches_inline_contract() {
    let inline_v24_sql = format!(
        "{V24_FEED_ICON_URL_SQL};
          DELETE FROM schema_version;
          INSERT INTO schema_version (version) VALUES (24);"
    );

    assert_eq!(
        normalize_sql(MIGRATION_V24),
        normalize_sql(&inline_v24_sql),
        "file-based V24 migration must stay in sync with the inline migration"
    );
}

#[test]
fn v24_allows_duplicate_feed_icon_url_column_only() {
    let conn = open_in_memory();
    migrate_to_v29(&conn);

    let feeds_columns_before = table_column_names(&conn, "feeds");
    let schema_before = schema_snapshot(&conn);

    // V24 goes through add_column_if_missing, so applying it against a
    // schema that already has feeds.icon_url must tolerate the duplicate:
    // exactly one icon_url column afterwards, and the schema is left
    // untouched. V24 is applied directly so later migrations (which
    // legitimately add columns) stay out of the comparison.
    apply_v24_feed_icon_url(&conn).unwrap();

    let feeds_columns_after = table_column_names(&conn, "feeds");
    assert_eq!(
        feeds_columns_after
            .iter()
            .filter(|name| name.as_str() == "icon_url")
            .count(),
        1
    );
    assert_eq!(feeds_columns_after, feeds_columns_before);
    assert_eq!(schema_snapshot(&conn), schema_before);
}

#[test]
fn v27_file_migration_matches_inline_contract() {
    let inline_v27_sql = format!(
        "{V27_FOLDER_ORDER_MODE_SQL};
          DELETE FROM schema_version;
          INSERT INTO schema_version (version) VALUES (27);"
    );

    assert_eq!(
        normalize_sql(MIGRATION_V27),
        normalize_sql(&inline_v27_sql),
        "file-based V27 migration must stay in sync with the inline migration"
    );
}

#[test]
fn v31_file_migration_matches_inline_contract() {
    let inline_v31_sql = format!(
        "{V31_SYNC_ENABLED_SQL};
          DELETE FROM schema_version;
          INSERT INTO schema_version (version) VALUES (31);"
    );

    assert_eq!(
        normalize_sql(MIGRATION_V31),
        normalize_sql(&inline_v31_sql),
        "file-based V31 migration must stay in sync with the inline migration"
    );
}

#[test]
fn v28_file_migration_matches_inline_contract() {
    let inline_v28_sql = format!(
        "{V28_READ_CHANGED_AT_SQL};
          {V28_STARRED_CHANGED_AT_SQL};
          {V28_STAMP_TRIGGERS_SQL}
          DELETE FROM schema_version;
          INSERT INTO schema_version (version) VALUES (28);"
    );

    assert_eq!(
        normalize_sql(MIGRATION_V28),
        normalize_sql(&inline_v28_sql),
        "file-based V28 migration must stay in sync with the inline migration"
    );
}

#[test]
fn v27_allows_duplicate_folder_order_mode_column_only() {
    let mut conn = open_in_memory();
    migrate_to_v29(&conn);
    set_schema_version(&conn, 26).unwrap();

    let first = run_migrations(&mut conn).unwrap();
    assert_eq!(first.from_version, 26);
    assert_eq!(first.to_version, LATEST_VERSION);
    assert!(conn
        .prepare("SELECT folder_order_mode FROM accounts LIMIT 0")
        .is_ok());

    let second = run_migrations(&mut conn).unwrap();
    assert_eq!(second.from_version, LATEST_VERSION);
    assert_eq!(second.to_version, LATEST_VERSION);
    assert!(!second.migrated());
}

#[test]
fn v28_adds_article_change_time_columns_and_triggers() {
    let mut conn = open_in_memory();
    run_migrations(&mut conn).unwrap();

    assert!(conn
        .prepare("SELECT read_changed_at, starred_changed_at FROM articles LIMIT 0")
        .is_ok());
    let trigger_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master
             WHERE type = 'trigger'
               AND name IN ('articles_stamp_read_changed_at', 'articles_stamp_starred_changed_at')",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(trigger_count, 2);
}

#[test]
fn v28_stamps_change_times_for_repository_writes_but_not_for_explicit_times() {
    use crate::domain::types::ArticleId;
    use crate::infra::db::connection::DbManager;
    use crate::infra::db::sqlite_article::SqliteArticleRepository;
    use crate::repository::article::ArticleMutationRepository;

    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    conn.execute_batch(
        "INSERT INTO accounts (id, kind, name) VALUES ('account-1', 'Local', 'Local');
         INSERT INTO feeds (id, account_id, title, url, site_url, reader_mode, web_preview_mode)
         VALUES ('feed-1', 'account-1', 'Feed', 'https://example.com/feed.xml', '', 'inherit', 'inherit');
         INSERT INTO articles (id, feed_id, title, published_at, fetched_at, is_read, is_starred)
         VALUES ('article-1', 'feed-1', 'Article', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 0, 0);",
    )
    .unwrap();
    let change_times = |conn: &Connection| -> (Option<String>, Option<String>) {
        conn.query_row(
            "SELECT read_changed_at, starred_changed_at FROM articles WHERE id = 'article-1'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap()
    };
    assert_eq!(change_times(conn), (None, None));

    let repo = SqliteArticleRepository::new(conn);
    repo.mark_as_read(&ArticleId("article-1".to_string()), true)
        .unwrap();
    let (read_changed_at, starred_changed_at) = change_times(conn);
    assert!(read_changed_at.is_some_and(|value| value.ends_with('Z')));
    assert_eq!(starred_changed_at, None);

    repo.mark_as_starred(&ArticleId("article-1".to_string()), true)
        .unwrap();
    assert!(change_times(conn).1.is_some());

    conn.execute(
        "UPDATE articles SET is_read = 0, read_changed_at = '2020-05-06T07:08:09.123Z'
         WHERE id = 'article-1'",
        [],
    )
    .unwrap();
    assert_eq!(
        change_times(conn).0.as_deref(),
        Some("2020-05-06T07:08:09.123Z")
    );
}

#[test]
fn v29_file_migration_matches_inline_contract() {
    let inline_v29_sql = format!(
        "{V29_FOLDERS_CHANGED_AT_SQL};
          {V29_FEEDS_CHANGED_AT_SQL};
          {V29_TAGS_CHANGED_AT_SQL};
          {V29_ARTICLE_TAGS_CHANGED_AT_SQL};
          {V29_LOCAL_SYNC_TABLES_SQL}
          {V29_TRIGGERS_SQL}
          DELETE FROM schema_version;
          INSERT INTO schema_version (version) VALUES (29);"
    );

    let file_v29_sql = MIGRATION_V29
        .lines()
        .filter(|line| !line.trim_start().starts_with("--"))
        .collect::<Vec<_>>()
        .join("\n");

    assert_eq!(
        normalize_sql(&file_v29_sql),
        normalize_sql(&inline_v29_sql),
        "file-based V29 migration must stay in sync with the inline migration"
    );
}

const V29_TRIGGER_NAME_FILTER: &str = "type = 'trigger'
    AND (name LIKE '%\\_stamp\\_changed\\_at\\_%' ESCAPE '\\'
         OR name LIKE '%\\_tombstone\\_%' ESCAPE '\\')";

fn v29_trigger_names(conn: &Connection) -> Vec<String> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT name FROM sqlite_master WHERE {V29_TRIGGER_NAME_FILTER} ORDER BY name"
        ))
        .unwrap();
    let names = stmt
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<Vec<String>, _>>()
        .unwrap();
    names
}

fn v29_changed_at_column_count(conn: &Connection) -> usize {
    ["folders", "feeds", "tags", "article_tags"]
        .iter()
        .filter(|table| table_has_column(conn, table, "changed_at").unwrap())
        .count()
}

#[test]
fn v29_upgrade_from_v28_adds_change_tracking_and_is_idempotent() {
    let mut installed_v29 = open_in_memory();
    migrate_to_v29(&installed_v29);
    let expected_triggers = v29_trigger_names(&installed_v29);
    assert!(!expected_triggers.is_empty());

    let mut conn = open_in_memory();
    migrate_to_v28(&conn);
    assert_eq!(v29_changed_at_column_count(&conn), 0);
    assert!(v29_trigger_names(&conn).is_empty());

    let upgraded = run_migrations(&mut conn).unwrap();
    assert_eq!(upgraded.from_version, 28);
    assert_eq!(upgraded.to_version, LATEST_VERSION);
    assert_eq!(
        v29_changed_at_column_count(&conn),
        4,
        "every synced entity table gets changed_at"
    );
    assert_eq!(v29_trigger_names(&conn), expected_triggers);
    let inactive_guard_rows: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM local_sync_apply_guard WHERE active = 0",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(inactive_guard_rows, 1);

    set_schema_version(&installed_v29, 28).unwrap();
    let rerun = run_migrations(&mut installed_v29).unwrap();
    assert_eq!(rerun.to_version, LATEST_VERSION);
    assert_eq!(v29_changed_at_column_count(&installed_v29), 4);
    assert_eq!(v29_trigger_names(&installed_v29), expected_triggers);
}

fn migrated_with_local_sync_fixture() -> crate::infra::db::connection::DbManager {
    let db = crate::infra::db::connection::DbManager::new_in_memory().unwrap();
    db.writer()
        .execute_batch(
        "INSERT INTO accounts (id, kind, name) VALUES ('a1', 'Local', 'One'), ('a2', 'Local', 'Two');
         INSERT INTO folders (id, account_id, name, sort_order) VALUES
           ('f1', 'a1', 'Tech', 0), ('f2', 'a2', 'Gone', 0);
         INSERT INTO feeds (id, account_id, title, url, site_url, reader_mode, web_preview_mode)
         VALUES ('feed-1', 'a1', 'Feed', 'https://example.com/1', '', 'inherit', 'inherit'),
                ('feed-2', 'a2', 'Feed', 'https://example.com/2', '', 'inherit', 'inherit');
         INSERT INTO articles (id, feed_id, title, published_at, fetched_at) VALUES
           ('art-1', 'feed-1', 'One', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
           ('art-2', 'feed-1', 'Two', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
           ('art-3', 'feed-2', 'Three', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
         INSERT INTO tags (id, name) VALUES ('t1', 'Rust'), ('t2', 'Swift');
         INSERT INTO article_tags (article_id, tag_id) VALUES
           ('art-1', 't1'), ('art-2', 't1'), ('art-3', 't2');",
    )
        .unwrap();
    db
}

fn tombstones(conn: &Connection) -> Vec<String> {
    let mut stmt = conn
        .prepare(
            "SELECT kind || ':' || account_id || ':' || key || ':' || key2
             FROM local_sync_tombstones ORDER BY 1",
        )
        .unwrap();
    let rows = stmt
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<Vec<String>, _>>()
        .unwrap();
    rows
}

#[test]
fn v29_tombstones_record_direct_local_deletions_only() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();
    assert!(tombstones(conn).is_empty());

    conn.execute_batch("DELETE FROM article_tags WHERE article_id = 'art-2'")
        .unwrap();
    assert_eq!(tombstones(conn), ["article_tag::art-2:rust"]);

    conn.execute_batch("DELETE FROM tags WHERE id = 't1'")
        .unwrap();
    assert_eq!(
        tombstones(conn),
        [
            "article_tag::art-1:rust",
            "article_tag::art-2:rust",
            "tag::rust:"
        ],
        "deleting a tag records the links it takes with it, since the cascade fires after the tag is gone"
    );

    conn.execute_batch("DELETE FROM articles WHERE id = 'art-3'")
        .unwrap();
    assert_eq!(
        tombstones(conn).len(),
        3,
        "deleting an article must not tombstone its tag links"
    );

    conn.execute_batch("DELETE FROM folders WHERE id = 'f1'")
        .unwrap();
    conn.execute_batch("DELETE FROM accounts WHERE id = 'a2'")
        .unwrap();
    assert_eq!(
        tombstones(conn),
        [
            "article_tag::art-1:rust",
            "article_tag::art-2:rust",
            "folder:a1:tech:",
            "tag::rust:"
        ],
        "deleting an account must not leave tombstones for its folders"
    );
}

#[test]
fn v29_folder_rename_tombstones_the_old_name_and_recreating_it_clears_the_tombstone() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();

    conn.execute_batch("UPDATE folders SET name = 'Dev' WHERE id = 'f1'")
        .unwrap();
    assert_eq!(tombstones(conn), ["folder:a1:tech:"]);

    conn.execute_batch(
        "INSERT INTO folders (id, account_id, name, sort_order) VALUES ('f3', 'a1', 'tech', 5)",
    )
    .unwrap();
    assert!(tombstones(conn).is_empty());
}

#[test]
fn v29_recreating_a_tag_link_or_mute_keyword_clears_its_tombstone() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();
    conn.execute_batch(
        "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
         VALUES ('m1', ' Spam ', 'title', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
         DELETE FROM mute_keywords WHERE id = 'm1';
         DELETE FROM article_tags WHERE article_id = 'art-1' AND tag_id = 't1';",
    )
    .unwrap();
    assert_eq!(
        tombstones(conn),
        ["article_tag::art-1:rust", "mute_keyword::spam:title"]
    );

    conn.execute_batch(
        "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
         VALUES ('m2', 'SPAM', 'title', '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z');
         INSERT INTO article_tags (article_id, tag_id) VALUES ('art-1', 't1');",
    )
    .unwrap();
    assert!(tombstones(conn).is_empty());
}

#[test]
fn v29_triggers_record_nothing_while_the_apply_guard_is_active() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();
    conn.execute_batch(
        "UPDATE local_sync_apply_guard SET active = 1;
         UPDATE folders SET name = 'Dev', sort_order = 9 WHERE id = 'f1';
         INSERT INTO folders (id, account_id, name, sort_order) VALUES ('f3', 'a1', 'New', 5);
         DELETE FROM article_tags WHERE article_id = 'art-1';
         UPDATE feeds SET title = 'Renamed' WHERE id = 'feed-1';",
    )
    .unwrap();

    assert!(tombstones(conn).is_empty());
    let guarded_stamps: i64 = conn
        .query_row(
            "SELECT
               (SELECT COUNT(*) FROM folders WHERE id IN ('f1', 'f3') AND changed_at IS NOT NULL)
             + (SELECT COUNT(*) FROM feeds WHERE id = 'feed-1' AND changed_at IS NOT NULL)",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(
        guarded_stamps, 2,
        "only the pre-guard fixture inserts of f1 and feed-1 carry a stamp"
    );
}

#[test]
fn v29_stamps_only_real_value_changes_and_keeps_explicit_times() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();
    let feed_changed_at = |conn: &Connection| -> Option<String> {
        conn.query_row(
            "SELECT changed_at FROM feeds WHERE id = 'feed-1'",
            [],
            |row| row.get(0),
        )
        .unwrap()
    };
    let inserted_at = feed_changed_at(conn);
    assert!(
        inserted_at
            .as_deref()
            .is_some_and(|value| value.ends_with('Z')),
        "inserted feeds are stamped"
    );

    conn.execute_batch("UPDATE feeds SET title = title, unread_count = 5 WHERE id = 'feed-1'")
        .unwrap();
    assert_eq!(
        feed_changed_at(conn),
        inserted_at,
        "rewriting identical values is not a change"
    );

    conn.execute_batch(
        "UPDATE feeds SET changed_at = '2020-01-01T00:00:00.000Z' WHERE id = 'feed-1'",
    )
    .unwrap();
    conn.execute_batch("UPDATE feeds SET title = 'Renamed' WHERE id = 'feed-1'")
        .unwrap();
    assert!(feed_changed_at(conn).is_some_and(|value| value.as_str() > "2020-01-01T00:00:00.000Z"));

    conn.execute_batch(
        "UPDATE feeds SET title = 'Again', changed_at = '2020-05-06T07:08:09.123Z' WHERE id = 'feed-1'",
    )
    .unwrap();
    assert_eq!(
        feed_changed_at(conn).as_deref(),
        Some("2020-05-06T07:08:09.123Z")
    );
}

#[test]
fn v29_unsubscribing_a_feed_tombstones_its_url_and_resubscribing_keeps_it_below_the_new_change_time(
) {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();

    conn.execute_batch("DELETE FROM feeds WHERE id = 'feed-1'")
        .unwrap();
    assert_eq!(tombstones(conn), ["feed:a1:https://example.com/1:"]);

    conn.execute_batch(
        "INSERT INTO feeds (id, account_id, title, url, site_url, reader_mode, web_preview_mode)
         VALUES ('feed-1b', 'a1', 'Feed', 'https://example.com/1', '', 'inherit', 'inherit')",
    )
    .unwrap();
    assert_eq!(
        tombstones(conn),
        ["feed:a1:https://example.com/1:"],
        "the tombstone stays: the live feed's change time supersedes it, and a failed subscription rolls back to it"
    );

    conn.execute_batch("DELETE FROM accounts WHERE id = 'a2'")
        .unwrap();
    assert_eq!(
        tombstones(conn).len(),
        1,
        "deleting an account must not leave tombstones for its feeds"
    );
}

#[test]
fn v29_tag_rename_restamps_the_article_links_whose_sync_identity_changed() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();
    conn.execute_batch(
        "UPDATE article_tags SET changed_at = '2020-01-01T00:00:00.000Z' WHERE tag_id = 't1';
         UPDATE article_tags SET changed_at = '2020-01-01T00:00:00.000Z' WHERE tag_id = 't2';
         UPDATE tags SET name = 'RUST' WHERE id = 't1';",
    )
    .unwrap();
    let stale_links = |conn: &Connection, tag_id: &str| -> i64 {
        conn.query_row(
            "SELECT COUNT(*) FROM article_tags
             WHERE tag_id = ?1 AND changed_at = '2020-01-01T00:00:00.000Z'",
            [tag_id],
            |row| row.get(0),
        )
        .unwrap()
    };
    assert_eq!(
        stale_links(conn, "t1"),
        2,
        "a case-only rename keeps the same sync identity"
    );

    conn.execute_batch("UPDATE tags SET name = 'Rustlang' WHERE id = 't1'")
        .unwrap();

    assert_eq!(stale_links(conn, "t1"), 0);
    assert_eq!(
        stale_links(conn, "t2"),
        1,
        "links of other tags are untouched"
    );
}

#[test]
fn v29_tag_rename_carries_link_tombstones_to_the_new_name_at_their_original_time() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();
    conn.execute_batch(
        "DELETE FROM article_tags WHERE article_id = 'art-2';
         UPDATE local_sync_tombstones SET removed_at = '2020-01-01T00:00:00.000Z';
         UPDATE tags SET name = 'Rustlang' WHERE id = 't1'",
    )
    .unwrap();

    let removed_at = |key2: &str| -> Option<String> {
        conn.query_row(
            "SELECT removed_at FROM local_sync_tombstones
             WHERE kind = 'article_tag' AND key = 'art-2' AND key2 = ?1",
            [key2],
            |row| row.get(0),
        )
        .ok()
    };
    assert_eq!(
        removed_at("rust").as_deref(),
        Some("2020-01-01T00:00:00.000Z"),
        "the old name keeps its tombstone"
    );
    assert_eq!(
        removed_at("rustlang").as_deref(),
        Some("2020-01-01T00:00:00.000Z"),
        "the new name takes the removal time, so an old removal is not promoted to the rename time"
    );
}

#[test]
fn v29_feed_url_change_restamps_recorded_article_times_and_every_tag_link() {
    let db = migrated_with_local_sync_fixture();
    let conn = db.writer();
    conn.execute_batch(
        "UPDATE articles SET read_changed_at = '2020-01-01T00:00:00.000Z',
                             starred_changed_at = NULL
         WHERE id = 'art-1';
         UPDATE article_tags SET changed_at = NULL;
         UPDATE articles SET read_changed_at = '2020-01-01T00:00:00.000Z' WHERE id = 'art-3';
         UPDATE feeds SET url = 'https://example.com/moved' WHERE id = 'feed-1';",
    )
    .unwrap();

    let time = |sql: &str| -> Option<String> { conn.query_row(sql, [], |row| row.get(0)).unwrap() };
    assert!(
        time("SELECT read_changed_at FROM articles WHERE id = 'art-1'")
            .is_some_and(|value| value.as_str() > "2020-01-01T00:00:00.000Z")
    );
    assert_eq!(
        time("SELECT starred_changed_at FROM articles WHERE id = 'art-1'"),
        None,
        "a state never changed locally carries no intent to protect"
    );
    assert!(
        time("SELECT changed_at FROM article_tags WHERE article_id = 'art-1'")
            .is_some_and(|value| value.as_str() > "2020-01-01T00:00:00.000Z"),
        "a link that predates V29 has no recorded time yet, but its sync key changes with the URL"
    );
    assert_eq!(
        time("SELECT changed_at FROM article_tags WHERE article_id = 'art-3'"),
        None,
        "links of other feeds are untouched"
    );
    assert_eq!(
        time("SELECT read_changed_at FROM articles WHERE id = 'art-3'").as_deref(),
        Some("2020-01-01T00:00:00.000Z"),
        "articles of other feeds are untouched"
    );
}

fn table_column_names(conn: &rusqlite::Connection, table: &str) -> Vec<String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .unwrap();
    stmt.query_map([], |row| row.get::<_, String>(1))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap()
}

fn schema_snapshot(conn: &rusqlite::Connection) -> Vec<(String, String, String, Option<String>)> {
    let mut stmt = conn
        .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")
        .unwrap();
    stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, Option<String>>(3)?,
        ))
    })
    .unwrap()
    .collect::<Result<Vec<_>, _>>()
    .unwrap()
}

fn insert_legacy_tag_order_fixture(conn: &Connection) {
    conn.execute_batch(
        "INSERT INTO accounts (id, kind, name) VALUES ('a', 'Local', 'Test');
         INSERT INTO feeds (id, account_id, title, url)
         VALUES ('f', 'a', 'Feed', 'https://example.test/feed.xml');
         INSERT INTO tags (id, name) VALUES
           ('t-zulu', 'Zulu'), ('t-alpha', 'Alpha'), ('t-mike', 'Mike');
         INSERT INTO feed_tags (account_id, id, name) VALUES
           ('a', 'ft-zulu', 'Zulu'), ('a', 'ft-alpha', 'Alpha'), ('a', 'ft-mike', 'Mike');",
    )
    .unwrap();
}

#[test]
fn v44_adds_nullable_tag_order_columns_and_preserves_legacy_name_order() {
    use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
    use crate::infra::db::sqlite_tag::SqliteTagRepository;

    let mut conn = open_in_memory();
    migrate_to_v43(&conn);
    insert_legacy_tag_order_fixture(&conn);
    assert_eq!(get_schema_version(&conn), 43);
    assert!(!table_has_column(&conn, "feed_tags", "sort_order").unwrap());
    assert!(!table_has_column(&conn, "tags", "sort_order").unwrap());

    let result = run_migrations(&mut conn).unwrap();

    assert_eq!(
        (result.from_version, result.to_version),
        (43, LATEST_VERSION)
    );
    assert!(table_has_column(&conn, "feed_tags", "sort_order").unwrap());
    assert!(table_has_column(&conn, "tags", "sort_order").unwrap());
    let null_orders: (i64, i64) = conn
        .query_row(
            "SELECT
               (SELECT COUNT(*) FROM feed_tags WHERE sort_order IS NULL),
               (SELECT COUNT(*) FROM tags WHERE sort_order IS NULL)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(null_orders, (3, 3));

    let article_tags = SqliteTagRepository::new(&conn).find_all_ordered().unwrap();
    assert_eq!(
        article_tags
            .iter()
            .map(|tag| tag.name.as_str())
            .collect::<Vec<_>>(),
        ["Alpha", "Mike", "Zulu"]
    );
    let feed_tags = SqliteFeedTagRepository::new(&conn, "a")
        .unwrap()
        .list_ordered()
        .unwrap();
    assert_eq!(
        feed_tags
            .iter()
            .map(|tag| tag.name.as_str())
            .collect::<Vec<_>>(),
        ["Alpha", "Mike", "Zulu"]
    );
}

#[test]
fn v44_failure_rolls_back_added_column_and_preserves_version_and_data() {
    let mut conn = open_in_memory();
    migrate_to_v43(&conn);
    insert_legacy_tag_order_fixture(&conn);
    conn.execute_batch("ALTER TABLE tags ADD COLUMN sort_order INTEGER;")
        .unwrap();

    let error = run_migrations(&mut conn).unwrap_err();

    assert!(
        error
            .to_string()
            .contains("duplicate column name: sort_order"),
        "migration should fail on the conflicting second column: {error}"
    );
    assert_eq!(get_schema_version(&conn), 43);
    assert!(
        !table_has_column(&conn, "feed_tags", "sort_order").unwrap(),
        "transactional DDL must roll back the first added column"
    );
    let counts: (i64, i64) = conn
        .query_row(
            "SELECT (SELECT COUNT(*) FROM tags), (SELECT COUNT(*) FROM feed_tags)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(counts, (3, 3));
}

#[test]
fn v45_adds_feed_site_domain_approval_columns_without_backfill() {
    let mut conn = open_in_memory();
    migrate_to_v43(&conn);
    conn.execute_batch(MIGRATION_V44).unwrap();
    conn.execute_batch(
        "INSERT INTO accounts (id, kind, name) VALUES ('a', 'Local', 'Test');
         INSERT INTO feeds (id, account_id, title, url, site_url)
         VALUES ('f', 'a', 'Feed', 'https://example.com/feed.xml', 'https://example.com');",
    )
    .unwrap();
    assert_eq!(get_schema_version(&conn), 44);
    assert!(!table_has_column(&conn, "feeds", "source_kind").unwrap());
    assert!(!table_has_column(&conn, "feeds", "source_provenance").unwrap());
    assert!(!table_has_column(&conn, "feeds", "public_site_domain").unwrap());

    let result = run_migrations(&mut conn).unwrap();

    assert_eq!((result.from_version, result.to_version), (44, 45));
    let (source_kind, provenance, domain): (String, String, Option<String>) = conn
        .query_row(
            "SELECT source_kind, source_provenance, public_site_domain
             FROM feeds WHERE id = 'f'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap();
    assert_eq!(source_kind, "unknown");
    assert_eq!(provenance, "unknown");
    assert_eq!(domain, None);
    assert!(conn
        .execute(
            "UPDATE feeds SET source_kind = 'not-a-kind' WHERE id = 'f'",
            [],
        )
        .is_err());
    assert!(conn
        .execute(
            "UPDATE feeds SET source_provenance = 'not-provenance' WHERE id = 'f'",
            [],
        )
        .is_err());
}

#[test]
fn v45_failure_rolls_back_added_columns_and_preserves_version() {
    let mut conn = open_in_memory();
    migrate_to_v43(&conn);
    conn.execute_batch(MIGRATION_V44).unwrap();
    conn.execute_batch(
        "INSERT INTO accounts (id, kind, name) VALUES ('a', 'Local', 'Test');
         INSERT INTO feeds (id, account_id, title, url)
         VALUES ('f', 'a', 'Feed', 'https://example.com/feed.xml');",
    )
    .unwrap();
    conn.execute_batch("ALTER TABLE feeds ADD COLUMN source_kind TEXT;")
        .unwrap();

    let error = run_migrations(&mut conn).unwrap_err();

    assert!(
        error
            .to_string()
            .contains("duplicate column name: source_kind"),
        "migration should fail on the conflicting column: {error}"
    );
    assert_eq!(get_schema_version(&conn), 44);
    assert!(!table_has_column(&conn, "feeds", "source_provenance").unwrap());
    assert!(!table_has_column(&conn, "feeds", "public_site_domain").unwrap());
    let feed_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM feeds", [], |row| row.get(0))
        .unwrap();
    assert_eq!(feed_count, 1);
}
