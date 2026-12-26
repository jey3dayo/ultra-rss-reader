use super::*;
use crate::infra::db::connection::DbManager;

fn test_db() -> DbManager {
    DbManager::new_in_memory().unwrap()
}

fn insert_test_account(db: &DbManager) -> AccountId {
    let id = AccountId::new();
    db.writer()
        .execute(
            "INSERT INTO accounts (id, kind, name) VALUES (?1, ?2, ?3)",
            params![id.0, "Local", "Test"],
        )
        .unwrap();
    id
}

fn make_feed(account_id: &AccountId, title: &str, url: &str) -> Feed {
    Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: None,
        remote_id: None,
        title: title.to_string(),
        url: url.to_string(),
        site_url: String::new(),
        icon: None,
        icon_url: None,
        unread_count: 0,
        reader_mode: "inherit".to_string(),
        web_preview_mode: "inherit".to_string(),
        created_at: None,
    }
}

#[test]
fn save_and_find_by_account() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Rust Blog", "http://rust.com/feed");
    repo.save(&feed).unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].title, "Rust Blog");
}

#[test]
fn duplicate_url_save_reuses_existing_row_id() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let existing = make_feed(&account_id, "Existing", "http://rust.com/feed");
    let existing_id = existing.id.clone();
    repo.save(&existing).unwrap();

    let duplicate = Feed {
        id: FeedId::new(),
        title: "Updated".to_string(),
        remote_id: Some("remote-updated".to_string()),
        unread_count: 5,
        ..make_feed(&account_id, "Duplicate", "http://rust.com/feed")
    };
    repo.save(&duplicate).unwrap();

    let by_url = repo
        .find_by_url(&account_id, "http://rust.com/feed")
        .unwrap()
        .unwrap();
    let feeds = repo.find_by_account(&account_id).unwrap();

    assert_eq!(feeds.len(), 1);
    assert_eq!(by_url.id, existing_id);
    assert_eq!(by_url.title, "Updated");
    assert_eq!(by_url.remote_id.as_deref(), Some("remote-updated"));
}

#[test]
fn duplicate_url_save_merges_title_site_url_and_folder_into_existing_row() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let existing = Feed {
        id: FeedId("existing-feed".to_string()),
        site_url: "https://example.com/old".to_string(),
        ..make_feed(&account_id, "Old Title", "https://example.com/rss.xml")
    };
    repo.save(&existing).unwrap();
    let folder_id = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, ?3, ?4)",
            params![folder_id.0, account_id.0, "Imported", 0],
        )
        .unwrap();

    let duplicate = Feed {
        id: FeedId("ignored-new-feed-id".to_string()),
        folder_id: Some(folder_id.clone()),
        title: "Imported Title".to_string(),
        site_url: "https://example.com/new".to_string(),
        ..make_feed(&account_id, "Duplicate", "https://example.com/rss.xml")
    };
    repo.save(&duplicate).unwrap();

    let saved = repo
        .find_by_url(&account_id, "https://example.com/rss.xml")
        .unwrap()
        .unwrap();

    assert_eq!(saved.id, existing.id);
    assert_eq!(saved.folder_id, Some(folder_id));
    assert_eq!(saved.title, "Imported Title");
    assert_eq!(saved.site_url, "https://example.com/new");
    assert_eq!(repo.find_by_account(&account_id).unwrap().len(), 1);
}

#[test]
fn duplicate_url_save_is_scoped_to_account() {
    let db = test_db();
    let account_a_id = insert_test_account(&db);
    let account_b_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let shared_url = "https://example.com/rss.xml";

    let feed_a = Feed {
        id: FeedId("feed-a".to_string()),
        ..make_feed(&account_a_id, "Account A", shared_url)
    };
    let feed_b = Feed {
        id: FeedId("feed-b".to_string()),
        ..make_feed(&account_b_id, "Account B", shared_url)
    };
    repo.save(&feed_a).unwrap();
    repo.save(&feed_b).unwrap();

    let account_a_feed = repo
        .find_by_url(&account_a_id, shared_url)
        .unwrap()
        .unwrap();
    let account_b_feed = repo
        .find_by_url(&account_b_id, shared_url)
        .unwrap()
        .unwrap();

    assert_eq!(account_a_feed.id, feed_a.id);
    assert_eq!(account_a_feed.title, "Account A");
    assert_eq!(account_b_feed.id, feed_b.id);
    assert_eq!(account_b_feed.title, "Account B");
    assert_eq!(repo.find_by_account(&account_a_id).unwrap().len(), 1);
    assert_eq!(repo.find_by_account(&account_b_id).unwrap().len(), 1);
}

#[test]
fn duplicate_remote_id_save_is_scoped_to_account() {
    let db = test_db();
    let account_a_id = insert_test_account(&db);
    let account_b_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut feed_a = make_feed(&account_a_id, "Account A", "https://a.example.com/rss.xml");
    feed_a.id = FeedId("feed-a".to_string());
    feed_a.remote_id = Some("feed/shared".to_string());
    let mut feed_b = make_feed(&account_b_id, "Account B", "https://b.example.com/rss.xml");
    feed_b.id = FeedId("feed-b".to_string());
    feed_b.remote_id = feed_a.remote_id.clone();
    repo.save(&feed_a).unwrap();
    repo.save(&feed_b).unwrap();

    let account_a_feed = repo
        .find_by_remote_id(&account_a_id, "feed/shared")
        .unwrap()
        .unwrap();
    let account_b_feed = repo
        .find_by_remote_id(&account_b_id, "feed/shared")
        .unwrap()
        .unwrap();

    assert_eq!(account_a_feed.id, feed_a.id);
    assert_eq!(account_a_feed.url, "https://a.example.com/rss.xml");
    assert_eq!(account_b_feed.id, feed_b.id);
    assert_eq!(account_b_feed.url, "https://b.example.com/rss.xml");
}

#[test]
fn find_by_account_excludes_muted_unread_articles_from_counts() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Finance", "http://finance.example/rss");
    repo.save(&feed).unwrap();

    db.writer()
        .execute(
            "INSERT INTO articles (id, feed_id, remote_id, title, content_raw, content_sanitized, content_text, sanitizer_version, summary, url, author, published_at, thumbnail, is_read, is_starred, fetched_at)
             VALUES (?1, ?2, NULL, ?3, '', '', '', 1, NULL, NULL, NULL, datetime('now'), NULL, 0, 0, datetime('now'))",
            params![uuid::Uuid::new_v4().to_string(), feed.id.0, "Kindle Unlimited offer"],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO articles (id, feed_id, remote_id, title, content_raw, content_sanitized, content_text, sanitizer_version, summary, url, author, published_at, thumbnail, is_read, is_starred, fetched_at)
             VALUES (?1, ?2, NULL, ?3, '', '', '', 1, NULL, NULL, NULL, datetime('now'), NULL, 0, 0, datetime('now'))",
            params![uuid::Uuid::new_v4().to_string(), feed.id.0, "Visible article"],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at) VALUES (?1, ?2, ?3, datetime('now'), datetime('now'))",
            params![uuid::Uuid::new_v4().to_string(), "kindle unlimited", "title"],
        )
        .unwrap();
    db.writer()
        .execute(
            "UPDATE feeds SET unread_count = 2 WHERE id = ?1",
            params![feed.id.0],
        )
        .unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();

    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].unread_count, 1);
}

#[test]
fn find_by_account_normalizes_corrupt_unread_count_before_dto_mapping() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let negative_feed = make_feed(&account_id, "Negative", "http://negative.example/rss");
    let overflow_feed = make_feed(&account_id, "Overflow", "http://overflow.example/rss");
    repo.save(&negative_feed).unwrap();
    repo.save(&overflow_feed).unwrap();

    db.writer()
        .execute(
            "UPDATE feeds SET unread_count = -1 WHERE id = ?1",
            params![negative_feed.id.0],
        )
        .unwrap();
    db.writer()
        .execute(
            "UPDATE feeds SET unread_count = ?1 WHERE id = ?2",
            params![i64::from(i32::MAX) + 1, overflow_feed.id.0],
        )
        .unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();

    let negative = feeds
        .iter()
        .find(|feed| feed.id == negative_feed.id)
        .unwrap();
    let overflow = feeds
        .iter()
        .find(|feed| feed.id == overflow_feed.id)
        .unwrap();
    assert_eq!(negative.unread_count, 0);
    assert_eq!(overflow.unread_count, i32::MAX);
}

#[test]
fn update_unread_count_normalizes_negative_count_at_repository_boundary() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let feed = make_feed(&account_id, "Rust Blog", "http://rust.example/rss");
    repo.save(&feed).unwrap();

    repo.update_unread_count(&feed.id, -1).unwrap();

    let saved = repo.find_by_id(&feed.id).unwrap().unwrap();
    assert_eq!(saved.unread_count, 0);
}

#[test]
fn find_by_account_returns_feeds_in_stable_title_order() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    for feed in [
        Feed {
            id: FeedId("feed-z".to_string()),
            ..make_feed(&account_id, "Zeta", "http://z.example/rss")
        },
        Feed {
            id: FeedId("feed-b".to_string()),
            ..make_feed(&account_id, "alpha", "http://b.example/rss")
        },
        Feed {
            id: FeedId("feed-a".to_string()),
            ..make_feed(&account_id, "Alpha", "http://a.example/rss")
        },
    ] {
        repo.save(&feed).unwrap();
    }

    let feed_ids = repo
        .find_by_account(&account_id)
        .unwrap()
        .into_iter()
        .map(|feed| feed.id.0)
        .collect::<Vec<_>>();

    assert_eq!(feed_ids, vec!["feed-a", "feed-b", "feed-z"]);
}

#[test]
fn find_by_remote_id() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut feed = make_feed(&account_id, "Feed", "http://f.com/feed");
    feed.remote_id = Some("remote-1".to_string());
    repo.save(&feed).unwrap();

    let found = repo
        .find_by_remote_id(&account_id, "remote-1")
        .unwrap()
        .unwrap();
    assert_eq!(found.id, feed.id);

    let not_found = repo.find_by_remote_id(&account_id, "nope").unwrap();
    assert!(not_found.is_none());
}

#[test]
fn find_by_url() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://example.com/rss");
    repo.save(&feed).unwrap();

    let found = repo
        .find_by_url(&account_id, "http://example.com/rss")
        .unwrap()
        .unwrap();
    assert_eq!(found.id, feed.id);
}

#[test]
fn find_by_id() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://example.com/rss");
    let feed_id = feed.id.clone();
    repo.save(&feed).unwrap();

    let found = repo.find_by_id(&feed_id).unwrap().unwrap();
    assert_eq!(found.id, feed_id);

    let missing = repo.find_by_id(&FeedId("missing".to_string())).unwrap();
    assert!(missing.is_none());
}

#[test]
fn recalculate_unread_count() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    let now = chrono::Utc::now().to_rfc3339();
    for (i, is_read) in [(1, 0), (2, 0), (3, 1)] {
        db.writer()
            .execute(
                "INSERT INTO articles (id, feed_id, title, published_at, fetched_at, is_read) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![format!("a{i}"), feed.id.0, format!("Article {i}"), now, now, is_read],
            )
            .unwrap();
    }

    let count = repo.recalculate_unread_count(&feed.id).unwrap();
    assert_eq!(count, 2);
}

#[test]
fn recalculate_unread_count_updates_after_read_state_changes() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    let now = chrono::Utc::now().to_rfc3339();
    db.writer()
        .execute(
            "INSERT INTO articles (id, feed_id, title, published_at, fetched_at, is_read) VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params!["a1", feed.id.0, "Unread article", now, now],
        )
        .unwrap();

    assert_eq!(repo.recalculate_unread_count(&feed.id).unwrap(), 1);

    db.writer()
        .execute("UPDATE articles SET is_read = 1 WHERE id = 'a1'", [])
        .unwrap();

    assert_eq!(repo.recalculate_unread_count(&feed.id).unwrap(), 0);
}

#[test]
fn recalculate_unread_counts_matches_single_feed_results() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed_a = make_feed(&account_id, "Feed A", "http://a.com/rss");
    let feed_b = make_feed(&account_id, "Feed B", "http://b.com/rss");
    let feed_c = make_feed(&account_id, "Feed C", "http://c.com/rss");
    repo.save(&feed_a).unwrap();
    repo.save(&feed_b).unwrap();
    repo.save(&feed_c).unwrap();

    let now = chrono::Utc::now().to_rfc3339();
    for (i, feed_id, is_read) in [
        (1, &feed_a.id, 0),
        (2, &feed_a.id, 0),
        (3, &feed_a.id, 1),
        (4, &feed_b.id, 0),
    ] {
        db.writer()
            .execute(
                "INSERT INTO articles (id, feed_id, title, published_at, fetched_at, is_read) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![format!("a{i}"), feed_id.0, format!("Article {i}"), now, now, is_read],
            )
            .unwrap();
    }

    repo.recalculate_unread_counts(&[feed_a.id.clone(), feed_b.id.clone(), feed_c.id.clone()])
        .unwrap();

    assert_eq!(
        repo.find_by_id(&feed_a.id).unwrap().unwrap().unread_count,
        2
    );
    assert_eq!(
        repo.find_by_id(&feed_b.id).unwrap().unwrap().unread_count,
        1
    );
    assert_eq!(
        repo.find_by_id(&feed_c.id).unwrap().unwrap().unread_count,
        0
    );
}

#[test]
fn recalculate_unread_counts_excludes_muted_articles_like_single_feed_version() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    let now = chrono::Utc::now().to_rfc3339();
    db.writer()
        .execute(
            "INSERT INTO articles (id, feed_id, title, published_at, fetched_at, is_read) VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params!["a1", feed.id.0, "Muted Keyword Article", now, now],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO articles (id, feed_id, title, published_at, fetched_at, is_read) VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params!["a2", feed.id.0, "Regular Article", now, now],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at) VALUES ('m1', 'muted', 'title', ?1, ?1)",
            params![now],
        )
        .unwrap();

    repo.recalculate_unread_counts(&[feed.id.clone()]).unwrap();

    assert_eq!(repo.find_by_id(&feed.id).unwrap().unwrap().unread_count, 1);
}

#[test]
fn recalculate_unread_counts_with_empty_slice_is_noop() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    repo.recalculate_unread_counts(&[]).unwrap();

    assert_eq!(repo.find_by_id(&feed.id).unwrap().unwrap().unread_count, 0);
}

#[test]
fn update_folder_rejects_folder_from_another_account() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let other_account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();
    let other_folder_id = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, ?3, ?4)",
            params![other_folder_id.0, other_account_id.0, "Other", 0],
        )
        .unwrap();

    let error = repo
        .update_folder(&feed.id, Some(&other_folder_id))
        .expect_err("folder from another account should be rejected");

    let saved_feed = repo.find_by_id(&feed.id).unwrap().unwrap();
    assert!(saved_feed.folder_id.is_none());
    assert!(
        matches!(error, DomainError::Validation(message) if message == "feed not found or folder does not belong to feed account")
    );
}

#[test]
fn update_folder_rejects_missing_feed() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let folder_id = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, ?3, ?4)",
            params![folder_id.0, account_id.0, "Folder", 0],
        )
        .unwrap();

    let error = repo
        .update_folder(&FeedId("missing-feed".to_string()), Some(&folder_id))
        .expect_err("missing feed folder mutation should be rejected");

    let feed_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM feeds", [], |row| row.get(0))
        .unwrap();
    assert_eq!(feed_count, 0);
    assert!(
        matches!(error, DomainError::Validation(message) if message == "feed not found or folder does not belong to feed account")
    );
}

#[test]
fn update_display_settings_persists_inherit_on_and_off_values() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    for (reader_mode, web_preview_mode) in [("on", "off"), ("off", "on"), ("inherit", "inherit")] {
        repo.update_display_settings(&feed.id, reader_mode, web_preview_mode)
            .unwrap();

        let saved_feed = repo.find_by_id(&feed.id).unwrap().unwrap();
        assert_eq!(saved_feed.reader_mode, reader_mode);
        assert_eq!(saved_feed.web_preview_mode, web_preview_mode);
    }
}

#[test]
fn save_rejects_unknown_display_modes() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    feed.reader_mode = "enabled".to_string();

    let error = repo
        .save(&feed)
        .expect_err("repository should reject unknown reader mode");

    assert!(matches!(
        error,
        DomainError::Validation(message) if message == "invalid feed reader mode: enabled"
    ));
}

#[test]
fn update_display_settings_rejects_unknown_modes() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    let error = repo
        .update_display_settings(&feed.id, "inherit", "enabled")
        .expect_err("repository should reject unknown web preview mode");

    assert!(matches!(
        error,
        DomainError::Validation(message) if message == "invalid feed web preview mode: enabled"
    ));
}

#[test]
fn v8_migration_rejects_unknown_display_modes_at_db_boundary() {
    let conn = Connection::open_in_memory().unwrap();
    conn.execute_batch(include_str!("../../../../migrations/V1__initial.sql"))
        .unwrap();
    conn.execute_batch(include_str!(
        "../../../../migrations/V5__feed_display_mode.sql"
    ))
    .unwrap();
    conn.execute_batch(include_str!(
        "../../../../migrations/V7__feed_display_mode_inherit.sql"
    ))
    .unwrap();
    conn.execute_batch(include_str!(
        "../../../../migrations/V8__feed_reader_preview_modes.sql"
    ))
    .unwrap();
    conn.execute(
        "INSERT INTO accounts (id, kind, name) VALUES ('a1', 'Local', 'Test')",
        [],
    )
    .unwrap();

    let error = conn
        .execute(
            "INSERT INTO feeds (id, account_id, title, url, reader_mode, web_preview_mode)
             VALUES ('f1', 'a1', 'Feed', 'https://example.com/rss.xml', 'enabled', 'inherit')",
            [],
        )
        .expect_err("DB CHECK should reject unknown reader mode");

    assert!(
        error.to_string().contains("reader_mode"),
        "unexpected sqlite error: {error}"
    );
}

#[test]
fn update_display_settings_rejects_missing_feed() {
    let db = test_db();
    let repo = SqliteFeedRepository::new(db.writer());

    let error = repo
        .update_display_settings(&FeedId("missing-feed".to_string()), "on", "off")
        .expect_err("missing feed display settings mutation should be rejected");

    let feed_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM feeds", [], |row| row.get(0))
        .unwrap();
    assert_eq!(feed_count, 0);
    assert!(matches!(error, DomainError::Validation(message) if message == "feed not found"));
}

#[test]
fn delete_cascades_feed_retention_matrix_for_starred_read_tag_history() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    let now = chrono::Utc::now().to_rfc3339();
    for i in 1..=3 {
        db.writer()
            .execute(
                "INSERT INTO articles (id, feed_id, title, published_at, fetched_at, is_read, is_starred) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    format!("a{i}"),
                    feed.id.0,
                    format!("Article {i}"),
                    now,
                    now,
                    i % 2,
                    (i + 1) % 2,
                ],
            )
            .unwrap();
    }
    db.writer()
        .execute(
            "INSERT INTO tags (id, name) VALUES ('tag-1', 'Feed Tag')",
            [],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO article_tags (article_id, tag_id) VALUES ('a1', 'tag-1')",
            [],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO article_view_history (account_id, article_id, viewed_at)
             VALUES (?1, 'a1', ?2)",
            params![account_id.0, now],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO feed_http_cache (feed_id, etag, last_modified, last_fetched_at)
             VALUES (?1, 'etag-1', 'Wed, 01 May 2026 00:00:00 GMT', ?2)",
            params![feed.id.0, now],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO sync_state (account_id, scope_key, etag, last_modified)
             VALUES (?1, ?2, '\"etag-1\"', 'Wed, 01 May 2026 00:00:00 GMT')",
            params![
                account_id.0,
                SyncStateScopeKey::local_feed(&feed.id, &feed.url).as_string()
            ],
        )
        .unwrap();

    let article_count: i64 = db
        .reader()
        .query_row(
            "SELECT COUNT(*) FROM articles WHERE feed_id = ?1",
            params![feed.id.0],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(article_count, 3);

    repo.delete(&feed.id).unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();
    assert_eq!(feeds.len(), 0);

    let article_count: i64 = db
        .reader()
        .query_row(
            "SELECT COUNT(*) FROM articles WHERE feed_id = ?1",
            params![feed.id.0],
            |row| row.get(0),
        )
        .unwrap();
    let read_count: i64 = db
        .reader()
        .query_row(
            "SELECT COUNT(*) FROM articles WHERE is_read = 1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let starred_count: i64 = db
        .reader()
        .query_row(
            "SELECT COUNT(*) FROM articles WHERE is_starred = 1",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let article_tag_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM article_tags", [], |row| row.get(0))
        .unwrap();
    let tag_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM tags", [], |row| row.get(0))
        .unwrap();
    let history_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM article_view_history", [], |row| {
            row.get(0)
        })
        .unwrap();
    let http_cache_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM feed_http_cache", [], |row| row.get(0))
        .unwrap();
    let local_feed_sync_state_count: i64 = db
        .reader()
        .query_row(
            "SELECT COUNT(*) FROM sync_state WHERE account_id = ?1 AND scope_key = ?2",
            params![
                account_id.0,
                SyncStateScopeKey::local_feed(&feed.id, &feed.url).as_string()
            ],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(article_count, 0);
    assert_eq!(read_count, 0);
    assert_eq!(starred_count, 0);
    assert_eq!(article_tag_count, 0);
    assert_eq!(tag_count, 1);
    assert_eq!(history_count, 0);
    assert_eq!(http_cache_count, 0);
    assert_eq!(local_feed_sync_state_count, 0);
}

#[test]
fn delete_rejects_missing_feed() {
    let db = test_db();
    let repo = SqliteFeedRepository::new(db.writer());

    let error = repo
        .delete(&FeedId("missing-feed".to_string()))
        .expect_err("missing feed delete should be rejected");

    let feed_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM feeds", [], |row| row.get(0))
        .unwrap();
    assert_eq!(feed_count, 0);
    assert!(matches!(error, DomainError::Validation(message) if message == "feed not found"));
}

#[test]
fn save_updates_existing_feed_without_cascading_articles() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    feed.remote_id = Some("feed/1".to_string());
    repo.save(&feed).unwrap();

    let now = chrono::Utc::now().to_rfc3339();
    db.writer()
        .execute(
            "INSERT INTO articles (id, feed_id, title, published_at, fetched_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params!["a1", feed.id.0, "Article 1", now, now],
        )
        .unwrap();

    feed.title = "Updated Feed".to_string();
    repo.save(&feed).unwrap();

    let article_count: i64 = db
        .reader()
        .query_row(
            "SELECT COUNT(*) FROM articles WHERE feed_id = ?1",
            params![feed.id.0],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(article_count, 1);

    let saved_feed = repo
        .find_by_remote_id(&account_id, "feed/1")
        .unwrap()
        .unwrap();
    assert_eq!(saved_feed.title, "Updated Feed");
}

#[test]
fn save_updates_existing_feed_when_account_and_url_match_updates_remote_folder_and_preserves_local_settings(
) {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let folder_id = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, 'Local Folder', 0)",
            params![folder_id.0, account_id.0],
        )
        .unwrap();

    let existing_feed = Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: Some(folder_id.clone()),
        remote_id: None,
        title: "Original Feed".to_string(),
        url: "http://example.com/rss".to_string(),
        site_url: "http://example.com".to_string(),
        icon: None,
        icon_url: None,
        unread_count: 0,
        reader_mode: "on".to_string(),
        web_preview_mode: "off".to_string(),
        created_at: None,
    };
    repo.save(&existing_feed).unwrap();

    let remote_folder_id = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, 'Remote Folder', 1)",
            params![remote_folder_id.0, account_id.0],
        )
        .unwrap();
    let replacement_feed = Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: Some(remote_folder_id.clone()),
        remote_id: Some("feed/1".to_string()),
        title: "Remote Feed".to_string(),
        url: existing_feed.url.clone(),
        site_url: "https://example.com".to_string(),
        icon: Some(vec![1, 2, 3]),
        icon_url: None,
        unread_count: 12,
        reader_mode: "inherit".to_string(),
        web_preview_mode: "inherit".to_string(),
        created_at: None,
    };

    repo.save(&replacement_feed).unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].id, existing_feed.id);
    assert_eq!(feeds[0].remote_id.as_deref(), Some("feed/1"));
    assert_eq!(feeds[0].title, "Remote Feed");
    assert_eq!(feeds[0].site_url, "https://example.com");
    assert_eq!(feeds[0].icon.as_deref(), Some(&[1, 2, 3][..]));
    assert_eq!(feeds[0].unread_count, 12);
    assert_eq!(feeds[0].folder_id.as_ref(), Some(&remote_folder_id));
    assert_eq!(feeds[0].reader_mode, "on");
    assert_eq!(feeds[0].web_preview_mode, "off");
}

#[test]
fn save_primary_key_conflict_does_not_move_feed_to_incoming_account() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let other_account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let existing_feed = make_feed(&account_id, "Original Feed", "http://example.com/rss");
    repo.save(&existing_feed).unwrap();

    let incoming_feed = Feed {
        id: existing_feed.id.clone(),
        account_id: other_account_id.clone(),
        folder_id: None,
        remote_id: Some("other-remote".to_string()),
        title: "Incoming Feed".to_string(),
        url: "https://other.example/rss".to_string(),
        site_url: "https://other.example".to_string(),
        icon: Some(vec![1, 2, 3]),
        icon_url: None,
        unread_count: 3,
        reader_mode: "off".to_string(),
        web_preview_mode: "on".to_string(),
        created_at: None,
    };

    repo.save(&incoming_feed).unwrap();

    let original_account_feeds = repo.find_by_account(&account_id).unwrap();
    let other_account_feeds = repo.find_by_account(&other_account_id).unwrap();

    assert_eq!(original_account_feeds.len(), 1);
    assert_eq!(other_account_feeds.len(), 0);
    assert_eq!(original_account_feeds[0].id, existing_feed.id);
    assert_eq!(original_account_feeds[0].account_id, account_id);
    assert_eq!(
        original_account_feeds[0].remote_id.as_deref(),
        Some("other-remote")
    );
    assert_eq!(original_account_feeds[0].url, "https://other.example/rss");
}

#[test]
fn save_rejects_account_url_upsert_when_incoming_folder_belongs_to_another_account() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let other_account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let folder_id = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, 'Local Folder', 0)",
            params![folder_id.0, account_id.0],
        )
        .unwrap();

    let existing_feed = Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: Some(folder_id.clone()),
        remote_id: None,
        title: "Original Feed".to_string(),
        url: "http://example.com/rss".to_string(),
        site_url: "http://example.com".to_string(),
        icon: None,
        icon_url: None,
        unread_count: 0,
        reader_mode: "on".to_string(),
        web_preview_mode: "off".to_string(),
        created_at: None,
    };
    repo.save(&existing_feed).unwrap();

    let other_folder_id = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, 'Other Folder', 0)",
            params![other_folder_id.0, other_account_id.0],
        )
        .unwrap();
    let conflicting_feed = Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: Some(other_folder_id),
        remote_id: Some("feed/remote".to_string()),
        title: "Remote Feed".to_string(),
        url: existing_feed.url.clone(),
        site_url: "https://example.com".to_string(),
        icon: None,
        icon_url: None,
        unread_count: 3,
        reader_mode: "inherit".to_string(),
        web_preview_mode: "inherit".to_string(),
        created_at: None,
    };

    let error = repo
        .save(&conflicting_feed)
        .expect_err("upsert should reject folders owned by another account");

    let feeds = repo.find_by_account(&account_id).unwrap();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].id, existing_feed.id);
    assert_eq!(feeds[0].folder_id.as_ref(), Some(&folder_id));
    assert_eq!(feeds[0].remote_id, None);
    assert!(
        matches!(error, DomainError::Validation(message) if message == "feed folder does not belong to feed account")
    );
}

#[test]
fn save_duplicate_account_url_preserves_existing_id_and_local_display_modes() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let existing_feed = Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: None,
        remote_id: None,
        title: "Original Feed".to_string(),
        url: "http://example.com/rss".to_string(),
        site_url: "http://example.com".to_string(),
        icon: None,
        icon_url: None,
        unread_count: 7,
        reader_mode: "inherit".to_string(),
        web_preview_mode: "inherit".to_string(),
        created_at: None,
    };
    repo.save(&existing_feed).unwrap();

    let incoming_feed = Feed {
        id: FeedId::new(),
        account_id: account_id.clone(),
        folder_id: None,
        remote_id: Some("feed/remote".to_string()),
        title: "Updated Feed".to_string(),
        url: existing_feed.url.clone(),
        site_url: "https://example.com/articles".to_string(),
        icon: Some(vec![9, 8, 7]),
        icon_url: None,
        unread_count: 0,
        reader_mode: "off".to_string(),
        web_preview_mode: "on".to_string(),
        created_at: None,
    };

    repo.save(&incoming_feed).unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();
    assert_eq!(feeds.len(), 1);
    let saved_feed = &feeds[0];

    assert_eq!(saved_feed.id, existing_feed.id);
    assert_ne!(saved_feed.id, incoming_feed.id);
    assert_eq!(saved_feed.title, "Updated Feed");
    assert_eq!(saved_feed.site_url, "https://example.com/articles");
    assert_eq!(saved_feed.icon.as_deref(), Some(&[9, 8, 7][..]));
    assert_eq!(saved_feed.reader_mode, "inherit");
    assert_eq!(saved_feed.web_preview_mode, "inherit");
}

#[test]
fn save_duplicate_account_remote_id_preserves_user_display_metadata_and_updates_remote_url() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut existing_feed = make_feed(&account_id, "Original Feed", "https://old.example/rss");
    existing_feed.remote_id = Some("feed/remote".to_string());
    existing_feed.site_url = "https://old.example".to_string();
    existing_feed.unread_count = 4;
    existing_feed.reader_mode = "on".to_string();
    existing_feed.web_preview_mode = "off".to_string();
    repo.save(&existing_feed).unwrap();

    let mut incoming_feed = make_feed(&account_id, "Updated Feed", "https://new.example/rss");
    incoming_feed.remote_id = existing_feed.remote_id.clone();
    incoming_feed.site_url = "https://new.example".to_string();
    incoming_feed.icon = Some(vec![4, 5, 6]);
    incoming_feed.unread_count = 9;

    repo.save(&incoming_feed).unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();
    assert_eq!(feeds.len(), 1);
    let saved_feed = &feeds[0];

    assert_eq!(saved_feed.id, existing_feed.id);
    assert_ne!(saved_feed.id, incoming_feed.id);
    assert_eq!(saved_feed.remote_id.as_deref(), Some("feed/remote"));
    assert_eq!(saved_feed.url, "https://new.example/rss");
    assert_eq!(saved_feed.title, "Original Feed");
    assert_eq!(saved_feed.site_url, "https://old.example");
    assert_eq!(saved_feed.icon.as_deref(), Some(&[4, 5, 6][..]));
    assert_eq!(saved_feed.unread_count, 9);
    assert_eq!(saved_feed.reader_mode, "on");
    assert_eq!(saved_feed.web_preview_mode, "off");
}

#[test]
fn save_prefers_account_url_conflict_over_remote_id_conflict() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut url_match = make_feed(&account_id, "URL Match", "https://example.com/rss");
    url_match.remote_id = Some("feed/url-match".to_string());
    url_match.reader_mode = "on".to_string();
    url_match.web_preview_mode = "off".to_string();
    repo.save(&url_match).unwrap();

    let mut remote_match = make_feed(&account_id, "Remote Match", "https://remote.example/rss");
    remote_match.remote_id = Some("feed/remote-match".to_string());
    repo.save(&remote_match).unwrap();

    let mut incoming = make_feed(&account_id, "Incoming", &url_match.url);
    incoming.remote_id = remote_match.remote_id.clone();
    incoming.site_url = "https://example.com/articles".to_string();
    incoming.icon = Some(vec![1, 2, 3]);
    incoming.unread_count = 12;

    repo.save(&incoming).unwrap();

    let saved_url_match = repo.find_by_id(&url_match.id).unwrap().unwrap();
    let saved_remote_match = repo.find_by_id(&remote_match.id).unwrap().unwrap();
    let feeds = repo.find_by_account(&account_id).unwrap();

    assert_eq!(feeds.len(), 2);
    assert_eq!(saved_url_match.id, url_match.id);
    assert_eq!(saved_url_match.remote_id, url_match.remote_id);
    assert_eq!(saved_url_match.title, "Incoming");
    assert_eq!(saved_url_match.site_url, "https://example.com/articles");
    assert_eq!(saved_url_match.icon.as_deref(), Some(&[1, 2, 3][..]));
    assert_eq!(saved_url_match.unread_count, 12);
    assert_eq!(saved_url_match.reader_mode, "on");
    assert_eq!(saved_url_match.web_preview_mode, "off");
    assert_eq!(
        saved_remote_match.remote_id.as_deref(),
        Some("feed/remote-match")
    );
    assert_eq!(saved_remote_match.url, "https://remote.example/rss");
}

#[test]
fn rename_updates_title() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Old Title", "http://f.com/rss");
    repo.save(&feed).unwrap();

    repo.rename(&feed.id, "New Title").unwrap();

    let feeds = repo.find_by_account(&account_id).unwrap();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].title, "New Title");
}

#[test]
fn rename_rejects_missing_feed() {
    let db = test_db();
    let repo = SqliteFeedRepository::new(db.writer());

    let error = repo
        .rename(&FeedId("missing-feed".to_string()), "New Title")
        .expect_err("missing feed rename should be rejected");

    let feed_count: i64 = db
        .reader()
        .query_row("SELECT COUNT(*) FROM feeds", [], |row| row.get(0))
        .unwrap();
    assert_eq!(feed_count, 0);
    assert!(matches!(error, DomainError::Validation(message) if message == "feed not found"));
}

fn feed_tombstone_count(db: &DbManager, url: &str) -> i64 {
    db.reader()
        .query_row(
            "SELECT COUNT(*) FROM local_sync_tombstones WHERE kind = 'feed' AND key = ?1",
            params![url],
            |row| row.get(0),
        )
        .unwrap()
}

#[test]
fn discard_failed_subscription_removes_the_feed_without_an_unsubscribe_tombstone() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    repo.discard_failed_subscription(&feed.id).unwrap();

    assert!(repo.find_by_id(&feed.id).unwrap().is_none());
    assert_eq!(
        feed_tombstone_count(&db, "http://f.com/rss"),
        0,
        "a subscription that never completed must not block later imports of the URL"
    );
}

#[test]
fn delete_records_an_unsubscribe_tombstone() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();

    repo.delete(&feed.id).unwrap();

    assert_eq!(feed_tombstone_count(&db, "http://f.com/rss"), 1);
}

fn feed_tombstone_removed_at(db: &DbManager, url: &str) -> Option<String> {
    db.reader()
        .query_row(
            "SELECT removed_at FROM local_sync_tombstones WHERE kind = 'feed' AND key = ?1",
            params![url],
            |row| row.get(0),
        )
        .optional()
        .unwrap()
}

#[test]
fn discard_failed_subscription_keeps_the_tombstone_of_an_earlier_unsubscribe() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let first = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&first).unwrap();
    repo.delete(&first.id).unwrap();
    db.writer()
        .execute(
            "UPDATE local_sync_tombstones SET removed_at = '2026-01-01T00:00:00.000Z'
             WHERE kind = 'feed' AND key = 'http://f.com/rss'",
            [],
        )
        .unwrap();

    let resubscribed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&resubscribed).unwrap();
    repo.discard_failed_subscription(&resubscribed.id).unwrap();

    assert_eq!(
        feed_tombstone_removed_at(&db, "http://f.com/rss").as_deref(),
        Some("2026-01-01T00:00:00.000Z"),
        "rolling back a failed resubscribe must leave the earlier unsubscribe as it was"
    );
}

#[test]
fn changing_a_feed_url_tombstones_the_old_url_and_stamps_the_feed() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let mut feed = make_feed(&account_id, "Feed", "http://f.com/rss");
    repo.save(&feed).unwrap();
    db.writer()
        .execute(
            "UPDATE feeds SET changed_at = '2000-01-01T00:00:00.000Z'",
            [],
        )
        .unwrap();

    feed.url = "http://f.com/atom".to_string();
    repo.save(&feed).unwrap();

    assert!(feed_tombstone_removed_at(&db, "http://f.com/rss").is_some());
    let changed_at: String = db
        .reader()
        .query_row(
            "SELECT changed_at FROM feeds WHERE id = ?1",
            params![feed.id.0],
            |row| row.get(0),
        )
        .unwrap();
    assert!(
        changed_at.as_str() > "2000-01-01T00:00:00.000Z",
        "a changed URL changes the sync identity, so the change time must move: {changed_at}"
    );
}

const FIXED_CREATED_AT: &str = "2020-01-01T00:00:00.000Z";

fn stored_created_at(db: &DbManager, feed_id: &FeedId) -> Option<String> {
    db.writer()
        .query_row(
            "SELECT created_at FROM feeds WHERE id = ?1",
            params![feed_id.0],
            |row| row.get(0),
        )
        .unwrap()
}

#[test]
fn save_stamps_created_at_for_new_feed() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Rust Blog", "http://rust.com/feed");
    repo.save(&feed).unwrap();

    let stored = repo.find_by_id(&feed.id).unwrap().unwrap();
    let created_at = stored
        .created_at
        .expect("a newly saved feed should carry the database-assigned creation time");
    assert!(
        chrono::DateTime::parse_from_rfc3339(&created_at).is_ok(),
        "created_at should be RFC 3339: {created_at}"
    );
}

#[test]
fn save_keeps_created_at_when_feed_is_updated_by_id_or_by_url() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Rust Blog", "http://rust.com/feed");
    repo.save(&feed).unwrap();
    db.writer()
        .execute(
            "UPDATE feeds SET created_at = ?1 WHERE id = ?2",
            params![FIXED_CREATED_AT, feed.id.0],
        )
        .unwrap();

    let renamed = Feed {
        title: "Renamed".to_string(),
        ..feed.clone()
    };
    repo.save(&renamed).unwrap();
    assert_eq!(
        stored_created_at(&db, &feed.id).as_deref(),
        Some(FIXED_CREATED_AT),
        "conflict on id must not restamp the feed"
    );

    let same_url_other_id = Feed {
        id: FeedId::new(),
        title: "Same URL".to_string(),
        ..feed.clone()
    };
    repo.save(&same_url_other_id).unwrap();
    assert_eq!(
        stored_created_at(&db, &feed.id).as_deref(),
        Some(FIXED_CREATED_AT),
        "conflict on (account, url) must not restamp the feed"
    );
}

#[test]
fn find_by_account_returns_created_at_with_and_without_mute_keywords() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let feed = make_feed(&account_id, "Rust Blog", "http://rust.com/feed");
    repo.save(&feed).unwrap();
    db.writer()
        .execute(
            "UPDATE feeds SET created_at = ?1 WHERE id = ?2",
            params![FIXED_CREATED_AT, feed.id.0],
        )
        .unwrap();

    let without_mutes = repo.find_by_account(&account_id).unwrap();
    assert_eq!(
        without_mutes[0].created_at.as_deref(),
        Some(FIXED_CREATED_AT)
    );

    db.writer()
        .execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at) VALUES (?1, ?2, ?3, datetime('now'), datetime('now'))",
            params![uuid::Uuid::new_v4().to_string(), "anything", "title"],
        )
        .unwrap();
    let with_mutes = repo.find_by_account(&account_id).unwrap();
    assert_eq!(with_mutes[0].created_at.as_deref(), Some(FIXED_CREATED_AT));
}

fn approval_row(db: &DbManager, feed_id: &FeedId) -> (String, String, Option<String>) {
    db.reader()
        .query_row(
            "SELECT source_kind, source_provenance, public_site_domain FROM feeds WHERE id = ?1",
            params![feed_id.0],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap()
}

#[test]
fn site_domain_approval_survives_title_change_and_resync_but_revokes_on_url_or_candidate_change() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let mut feed = make_feed(&account_id, "Original", "https://example.com/feed.xml");
    feed.site_url = "https://Example.COM./".to_string();
    repo.save(&feed).unwrap();

    let approved = repo
        .set_site_domain_approval(&feed.id, true, Some("example.com"))
        .unwrap()
        .unwrap();
    assert_eq!(approved.candidate_domain().as_deref(), Some("example.com"));
    assert_eq!(
        approved.effective(),
        (
            crate::domain::site_domain::SourceKind::Publisher,
            Some("example.com".to_string())
        )
    );

    repo.rename(&feed.id, "Renamed").unwrap();
    assert_eq!(
        approval_row(&db, &feed.id),
        (
            "publisher".to_string(),
            "user_confirmed".to_string(),
            Some("example.com".to_string())
        )
    );

    let mut resynced = feed.clone();
    resynced.title = "Renamed by sync".to_string();
    repo.save(&resynced).unwrap();
    assert_eq!(
        approval_row(&db, &feed.id),
        (
            "publisher".to_string(),
            "user_confirmed".to_string(),
            Some("example.com".to_string())
        ),
        "a normal re-sync with the same url and site candidate keeps approval"
    );

    let mut changed_candidate = resynced.clone();
    changed_candidate.site_url = "https://other.example.org/".to_string();
    repo.save(&changed_candidate).unwrap();
    assert_eq!(
        approval_row(&db, &feed.id),
        ("unknown".to_string(), "unknown".to_string(), None),
        "a changed site candidate must revoke publication"
    );

    repo.set_site_domain_approval(&feed.id, true, Some("other.example.org"))
        .unwrap();
    repo.update_url(&feed.id, "https://example.com/new-feed.xml")
        .unwrap();
    assert_eq!(
        approval_row(&db, &feed.id),
        ("unknown".to_string(), "unknown".to_string(), None),
        "changing the subscription url must revoke approval"
    );
}

#[test]
fn site_domain_approval_rejects_transform_and_unpublishable_hosts_and_can_be_revoked() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut transform = make_feed(&account_id, "Transform", "http://manga-feeds/feed.xml");
    transform.site_url = "https://example.com".to_string();
    repo.save(&transform).unwrap();
    assert!(repo
        .set_site_domain_approval(&transform.id, true, Some("example.com"))
        .is_err());

    let mut trailing_dot_transform =
        make_feed(&account_id, "Transform dot", "http://manga-feeds./feed.xml");
    trailing_dot_transform.site_url = "https://example.com".to_string();
    repo.save(&trailing_dot_transform).unwrap();
    assert!(
        repo.set_site_domain_approval(&trailing_dot_transform.id, true, Some("example.com"))
            .is_err(),
        "a transform host with a trailing dot must not bypass approval rejection"
    );

    for site_url in [
        "",
        "https://localhost/",
        "https://192.0.2.10/",
        "https://user:pass@example.com/",
        "https://singlelabel/",
        "https://internal.corp/",
    ] {
        let mut feed = make_feed(&account_id, "Feed", "https://example.com/feed.xml");
        feed.id = FeedId::new();
        feed.url = format!("https://example.com/feed-{}.xml", feed.id.0);
        feed.site_url = site_url.to_string();
        repo.save(&feed).unwrap();
        assert!(
            repo.set_site_domain_approval(&feed.id, true, Some("example.com"))
                .is_err(),
            "approval should be rejected for {site_url}"
        );
    }

    let mut feed = make_feed(&account_id, "Valid", "https://valid.example.com/feed.xml");
    feed.site_url = "https://valid.example.com".to_string();
    repo.save(&feed).unwrap();
    let approved = repo
        .set_site_domain_approval(&feed.id, true, Some("valid.example.com"))
        .unwrap()
        .unwrap();
    assert_eq!(
        approved.candidate_domain().as_deref(),
        Some("valid.example.com")
    );
    let revoked = repo
        .set_site_domain_approval(&feed.id, false, None)
        .unwrap()
        .unwrap();
    assert_eq!(
        revoked.effective(),
        (crate::domain::site_domain::SourceKind::Unknown, None)
    );
    assert_eq!(
        approval_row(&db, &feed.id),
        ("unknown".to_string(), "unknown".to_string(), None)
    );
}

#[test]
fn site_domain_approval_rejects_stale_or_missing_candidate_and_still_allows_revoke() {
    let db = test_db();
    let account_id = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());
    let mut feed = make_feed(&account_id, "Feed", "https://example.com/feed.xml");
    feed.site_url = "https://example.com".to_string();
    repo.save(&feed).unwrap();

    for expected in [Some("other.example.com"), None] {
        assert!(
            repo.set_site_domain_approval(&feed.id, true, expected)
                .is_err(),
            "approval must match the displayed candidate {expected:?}"
        );
        assert_eq!(
            approval_row(&db, &feed.id),
            ("unknown".to_string(), "unknown".to_string(), None)
        );
    }

    repo.set_site_domain_approval(&feed.id, true, Some("example.com"))
        .unwrap();

    let mut changed = feed.clone();
    changed.site_url = "https://new.example.org".to_string();
    repo.save(&changed).unwrap();
    assert!(
        repo.set_site_domain_approval(&feed.id, true, Some("example.com"))
            .is_err(),
        "a candidate displayed before the site url changed must not be approved"
    );
    assert_eq!(
        approval_row(&db, &feed.id),
        ("unknown".to_string(), "unknown".to_string(), None)
    );

    repo.set_site_domain_approval(&feed.id, true, Some("new.example.org"))
        .unwrap();
    let revoked = repo
        .set_site_domain_approval(&feed.id, false, None)
        .unwrap()
        .unwrap();
    assert_eq!(
        revoked.effective(),
        (crate::domain::site_domain::SourceKind::Unknown, None)
    );
}

#[test]
fn site_domain_approval_is_scoped_per_feed_and_never_inherited_by_recreated_or_other_account_feeds()
{
    let db = test_db();
    let account_a = insert_test_account(&db);
    let account_b = insert_test_account(&db);
    let repo = SqliteFeedRepository::new(db.writer());

    let mut feed_a = make_feed(&account_a, "A", "https://example.com/feed.xml");
    feed_a.site_url = "https://example.com".to_string();
    repo.save(&feed_a).unwrap();
    repo.set_site_domain_approval(&feed_a.id, true, Some("example.com"))
        .unwrap();

    let mut feed_b = make_feed(&account_b, "B", "https://example.com/feed.xml");
    feed_b.site_url = "https://example.com".to_string();
    repo.save(&feed_b).unwrap();
    assert_eq!(
        approval_row(&db, &feed_b.id),
        ("unknown".to_string(), "unknown".to_string(), None),
        "another account's feed with the same url must not inherit approval"
    );
    let mut resynced_b = feed_b.clone();
    resynced_b.title = "B updated".to_string();
    repo.save(&resynced_b).unwrap();
    assert_eq!(
        approval_row(&db, &feed_b.id),
        ("unknown".to_string(), "unknown".to_string(), None),
        "saving another account's feed must not pick up another account's approval"
    );
    assert_eq!(
        approval_row(&db, &feed_a.id),
        (
            "publisher".to_string(),
            "user_confirmed".to_string(),
            Some("example.com".to_string())
        )
    );

    repo.delete(&feed_a.id).unwrap();
    let mut recreated = make_feed(&account_a, "A recreated", "https://example.com/feed.xml");
    recreated.site_url = "https://example.com".to_string();
    repo.save(&recreated).unwrap();
    assert_eq!(
        approval_row(&db, &recreated.id),
        ("unknown".to_string(), "unknown".to_string(), None),
        "recreating a subscription must not restore a previous approval"
    );
}
