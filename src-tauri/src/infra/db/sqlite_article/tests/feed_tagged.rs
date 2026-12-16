use super::*;
use crate::repository::article::ArticleSearchMode;

fn tagged_db() -> DbManager {
    let db = test_db();
    db.writer().execute_batch(
        "INSERT INTO accounts (id, kind, name) VALUES ('a', 'Local', 'A'), ('b', 'Local', 'B');
         INSERT INTO folders (id, account_id, name) VALUES ('folder', 'a', 'F'), ('other', 'b', 'G');
         INSERT INTO feeds (id, account_id, folder_id, title, url) VALUES
            ('both', 'a', 'folder', 'Both', 'https://both.test'),
            ('one', 'a', 'folder', 'One', 'https://one.test'),
            ('none', 'a', 'folder', 'None', 'https://none.test'),
            ('outside', 'a', NULL, 'Outside', 'https://outside.test');
         INSERT INTO feed_tags (account_id, id, name) VALUES
            ('a','x','X'), ('a','y','Y'), ('b','z','Z');
         INSERT INTO feed_tag_links (account_id, feed_id, tag_id) VALUES
            ('a','both','x'), ('a','both','y'), ('a','one','y'), ('a','outside','x');
         INSERT INTO mute_keywords VALUES ('mute','hidden','title','now','now');
         INSERT INTO articles (id, account_id, feed_id, title, published_at, fetched_at, is_read, is_starred)
         SELECT column1, 'a', column2, column3, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', column4, column5
         FROM (VALUES ('6','none','needle HomePod',0,1),
                      ('5','outside','needle HomePod',0,1),
                      ('4','both','needle 新型HomePod hidden',0,1),
                      ('3','both','needle 新型HomePod',0,1),
                      ('2','one','needle 新型HomePod',0,0),
                      ('1','both','needle 新型HomePod',1,0));"
    ).unwrap();
    db
}

#[test]
fn feed_tag_membership_precedes_status_and_paging_for_list_count_and_search() {
    let db = tagged_db();
    let repo = SqliteArticleRepository::new(db.reader());
    let account = AccountId("a".into());
    let ids = vec!["y".into(), "x".into(), "y".into()];
    let tagged = repo
        .feed_tagged(account.clone(), None, ids.clone())
        .unwrap();
    assert_eq!(tagged.count_unread().unwrap(), 3);
    drop(tagged);
    let tagged = repo
        .feed_tagged(account, Some(FolderId("folder".into())), ids)
        .unwrap();
    assert_eq!(tagged.count_unread().unwrap(), 2);
    let page = Pagination {
        limit: 1,
        offset: 1,
    };
    let list = tagged.list(ArticleListMode::Unread, &page).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id.0, "2");
    let starred = tagged
        .list(ArticleListMode::Starred, &Pagination::default())
        .unwrap();
    assert_eq!(starred.len(), 1);
    assert_eq!(starred[0].id.0, "3");
    for query in ["needle", "HomePod"] {
        assert_eq!(
            tagged
                .search(query, &page, ArticleSearchMode::Unread, vec![])
                .unwrap(),
            list
        );
        let retained = ["1", "4", "5", "6"].map(|id| ArticleId(id.into())).to_vec();
        let hits = tagged
            .search(
                query,
                &Pagination::default(),
                ArticleSearchMode::UnreadStarred,
                retained,
            )
            .unwrap();
        assert_eq!(
            hits.iter()
                .map(|item| item.id.0.as_str())
                .collect::<Vec<_>>(),
            ["3", "1"]
        );
    }
}

#[test]
fn feed_tag_scope_rejects_unknown_or_foreign_members_instead_of_widening() {
    let db = tagged_db();
    let repo = SqliteArticleRepository::new(db.reader());
    let account = AccountId("a".into());
    db.writer()
        .execute("DELETE FROM feed_tags WHERE id = 'y'", [])
        .unwrap();
    for ids in [vec![], vec![" "], vec!["x", "y"], vec!["x", "z"]] {
        assert!(repo
            .feed_tagged(
                account.clone(),
                None,
                ids.into_iter().map(String::from).collect()
            )
            .is_err());
    }
    assert!(repo
        .feed_tagged(account, Some(FolderId("other".into())), vec!["x".into()])
        .is_err());
}
