use super::*;
use crate::domain::types::{AccountId, ArticleId, FeedId};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_article::SqliteArticleRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::test_fixtures::{
    assert_mute_matches_and_unread_counts, AccountFixture, FeedFixture,
};
use crate::repository::article::{
    ArticleListRepository, ArticleMaintenanceRepository, ArticleMutationRepository,
};
use crate::repository::feed::FeedRepository;

fn sqlite_feed_module_source() -> String {
    [
        include_str!("../sqlite_feed/mod.rs"),
        include_str!("../sqlite_feed/mapping.rs"),
        include_str!("../sqlite_feed/tests.rs"),
        include_str!("../sqlite_feed/unread.rs"),
    ]
    .join("\n")
}

fn sqlite_article_module_source() -> String {
    [
        include_str!("../sqlite_article/mod.rs"),
        include_str!("../sqlite_article/diagnostics.rs"),
        include_str!("../sqlite_article/list.rs"),
        include_str!("../sqlite_article/read.rs"),
        include_str!("../sqlite_article/search.rs"),
        include_str!("../sqlite_article/history.rs"),
        include_str!("../sqlite_article/maintenance.rs"),
        include_str!("../sqlite_article/mutation.rs"),
        include_str!("../sqlite_article/remote_state.rs"),
        include_str!("../sqlite_article/tests/mod.rs"),
        include_str!("../sqlite_article/tests/list.rs"),
        include_str!("../sqlite_article/tests/read.rs"),
        include_str!("../sqlite_article/tests/unread.rs"),
        include_str!("../sqlite_article/tests/history.rs"),
        include_str!("../sqlite_article/tests/mutation.rs"),
        include_str!("../sqlite_article/tests/maintenance.rs"),
        include_str!("../sqlite_article/tests/remote_state.rs"),
        include_str!("../sqlite_article/tests/search.rs"),
        include_str!("../sqlite_article/tests/search_scope.rs"),
        include_str!("../sqlite_article/tests/orphaned.rs"),
    ]
    .join("\n")
}

fn test_db() -> DbManager {
    DbManager::new_in_memory().unwrap()
}

#[test]
fn precomputed_matches_equal_on_demand_matching_across_accounts_and_article_states() {
    let db = test_db();
    let conn = db.writer();
    let rule_repo = SqliteMuteKeywordRepository::new(conn);
    for (keyword, scope) in [
        ("spoiler", MuteKeywordScope::Title),
        ("Spoiler", MuteKeywordScope::Body),
        ("Äpfel", MuteKeywordScope::TitleAndBody),
        ("100%_", MuteKeywordScope::TitleAndBody),
    ] {
        rule_repo.create(keyword, scope).unwrap();
    }
    let article_repo = SqliteArticleRepository::new(conn);
    let feed_repo = SqliteFeedRepository::new(conn);
    let visible = [
        ("SPOILER", "ordinary", None, false, true),
        ("ordinary", "SpOiLeR", None, false, true),
        ("ordinary", "   ", Some("spoiler"), false, true),
        ("ordinary", "ordinary", Some("spoiler"), true, false),
        ("äpfel", "ordinary", None, false, false),
        ("ÄPFEL", "ordinary", None, true, true),
        ("100XY", "100%_", None, false, true),
        ("100XY", "\t", None, true, false),
    ];
    for id in ["account-a", "account-b"] {
        let account = AccountFixture::local(id);
        account.insert(conn);
        let feed = FeedFixture::new(&account.id, format!("feed-{id}"));
        feed.insert(conn);
        for (index, (title, body, summary, read, _)) in visible.iter().enumerate() {
            conn.execute(
                "INSERT INTO articles
                    (id, feed_id, title, content_text, summary, is_read, is_starred, published_at, fetched_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, datetime('now'), datetime('now'))",
                params![format!("{id}-{index}"), feed.id.0, title, body, summary, read],
            )
            .unwrap();
        }

        let expected_unread = visible.iter().filter(|row| !row.3 && !row.4).count() as i32;
        let expected_starred = visible.iter().filter(|row| !row.4).count() as i32;
        assert_eq!(
            feed_repo.find_by_account(&account.id).unwrap()[0].unread_count,
            expected_unread
        );
        assert_eq!(
            article_repo.count_starred_by_account(&account.id).unwrap(),
            expected_starred
        );
        assert_eq!(
            feed_repo.recalculate_unread_count(&feed.id).unwrap(),
            expected_unread
        );
        feed_repo
            .recalculate_unread_counts(&[feed.id.clone()])
            .unwrap();
        assert_eq!(
            feed_repo
                .find_by_id(&feed.id)
                .unwrap()
                .unwrap()
                .unread_count,
            expected_unread
        );
    }

    assert_mute_matches_and_unread_counts(db.reader());
}

#[test]
fn precomputed_matches_follow_article_upsert_content_repair_id_change_and_cascade() {
    let db = test_db();
    let conn = db.writer();
    let account = AccountFixture::local("account");
    account.insert(conn);
    let feed = FeedFixture::new(&account.id, "feed");
    feed.insert(conn);
    let mute_repo = SqliteMuteKeywordRepository::new(conn);
    mute_repo
        .create("spoiler", MuteKeywordScope::TitleAndBody)
        .unwrap();
    let article_repo = SqliteArticleRepository::new(conn);
    let mut article = article_fixture("SPOILER", "<p>Ordinary</p>", None, None);
    article.feed_id = feed.id.clone();
    let assert_count = |expected| {
        assert_eq!(
            article_repo.count_unread_by_account(&account.id).unwrap(),
            expected
        );
        assert_mute_matches_and_unread_counts(conn);
    };

    article_repo.upsert(std::slice::from_ref(&article)).unwrap();
    assert_count(0);
    article.title = "Ordinary".to_string();
    article_repo.upsert(std::slice::from_ref(&article)).unwrap();
    assert_count(1);
    article.summary = Some("news spoiler".to_string());
    article.content_sanitized.clear();
    article_repo.upsert(std::slice::from_ref(&article)).unwrap();
    assert_count(0);
    article_repo
        .update_sanitized(&article.id, "<p>Ordinary</p>", 1)
        .unwrap();
    assert_count(1);
    article_repo
        .update_sanitized(&article.id, "<p>spoiler</p>", 1)
        .unwrap();
    assert_count(0);

    let new_id = ArticleId("remapped-id".into());
    let tx = conn.unchecked_transaction().unwrap();
    crate::infra::db::sqlite_article::reassign_ids_in_transaction(&tx, &[(article.id, new_id)])
        .unwrap();
    tx.commit().unwrap();
    assert_count(0);

    SqliteFeedRepository::new(conn).delete(&feed.id).unwrap();
    assert_count(0);
    article.feed_id = feed.id.clone();
    article.id = ArticleId("remapped-id".into());
    article.summary = None;
    feed.insert(conn);
    article_repo.upsert(&[article]).unwrap();
    assert_count(1);
}

#[test]
fn replacing_keyword_text_preserves_matches_from_other_rules() {
    let db = test_db();
    let conn = db.writer();
    let account = AccountFixture::local("account");
    account.insert(conn);
    let feed = FeedFixture::new(&account.id, "feed");
    feed.insert(conn);
    let article_repo = SqliteArticleRepository::new(conn);
    for (id, title) in [
        ("old", "spoiler"),
        ("overlap", "spoiler rumor"),
        ("new", "campaign"),
    ] {
        let mut article = article_fixture(title, "", None, None);
        article.id = ArticleId(id.into());
        article.feed_id = feed.id.clone();
        article_repo.upsert(&[article]).unwrap();
    }
    let rule_repo = SqliteMuteKeywordRepository::new(conn);
    let rule = rule_repo
        .create("spoiler", MuteKeywordScope::Title)
        .unwrap();
    let overlapping = rule_repo.create("rumor", MuteKeywordScope::Title).unwrap();
    assert_mute_matches_and_unread_counts(conn);

    conn.execute(
        "UPDATE mute_keywords SET keyword = 'campaign' WHERE id = ?1",
        [&rule.id],
    )
    .unwrap();
    assert_mute_matches_and_unread_counts(conn);
    rule_repo.delete(&overlapping.id).unwrap();
    assert_mute_matches_and_unread_counts(conn);
    rule_repo.delete(&rule.id).unwrap();
    assert_mute_matches_and_unread_counts(conn);
    assert_eq!(
        article_repo.count_unread_by_account(&account.id).unwrap(),
        3
    );
}

fn assert_utc_rfc3339(value: &str) {
    let parsed = chrono::DateTime::parse_from_rfc3339(value).unwrap();
    assert_eq!(parsed.offset().local_minus_utc(), 0);
}

fn article_fixture(
    title: &str,
    content_sanitized: &str,
    summary: Option<&str>,
    _content_text: Option<&str>,
) -> Article {
    Article {
        id: ArticleId("art-1".to_string()),
        feed_id: FeedId("feed-1".to_string()),
        remote_id: None,
        title: title.to_string(),
        content_raw: "".to_string(),
        content_sanitized: content_sanitized.to_string(),
        sanitizer_version: 1,
        summary: summary.map(str::to_string),
        url: None,
        author: None,
        published_at: Utc::now(),
        thumbnail: None,
        is_read: false,
        is_starred: false,
        fetched_at: Utc::now(),
    }
}

fn sql_matches_article(
    db: &DbManager,
    article: &Article,
    content_text: Option<&str>,
    rule: &MuteKeyword,
) -> bool {
    let content_text = content_text.unwrap_or("").to_string();
    let summary = article.summary.clone();
    db.writer()
        .execute(
            "INSERT INTO accounts (id, kind, name) VALUES (?1, 'Local', 'Test')",
            params![AccountId("acc-1".to_string()).0],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO feeds (id, account_id, title, url, site_url)
             VALUES (?1, 'acc-1', 'Feed', 'https://example.com/rss', 'https://example.com')",
            params![article.feed_id.0],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO articles (id, feed_id, remote_id, title, content_raw, content_sanitized, content_text, sanitizer_version, summary, url, author, published_at, thumbnail, is_read, is_starred, fetched_at)
             VALUES (?1, ?2, NULL, ?3, '', ?4, ?5, 1, ?6, NULL, NULL, datetime('now'), NULL, 0, 0, datetime('now'))",
            params![
                article.id.0,
                article.feed_id.0,
                article.title,
                article.content_sanitized,
                content_text,
                summary,
            ],
        )
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
             VALUES (?1, ?2, ?3, datetime('now'), datetime('now'))",
            params![rule.id, rule.keyword, rule.scope.as_str()],
        )
        .unwrap();

    let match_clause = build_mute_keyword_match_clause(
        "a.title",
        "CASE WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '') ELSE a.content_text END",
    );
    let sql = format!("SELECT EXISTS(SELECT 1 FROM articles a WHERE a.id = ?1 AND {match_clause})");
    db.reader()
        .query_row(&sql, params![article.id.0], |row| row.get::<_, bool>(0))
        .unwrap()
}

#[test]
fn create_and_list_mute_keywords() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let created = repo
        .create("Kindle Unlimited", MuteKeywordScope::TitleAndBody)
        .unwrap();
    let rules = repo.find_all().unwrap();

    assert_eq!(rules.len(), 1);
    assert_eq!(rules[0], created);
}

#[test]
fn create_persists_timestamps_as_utc_rfc3339() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let created = repo.create("UTC only", MuteKeywordScope::Title).unwrap();

    assert_utc_rfc3339(&created.created_at);
    assert_utc_rfc3339(&created.updated_at);
    let (created_at, updated_at): (String, String) = db
        .reader()
        .query_row(
            "SELECT created_at, updated_at FROM mute_keywords WHERE id = ?1",
            params![created.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(created_at, created.created_at);
    assert_eq!(updated_at, created.updated_at);
    assert_utc_rfc3339(&created_at);
    assert_utc_rfc3339(&updated_at);
}

#[test]
fn sql_clause_builder_accepts_only_repository_owned_literal_expressions() {
    let allowed_pairs = [
        (
            "title",
            "CASE WHEN trim(coalesce(content_text, '')) = '' THEN coalesce(summary, '') ELSE content_text END",
        ),
        (
            "a.title",
            "CASE WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '') ELSE a.content_text END",
        ),
        (
            "articles.title",
            "CASE WHEN trim(coalesce(articles.content_text, '')) = '' THEN coalesce(articles.summary, '') ELSE articles.content_text END",
        ),
    ];

    for (title_expr, body_expr) in allowed_pairs {
        let match_clause = build_mute_keyword_match_clause(title_expr, body_expr);
        let exclusion_clause = build_mute_keyword_exclusion_clause(title_expr, body_expr);

        assert!(match_clause.contains(title_expr));
        assert!(match_clause.contains(body_expr));
        assert!(exclusion_clause.starts_with("NOT EXISTS"));
    }
}

#[test]
fn sql_clause_builder_callers_are_limited_to_repository_sql_surfaces() {
    let sqlite_feed_source = sqlite_feed_module_source();
    let sqlite_article_source = sqlite_article_module_source();
    let caller_inventory = [
        ("sqlite_article.rs", sqlite_article_source.as_str(), 14),
        ("sqlite_tag.rs", include_str!("../sqlite_tag.rs"), 2),
        ("sqlite_feed.rs", sqlite_feed_source.as_str(), 0),
    ];

    for (owner, source, expected_exclusion_calls) in caller_inventory {
        assert_eq!(
            source
                .matches("build_mute_keyword_exclusion_clause(")
                .count(),
            expected_exclusion_calls,
            "{owner} mute keyword exclusion caller inventory changed; verify expressions are repository-owned literals before updating this contract"
        );
    }

    assert_eq!(
        sqlite_article_source
            .matches("build_mute_keyword_match_clause(")
            .count(),
        0,
        "auto-read should use the precomputed mute matches"
    );
    assert_eq!(
        include_str!("../sqlite_tag.rs")
            .matches("build_mute_keyword_match_clause(")
            .count(),
        0,
        "sqlite_tag.rs should only use the exclusion clause wrapper"
    );
    assert_eq!(
        sqlite_feed_source
            .matches("build_mute_keyword_match_clause(")
            .count(),
        0,
        "sqlite_feed.rs should only use the exclusion clause wrapper"
    );
}

#[test]
#[should_panic(expected = "repository-owned literal")]
fn sql_clause_builder_rejects_malformed_expression_input() {
    let _ = build_mute_keyword_match_clause(
        "a.title) OR 1 = 1 --",
        "CASE WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '') ELSE a.content_text END",
    );
}

#[test]
#[should_panic(expected = "repository-owned literal")]
fn sql_clause_builder_rejects_malformed_body_expression_input() {
    let _ = build_mute_keyword_match_clause(
        "a.title",
        "CASE WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '') ELSE a.content_text END) OR 1 = 1 --",
    );
}

#[test]
fn find_all_returns_error_for_unknown_stored_scope() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    db.writer()
        .execute("PRAGMA ignore_check_constraints = ON", [])
        .unwrap();
    db.writer()
        .execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                "mute-invalid-scope",
                "Kindle Unlimited",
                "title_body",
                Utc::now().to_rfc3339(),
                Utc::now().to_rfc3339()
            ],
        )
        .unwrap();

    let error = repo.find_all().unwrap_err();

    assert!(matches!(error, DomainError::Persistence(_)));
    assert!(error.to_string().contains("Unknown mute keyword scope"));
}

#[test]
fn create_trims_keyword_and_rejects_same_scope_duplicates_ignoring_ascii_case() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let created = repo
        .create(" Kindle Unlimited ", MuteKeywordScope::Title)
        .unwrap();
    assert_eq!(created.keyword, "Kindle Unlimited");

    let error = repo
        .create("  KINDLE UNLIMITED  ", MuteKeywordScope::Title)
        .unwrap_err();

    assert!(matches!(error, DomainError::Validation(_)));

    repo.create("  KINDLE UNLIMITED  ", MuteKeywordScope::Body)
        .unwrap();

    let rules = repo.find_all().unwrap();
    assert_eq!(rules.len(), 2);
    assert!(rules.iter().all(|rule| rule.keyword == rule.keyword.trim()));
}

#[test]
fn database_rejects_normalized_keyword_scope_duplicates() {
    let db = test_db();
    db.writer()
        .execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
             VALUES (?1, ?2, ?3, datetime('now'), datetime('now'))",
            params!["mute-1", "Kindle Unlimited", "title"],
        )
        .unwrap();

    let error = db
        .writer()
        .execute(
            "INSERT INTO mute_keywords (id, keyword, scope, created_at, updated_at)
             VALUES (?1, ?2, ?3, datetime('now'), datetime('now'))",
            params!["mute-2", "  kindle unlimited  ", "title"],
        )
        .unwrap_err();

    assert!(is_unique_constraint_error(&error));
}

#[test]
fn create_rejects_keywords_shorter_than_three_characters() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let error = repo.create("あ", MuteKeywordScope::Title).unwrap_err();
    assert!(matches!(error, DomainError::Validation(_)));

    let error = repo.create("AI", MuteKeywordScope::Title).unwrap_err();
    assert!(matches!(error, DomainError::Validation(_)));
}

#[test]
fn delete_removes_rule() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let created = repo
        .create("Kindle Unlimited", MuteKeywordScope::Title)
        .unwrap();
    repo.delete(&created.id).unwrap();

    assert!(repo.find_all().unwrap().is_empty());
}

#[test]
fn update_scope_changes_rule() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let created = repo
        .create("Kindle Unlimited", MuteKeywordScope::Title)
        .unwrap();
    let updated = repo
        .update_scope(&created.id, MuteKeywordScope::Body)
        .unwrap();

    assert_eq!(updated.scope, MuteKeywordScope::Body);
    assert_eq!(repo.find_all().unwrap()[0].scope, MuteKeywordScope::Body);
}

#[test]
fn update_scope_allows_same_rule_scope_change_without_duplicate_error() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let created = repo
        .create("Kindle Unlimited", MuteKeywordScope::Title)
        .unwrap();

    let updated = repo
        .update_scope(&created.id, MuteKeywordScope::Body)
        .unwrap();

    assert_eq!(updated.id, created.id);
    assert_eq!(updated.keyword, "Kindle Unlimited");
    assert_eq!(updated.scope, MuteKeywordScope::Body);
}

#[test]
fn update_scope_rejects_duplicate_keyword_when_another_rule_has_target_scope() {
    let db = test_db();
    let repo = SqliteMuteKeywordRepository::new(db.writer());

    let title_rule = repo
        .create("Kindle Unlimited", MuteKeywordScope::Title)
        .unwrap();
    repo.create("kindle unlimited", MuteKeywordScope::Body)
        .unwrap();

    let error = repo
        .update_scope(&title_rule.id, MuteKeywordScope::Body)
        .unwrap_err();

    assert!(matches!(error, DomainError::Validation(_)));
    let title_rule_after_error = repo
        .find_all()
        .unwrap()
        .into_iter()
        .find(|rule| rule.id == title_rule.id)
        .unwrap();
    assert_eq!(title_rule_after_error.scope, MuteKeywordScope::Title);
}

#[test]
fn body_matching_ignores_html_attributes() {
    let article = Article {
        id: crate::domain::types::ArticleId("art-1".to_string()),
        feed_id: crate::domain::types::FeedId("feed-1".to_string()),
        remote_id: None,
        title: "Visible article".to_string(),
        content_raw: "".to_string(),
        content_sanitized: r#"<p><a href="https://example.com/kindle">Visible text</a></p>"#
            .to_string(),
        sanitizer_version: 1,
        summary: None,
        url: None,
        author: None,
        published_at: Utc::now(),
        thumbnail: None,
        is_read: false,
        is_starred: false,
        fetched_at: Utc::now(),
    };
    let rule = MuteKeyword {
        id: "mute-1".to_string(),
        keyword: "kindle".to_string(),
        scope: MuteKeywordScope::Body,
        created_at: Utc::now().to_rfc3339(),
        updated_at: Utc::now().to_rfc3339(),
    };

    assert!(!matches_mute_keyword(&article, &rule));
}

#[test]
fn body_matching_respects_visible_text_across_inline_markup() {
    let article = Article {
        id: crate::domain::types::ArticleId("art-2".to_string()),
        feed_id: crate::domain::types::FeedId("feed-1".to_string()),
        remote_id: None,
        title: "Visible article".to_string(),
        content_raw: "".to_string(),
        content_sanitized: "<p>Kindle <strong>Unlimited</strong></p>".to_string(),
        sanitizer_version: 1,
        summary: None,
        url: None,
        author: None,
        published_at: Utc::now(),
        thumbnail: None,
        is_read: false,
        is_starred: false,
        fetched_at: Utc::now(),
    };
    let rule = MuteKeyword {
        id: "mute-2".to_string(),
        keyword: "kindle unlimited".to_string(),
        scope: MuteKeywordScope::Body,
        created_at: Utc::now().to_rfc3339(),
        updated_at: Utc::now().to_rfc3339(),
    };

    assert!(matches_mute_keyword(&article, &rule));
}

#[test]
fn sql_and_rust_matchers_share_title_and_body_contract() {
    let fixtures = [
        (
            article_fixture("Kindle Unlimited deal", "", Some("summary"), None),
            "kindle unlimited",
            MuteKeywordScope::Title,
            None,
            true,
        ),
        (
            article_fixture(
                "Visible article",
                "",
                Some("Kindle Unlimited summary"),
                None,
            ),
            "kindle unlimited",
            MuteKeywordScope::Body,
            None,
            true,
        ),
        (
            article_fixture(
                "Visible article",
                "<p>Kindle Unlimited content</p>",
                Some("ignored summary"),
                Some("Kindle Unlimited content"),
            ),
            "kindle unlimited",
            MuteKeywordScope::TitleAndBody,
            Some("Kindle Unlimited content"),
            true,
        ),
        (
            article_fixture("Visible article", "", Some("plain summary"), None),
            "kindle unlimited",
            MuteKeywordScope::TitleAndBody,
            None,
            false,
        ),
        (
            article_fixture("CAFÉ news", "", None, None),
            "café",
            MuteKeywordScope::Title,
            None,
            false,
        ),
        (
            article_fixture("Cafe news", "", None, None),
            "CAFE",
            MuteKeywordScope::Title,
            None,
            true,
        ),
        (
            article_fixture("İstanbul daily", "", None, None),
            "istanbul",
            MuteKeywordScope::Title,
            None,
            false,
        ),
        (
            article_fixture("ストア限定セール", "", None, None),
            "ｽﾄｱ",
            MuteKeywordScope::Title,
            None,
            false,
        ),
        (
            article_fixture("ストア限定セール", "", None, None),
            "ストア",
            MuteKeywordScope::Title,
            None,
            true,
        ),
        (
            article_fixture("Sale　Notice", "", None, None),
            "sale notice",
            MuteKeywordScope::Title,
            None,
            false,
        ),
        (
            article_fixture("Sale Notice 🎉", "", None, None),
            "🎉",
            MuteKeywordScope::Title,
            None,
            true,
        ),
    ];

    for (index, (article, keyword, scope, content_text, expected)) in
        fixtures.into_iter().enumerate()
    {
        let db = test_db();
        let rule = MuteKeyword {
            id: format!("mute-{index}"),
            keyword: keyword.to_string(),
            scope,
            created_at: Utc::now().to_rfc3339(),
            updated_at: Utc::now().to_rfc3339(),
        };

        assert_eq!(
            sql_matches_article(&db, &article, content_text, &rule),
            matches_mute_keyword(&article, &rule),
            "fixture {index} should match SQL and Rust behavior",
        );
        assert_eq!(
            matches_mute_keyword(&article, &rule),
            expected,
            "fixture {index} should keep the documented ASCII-only matching policy",
        );
    }
}
