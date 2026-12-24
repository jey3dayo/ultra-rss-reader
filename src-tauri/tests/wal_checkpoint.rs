use std::error::Error;
use std::fs;

use rusqlite::Connection;
use ultra_rss_reader_lib::commands::dto::{AppError, AppErrorKind};
use ultra_rss_reader_lib::infra::db::backup::create_backup;

#[test]
fn backup_retries_after_a_reader_releases_the_wal() -> Result<(), Box<dyn Error>> {
    let directory = tempfile::tempdir()?;
    let db_path = directory.path().join("source.db");
    let writer = Connection::open(&db_path)?;
    writer.execute_batch(
        "CREATE TABLE probe (value INTEGER NOT NULL);
         INSERT INTO probe VALUES (1);
         PRAGMA journal_mode = WAL;",
    )?;

    let mut reader = Connection::open(&db_path)?;
    let snapshot = reader.transaction()?;
    let read_value = |connection: &Connection| {
        connection.query_row("SELECT value FROM probe", [], |row| row.get::<_, i64>(0))
    };
    assert_eq!(read_value(&snapshot)?, 1);
    writer.execute("UPDATE probe SET value = 2", [])?;

    let error = create_backup(&db_path, 1).expect_err("backup must wait for the active reader");
    let error = AppError::from(error);
    assert!(
        matches!(
            error,
            AppError::UserVisibleDatabaseMigration {
                kind: AppErrorKind::DatabaseLocked,
                ..
            }
        ),
        "backup should report a database lock, got {error:?}"
    );
    let backups = directory.path().join("backups");
    assert!(!backups.exists() || fs::read_dir(backups)?.next().is_none());

    snapshot.commit()?;
    let backup = Connection::open(create_backup(&db_path, 1)?)?;
    assert_eq!(read_value(&backup)?, 2);
    Ok(())
}
