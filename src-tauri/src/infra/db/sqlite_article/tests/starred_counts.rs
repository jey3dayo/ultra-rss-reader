use super::*;

#[test]
fn feed_starred_counts_match_sidebar_counts_from_article_summaries() {
    let db = test_db();
    let account = insert_test_account(&db);
    let other_account = insert_test_account(&db);
    let feed = insert_test_feed(&db, &account);
    let muted_feed = insert_test_feed(&db, &account);
    insert_test_feed(&db, &account);
    let other_feed = insert_test_feed(&db, &other_account);
    let repo = SqliteArticleRepository::new(db.writer());

    let mut starred = make_article(&feed, "Visible starred");
    starred.is_starred = true;
    starred.is_read = true;
    let mut muted = make_article(&feed, "Muted title");
    muted.is_starred = true;
    let mut muted_body = make_article(&muted_feed, "Quiet title");
    muted_body.content_raw.clear();
    muted_body.content_sanitized.clear();
    muted_body.summary = Some("A blocked phrase in the summary".to_string());
    muted_body.is_starred = true;
    let mut other_starred = make_article(&other_feed, "Another account's star");
    other_starred.is_starred = true;
    repo.upsert(&[
        starred,
        muted,
        muted_body,
        other_starred,
        make_article(&feed, "Unstarred"),
    ])
    .unwrap();

    let compare = |account_id: &AccountId| {
        let expected: Vec<_> = repo
            .list_feed_article_summaries_by_account(account_id)
            .unwrap()
            .into_iter()
            .filter(|summary| summary.starred_count > 0)
            .map(|summary| (summary.feed_id, summary.starred_count))
            .collect();
        let actual = repo
            .list_feed_starred_counts_by_account(account_id)
            .unwrap();
        assert_eq!(actual, expected);
        actual
    };

    assert_eq!(compare(&account).len(), 2);
    assert_eq!(compare(&other_account), vec![(other_feed.clone(), 1)]);

    insert_mute_keyword(&db, "muted title", "title");
    insert_mute_keyword(&db, "blocked phrase", "body");
    assert_eq!(compare(&account), vec![(feed, 1)]);
    assert_eq!(compare(&other_account), vec![(other_feed, 1)]);
}
