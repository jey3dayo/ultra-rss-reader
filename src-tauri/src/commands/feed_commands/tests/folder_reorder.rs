use rusqlite::{params, Connection};
use std::time::Duration;

use super::{fixtures::insert_test_account, reorder_folders_in_db, reset_folder_order_in_db};
use crate::commands::dto::{AppError, AppErrorKind};
use crate::infra::db::connection::DbManager;
use crate::infra::db::migration::run_migrations;

#[test]
fn folder_order_commands_preserve_sqlite_busy_at_commit() {
    let temp = tempfile::tempdir().expect("should create database directory");
    let path = temp.path().join("test.sqlite");
    let mut writer = Connection::open(&path).expect("should open writer connection");
    writer
        .execute_batch("PRAGMA journal_mode = DELETE; PRAGMA cache_spill = OFF;")
        .expect("should configure rollback journal database");
    writer
        .busy_timeout(Duration::ZERO)
        .expect("should fail immediately on lock contention");
    run_migrations(&mut writer).expect("should set up account schema");
    let reader = Connection::open(&path).expect("should open reader connection");

    let db = DbManager::from_test_connections(writer, reader);
    let account_id = insert_test_account(&db, "Primary");
    let folder_id = "folder";
    db.writer()
        .execute(
            "INSERT INTO folders (id, account_id, name, sort_order) VALUES (?1, ?2, 'Folder', 1)",
            params![folder_id, account_id.0],
        )
        .expect("should insert a folder whose sort order will change");
    let read_tx = db
        .reader()
        .unchecked_transaction()
        .expect("should start reader transaction");
    read_tx
        .query_row("SELECT COUNT(*) FROM accounts", [], |row| {
            row.get::<_, i32>(0)
        })
        .expect("should acquire a shared read lock");

    let errors = [reorder_folders_in_db, reset_folder_order_in_db].map(|command| {
        command(&db, account_id.0.clone(), vec![folder_id.into()]).expect_err(
            "the reader lock should prevent the folder order transaction from committing",
        )
    });

    for error in errors {
        assert!(
            matches!(
                error,
                AppError::UserVisibleWithKind {
                    kind: AppErrorKind::DatabaseLocked,
                    ..
                }
            ),
            "expected database_locked for a busy commit, got {error:?}"
        );
    }
}
