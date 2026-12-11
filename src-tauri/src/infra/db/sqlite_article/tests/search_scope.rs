use super::*;
use crate::domain::types::TagId;
use crate::repository::article::{ArticleSearchLocation, ArticleSearchMode};

fn explain_scoped_query_plan(db: &DbManager, sql: &str) -> Vec<String> {
    let mut stmt = db
        .writer()
        .prepare(&format!("EXPLAIN QUERY PLAN {sql}"))
        .unwrap();
    stmt.query_map(params!["account", "needle", 50, 0, "scope"], |row| {
        row.get::<_, String>(3)
    })
    .unwrap()
    .collect::<Result<Vec<_>, _>>()
    .unwrap()
}

fn make_ordered_article(
    feed_id: &FeedId,
    title: &str,
    id: &str,
    rank: i64,
    is_read: bool,
    is_starred: bool,
) -> Article {
    let mut article = make_article(feed_id, title);
    let published_at = DateTime::parse_from_rfc3339("2026-01-01T00:00:00Z")
        .unwrap()
        .with_timezone(&Utc)
        + chrono::Duration::seconds(rank);
    article.id = ArticleId(id.to_string());
    article.published_at = published_at;
    article.fetched_at = published_at;
    article.is_read = is_read;
    article.is_starred = is_starred;
    article
}

#[test]
fn scoped_search_filters_before_limit_when_out_of_scope_matches_sort_first() {
    let db = test_db();
    let account = insert_test_account(&db);
    let scoped_feed = insert_test_feed(&db, &account);
    let other_feed = insert_test_feed(&db, &account);
    let repo = SqliteArticleRepository::new(db.writer());

    let scoped_articles = (0..9)
        .map(|rank| {
            make_ordered_article(
                &scoped_feed,
                "Scoped needle 特集記事本文",
                &format!("scoped-{rank}"),
                if rank == 8 { 200 } else { rank },
                false,
                false,
            )
        })
        .collect::<Vec<_>>();
    let out_of_scope_articles = (0..60)
        .map(|rank| {
            make_ordered_article(
                &other_feed,
                "Scoped needle 特集記事本文",
                &format!("outside-{rank}"),
                rank + 100,
                false,
                false,
            )
        })
        .collect::<Vec<_>>();
    let expected_ids = scoped_articles
        .iter()
        .rev()
        .map(|article| article.id.0.clone())
        .collect::<Vec<_>>();
    repo.upsert(&[scoped_articles, out_of_scope_articles].concat())
        .unwrap();

    let scope = ArticleSearchScope {
        location: ArticleSearchLocation::Feed(scoped_feed),
        mode: ArticleSearchMode::All,
        retained_article_ids: Vec::new(),
    };
    for query in ["needle", "記事"] {
        let old_first_page = repo
            .search_list(&account, query, &Pagination::default())
            .unwrap()
            .into_iter()
            .map(|article| article.id.0)
            .collect::<Vec<_>>();
        assert_eq!(old_first_page.len(), 50);
        let old_intersection = old_first_page
            .iter()
            .filter(|id| expected_ids.contains(id))
            .count();
        assert_eq!(old_intersection, 1, "legacy first page query {query:?}");

        let scoped_results = repo
            .search_list_scoped(&account, query, &Pagination::default(), Some(&scope))
            .unwrap()
            .into_iter()
            .map(|article| article.id.0)
            .collect::<Vec<_>>();
        assert_eq!(scoped_results, expected_ids, "scoped query {query:?}");
    }
}

#[test]
fn scoped_search_keeps_fallback_and_pagination_inside_scope_when_fts_only_matches_elsewhere() {
    let db = test_db();
    let account = insert_test_account(&db);
    let scoped_feed = insert_test_feed(&db, &account);
    let other_feed = insert_test_feed(&db, &account);
    let repo = SqliteArticleRepository::new(db.writer());
    let scoped_articles = [
        make_ordered_article(
            &scoped_feed,
            "新型HomePod/mini発表",
            "scoped-homepod-1",
            1,
            false,
            false,
        ),
        make_ordered_article(
            &scoped_feed,
            "話題のHomePod新モデル",
            "scoped-homepod-2",
            2,
            false,
            false,
        ),
    ];
    let out_of_scope_article = make_ordered_article(
        &other_feed,
        "HomePod reference",
        "outside-homepod",
        100,
        false,
        false,
    );
    repo.upsert(&[scoped_articles.to_vec(), vec![out_of_scope_article]].concat())
        .unwrap();
    let scope = ArticleSearchScope {
        location: ArticleSearchLocation::Feed(scoped_feed),
        mode: ArticleSearchMode::All,
        retained_article_ids: Vec::new(),
    };

    let first_page = repo
        .search_list_scoped(
            &account,
            "HomePod",
            &Pagination {
                offset: 0,
                limit: 1,
            },
            Some(&scope),
        )
        .unwrap();
    assert_eq!(first_page.len(), 1);
    assert_eq!(first_page[0].id.0, "scoped-homepod-2");

    let second_page = repo
        .search_list_scoped(
            &account,
            "HomePod",
            &Pagination {
                offset: 1,
                limit: 1,
            },
            Some(&scope),
        )
        .unwrap();
    assert_eq!(second_page.len(), 1);
    assert_eq!(second_page[0].id.0, "scoped-homepod-1");
    let empty_page = repo
        .search_list_scoped(
            &account,
            "HomePod",
            &Pagination {
                offset: 2,
                limit: 1,
            },
            Some(&scope),
        )
        .unwrap();
    assert!(empty_page.is_empty());
}

#[test]
fn retained_article_ids_can_override_unread_and_starred_modes_without_leaving_scope() {
    let db = test_db();
    let account = insert_test_account(&db);
    let feed = insert_test_feed(&db, &account);
    let other_feed = insert_test_feed(&db, &account);
    let repo = SqliteArticleRepository::new(db.writer());
    let articles = vec![
        make_ordered_article(&feed, "Status needle", "unread-starred", 4, false, true),
        make_ordered_article(&feed, "Status needle", "unread-plain", 3, false, false),
        make_ordered_article(&feed, "Status needle", "read-starred", 2, true, true),
        make_ordered_article(&feed, "Status needle", "read-plain", 1, true, false),
        make_ordered_article(&feed, "Other story", "read-other", 0, true, false),
        make_ordered_article(
            &other_feed,
            "Status needle",
            "outside-retained",
            5,
            true,
            false,
        ),
    ];
    repo.upsert(&articles).unwrap();
    let retained_article_ids = vec![
        ArticleId("read-plain".to_string()),
        ArticleId("read-other".to_string()),
        ArticleId("outside-retained".to_string()),
    ];
    let result_ids = |mode| {
        repo.search_list_scoped(
            &account,
            "needle",
            &Pagination::default(),
            Some(&ArticleSearchScope {
                location: ArticleSearchLocation::Feed(feed.clone()),
                mode,
                retained_article_ids: retained_article_ids.clone(),
            }),
        )
        .unwrap()
        .into_iter()
        .map(|article| article.id.0)
        .collect::<Vec<_>>()
    };

    assert_eq!(
        result_ids(ArticleSearchMode::Unread),
        vec!["unread-starred", "unread-plain", "read-plain"]
    );
    assert_eq!(
        result_ids(ArticleSearchMode::Starred),
        vec!["unread-starred", "read-starred", "read-plain"]
    );
    assert_eq!(
        result_ids(ArticleSearchMode::UnreadStarred),
        vec!["unread-starred", "read-plain"]
    );
}

#[test]
fn account_feed_folder_and_tag_search_scopes_are_isolated() {
    let db = test_db();
    let account = insert_test_account(&db);
    let other_account = insert_test_account(&db);
    let folder = FolderId::new();
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, ?3, 0)",
            params![folder.0, account.0, "Scoped Folder"],
        )
        .unwrap();
    let tagged_feed = insert_test_feed(&db, &account);
    let untagged_feed = insert_test_feed(&db, &account);
    let foreign_feed = insert_test_feed(&db, &other_account);
    db.writer()
        .execute(
            "UPDATE feeds SET folder_id = ?1 WHERE id = ?2",
            params![folder.0, tagged_feed.0],
        )
        .unwrap();
    let tag = TagId::new();
    let foreign_tag = TagId::new();
    db.writer()
        .execute(
            "INSERT INTO tags (id, name) VALUES (?1, ?2), (?3, ?4)",
            params![tag.0, "Scoped Tag", foreign_tag.0, "Foreign Tag"],
        )
        .unwrap();
    let repo = SqliteArticleRepository::new(db.writer());
    repo.upsert(&[
        make_ordered_article(
            &tagged_feed,
            "Scope isolation needle",
            "tagged",
            3,
            false,
            false,
        ),
        make_ordered_article(
            &untagged_feed,
            "Scope isolation needle",
            "untagged",
            2,
            false,
            false,
        ),
        make_ordered_article(
            &foreign_feed,
            "Scope isolation needle",
            "foreign",
            1,
            false,
            false,
        ),
    ])
    .unwrap();
    db.writer()
        .execute(
            "INSERT INTO article_tags (article_id, tag_id) VALUES (?1, ?2), (?3, ?4)",
            params!["tagged", tag.0, "foreign", foreign_tag.0],
        )
        .unwrap();

    let ids = |account_id: &AccountId, location: ArticleSearchLocation| {
        repo.search_list_scoped(
            account_id,
            "needle",
            &Pagination::default(),
            Some(&ArticleSearchScope {
                location,
                mode: ArticleSearchMode::All,
                retained_article_ids: Vec::new(),
            }),
        )
        .unwrap()
        .into_iter()
        .map(|article| article.id.0)
        .collect::<Vec<_>>()
    };

    assert_eq!(
        ids(&account, ArticleSearchLocation::Account),
        vec!["tagged", "untagged"]
    );
    assert_eq!(
        ids(&account, ArticleSearchLocation::Feed(tagged_feed.clone())),
        vec!["tagged"]
    );
    assert_eq!(
        ids(&account, ArticleSearchLocation::Folder(folder)),
        vec!["tagged"]
    );
    assert_eq!(
        ids(&account, ArticleSearchLocation::Tag(tag)),
        vec!["tagged"]
    );
    assert!(ids(&account, ArticleSearchLocation::Tag(foreign_tag)).is_empty());
    assert!(ids(&account, ArticleSearchLocation::Feed(foreign_feed)).is_empty());
}

#[test]
fn trigram_heuristic_uses_the_scoped_feed_size() {
    let db = test_db();
    let account = insert_test_account(&db);
    let scoped_feed = insert_test_feed(&db, &account);
    let large_feed = insert_test_feed(&db, &account);
    let repo = SqliteArticleRepository::new(db.writer());
    let scoped = make_article(&scoped_feed, "新型HomePod/mini発表");
    let scoped_id = scoped.id.clone();
    repo.upsert(&[scoped]).unwrap();
    seed_unrelated_articles(db.writer(), &large_feed);
    db.writer()
        .execute_batch("DROP TABLE articles_trigram")
        .unwrap();

    let results = repo
        .search_list_scoped(
            &account,
            "HomePod",
            &Pagination::default(),
            Some(&ArticleSearchScope {
                location: ArticleSearchLocation::Feed(scoped_feed),
                mode: ArticleSearchMode::All,
                retained_article_ids: Vec::new(),
            }),
        )
        .unwrap();
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].id, scoped_id);
}

#[test]
fn scoped_status_filter_still_excludes_muted_retained_matches() {
    let db = test_db();
    let account = insert_test_account(&db);
    let feed = insert_test_feed(&db, &account);
    let repo = SqliteArticleRepository::new(db.writer());
    let article = make_ordered_article(&feed, "Muted needle", "muted-retained", 1, true, false);
    repo.upsert(&[article]).unwrap();
    insert_mute_keyword(&db, "muted", "title");

    let results = repo
        .search_list_scoped(
            &account,
            "needle",
            &Pagination::default(),
            Some(&ArticleSearchScope {
                location: ArticleSearchLocation::Feed(feed),
                mode: ArticleSearchMode::UnreadStarred,
                retained_article_ids: vec![ArticleId("muted-retained".to_string())],
            }),
        )
        .unwrap();

    assert!(results.is_empty());
}

#[test]
fn scoped_search_plan_uses_fts_feed_and_tag_indexes() {
    let db = test_db();
    let account = insert_test_account(&db);
    let feed = insert_test_feed(&db, &account);
    let tag = TagId::new();
    let repo = SqliteArticleRepository::new(db.writer());
    repo.upsert(&[make_article(&feed, "Indexed scope needle")])
        .unwrap();
    let mute_clause = search_mute_clause();
    let select_cols_prefixed =
        SqliteArticleRepository::select_cols_prefixed(ARTICLE_LIST_SELECT_COLS, "a");
    let feed_scope = ArticleSearchScope {
        location: ArticleSearchLocation::Feed(feed.clone()),
        mode: ArticleSearchMode::All,
        retained_article_ids: Vec::new(),
    };
    let feed_sql = build_scoped_search_fts_sql_for_test(
        db.writer(),
        &select_cols_prefixed,
        &mute_clause,
        &feed_scope,
        "needle",
    )
    .unwrap();
    let feed_plan = explain_scoped_query_plan(&db, &feed_sql);

    assert_plan_uses_any(&feed_plan, &["VIRTUAL TABLE INDEX"]);
    assert_plan_uses_any(&feed_plan, &["idx_articles_feed_published_fetched_id"]);

    let status_scope = ArticleSearchScope {
        location: ArticleSearchLocation::Feed(feed),
        mode: ArticleSearchMode::Unread,
        retained_article_ids: Vec::new(),
    };
    let like_sql = build_scoped_search_like_sql_for_test(&status_scope).unwrap();
    let like_plan = explain_scoped_query_plan(&db, &like_sql);
    assert_plan_uses_any(
        &like_plan,
        &[
            "idx_articles_is_read",
            "idx_articles_feed_published_fetched_id",
        ],
    );

    let tag_scope = ArticleSearchScope {
        location: ArticleSearchLocation::Tag(tag),
        mode: ArticleSearchMode::All,
        retained_article_ids: Vec::new(),
    };
    let tag_sql = build_scoped_search_fts_sql_for_test(
        db.writer(),
        &select_cols_prefixed,
        &mute_clause,
        &tag_scope,
        "needle",
    )
    .unwrap();
    let tag_plan = explain_scoped_query_plan(&db, &tag_sql);
    assert_plan_uses_any(&tag_plan, &["VIRTUAL TABLE INDEX"]);
    assert_plan_uses_any(&tag_plan, &["idx_article_tags_tag"]);
}
