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
fn reorder_feed_tags_in_db_maps_repository_errors_to_user_visible_app_errors() {
    let db = test_db();
    insert_account(&db, "a");
    let repo = SqliteFeedTagRepository::new(db.writer(), "a").unwrap();
    let alpha = repo.create("Alpha").unwrap();

    let error = reorder_feed_tags_in_db(&db, "a".into(), vec!["missing".into()])
        .expect_err("invalid feed tag permutation should be rejected");
    assert!(matches!(
        error,
        AppError::UserVisible { message }
            if message == "Feed tag list is out of date. Try again."
    ));
    assert!(matches!(
        reorder_feed_tags_in_db(&db, "missing".into(), vec![alpha.id]),
        Err(AppError::UserVisible { message }) if message == "Account not found"
    ));
}
