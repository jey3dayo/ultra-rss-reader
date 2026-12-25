use rusqlite::params;

use super::{reorder_feed_tags_in_db, SqliteFeedTagRepository};
use crate::commands::dto::AppError;
use crate::infra::db::connection::DbManager;

fn test_db() -> DbManager {
    DbManager::new_in_memory().unwrap()
}

fn insert_account(db: &DbManager, id: &str) {
    db.writer()
        .execute(
            "INSERT INTO accounts (id, kind, name) VALUES (?1, 'Local', ?2)",
            params![id, id],
        )
        .unwrap();
}

#[test]
fn reorder_feed_tags_in_db_returns_manual_order_and_isolates_other_accounts() {
    let db = test_db();
    insert_account(&db, "a");
    insert_account(&db, "b");
    let repo_a = SqliteFeedTagRepository::new(db.writer(), "a").unwrap();
    let repo_b = SqliteFeedTagRepository::new(db.writer(), "b").unwrap();
    let zulu = repo_a.create("Zulu").unwrap();
    let alpha = repo_a.create("Alpha").unwrap();
    let mike = repo_a.create("Mike").unwrap();
    let other_zulu = repo_b.create("Zulu").unwrap();
    let other_alpha = repo_b.create("Alpha").unwrap();

    let reordered = reorder_feed_tags_in_db(
        &db,
        "a".into(),
        vec![zulu.id.clone(), mike.id.clone(), alpha.id.clone()],
    )
    .unwrap();

    assert_eq!(
        reordered
            .iter()
            .map(|tag| tag.name.as_str())
            .collect::<Vec<_>>(),
        ["Zulu", "Mike", "Alpha"]
    );
    assert_eq!(
        repo_b
            .list_ordered()
            .unwrap()
            .into_iter()
            .map(|tag| tag.name)
            .collect::<Vec<_>>(),
        ["Alpha", "Zulu"]
    );
    let other_ids: Vec<String> = db
        .reader()
        .prepare("SELECT id FROM feed_tags WHERE account_id = 'b' ORDER BY name")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    assert_eq!(other_ids, [other_alpha.id, other_zulu.id]);
}

#[test]
fn reorder_feed_tags_in_db_rejects_stale_permutations_without_changing_order() {
    let db = test_db();
    insert_account(&db, "a");
    let repo = SqliteFeedTagRepository::new(db.writer(), "a").unwrap();
    let zulu = repo.create("Zulu").unwrap();
    let alpha = repo.create("Alpha").unwrap();

    for ordered in [
        vec![zulu.id.clone()],
        vec![zulu.id.clone(), zulu.id.clone()],
        vec![zulu.id.clone(), "missing".into()],
        vec![],
    ] {
        let error = reorder_feed_tags_in_db(&db, "a".into(), ordered)
            .expect_err("invalid feed tag permutation should be rejected");
        assert!(matches!(
            error,
            AppError::UserVisible { message }
                if message == "Feed tag list is out of date. Try again."
        ));
    }
    assert_eq!(
        repo.list_ordered()
            .unwrap()
            .into_iter()
            .map(|tag| tag.name)
            .collect::<Vec<_>>(),
        ["Alpha", "Zulu"]
    );
    assert!(matches!(
        reorder_feed_tags_in_db(&db, "missing".into(), vec![alpha.id]),
        Err(AppError::UserVisible { message }) if message == "Account not found"
    ));
}
