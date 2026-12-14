use std::collections::HashMap;
use std::time::Instant;

use crate::domain::error::DomainResult;
use crate::infra::sanitizer;

use super::{
    DbManager, ARTICLES_FTS_TRIGGER_COUNT, ARTICLES_FTS_TRIGGER_SQL_MARKER,
    STARTUP_CONTENT_TEXT_REPAIR_BATCH_LIMIT, STARTUP_SANITIZER_REPAIR_BATCH_LIMIT,
};

impl DbManager {
    pub(super) fn reconcile_startup_migration_cost(&self, migrated: bool) -> DomainResult<()> {
        let started_at = Instant::now();
        let repaired_article_sanitizer_rows = self.reconcile_article_sanitizer_version()?;
        // A launch that applied migrations can start from a schema whose
        // articles have no derived text at all (content_text arrives empty
        // with V14). The FTS rebuild and the unread reconcile below read
        // content_text, so on that launch the derivation must cover every
        // pending row. The batch limit is for ordinary startups, where the
        // pending set only holds rows the version gate has not stamped yet.
        // The V33 migration persists that obligation as a backfill flag, so a
        // launch interrupted after the migration commits still owes the full
        // pass; the flag clears only once a pass leaves no pending row.
        let backfill_pending = self.content_text_backfill_pending()?;
        let repaired_article_content_rows = if migrated || backfill_pending {
            self.reconcile_article_content_text_with_limit(-1)?
        } else {
            self.reconcile_article_content_text()?
        };
        if backfill_pending {
            self.clear_content_text_backfill_if_drained()?;
        }
        let rebuilt_articles_fts = self.reconcile_articles_fts_contract()?;
        let repaired_feed_unread_count_rows = self.reconcile_feed_unread_counts()?;
        let elapsed_ms = started_at.elapsed().as_millis() as u64;

        tracing::info!(
            repaired_article_sanitizer_rows,
            repaired_article_content_rows,
            rebuilt_articles_fts,
            repaired_feed_unread_count_rows,
            elapsed_ms,
            "Measured startup migration repair cost"
        );

        Ok(())
    }

    fn reconcile_article_sanitizer_version(&self) -> DomainResult<usize> {
        let has_sanitizer_version: bool = self.writer.query_row(
            "SELECT EXISTS(
                 SELECT 1
                 FROM pragma_table_info('articles')
                 WHERE name = 'sanitizer_version'
             )",
            [],
            |row| row.get(0),
        )?;
        let has_content_text: bool = self.writer.query_row(
            "SELECT EXISTS(
                 SELECT 1
                 FROM pragma_table_info('articles')
                 WHERE name = 'content_text'
             )",
            [],
            |row| row.get(0),
        )?;
        if !has_sanitizer_version || !has_content_text {
            return Ok(0);
        }

        let mut stmt = self.writer.prepare(
            "SELECT id, content_raw, content_sanitized, summary
             FROM articles
             WHERE sanitizer_version < ?1
             ORDER BY sanitizer_version ASC, fetched_at ASC, id ASC
             LIMIT ?2",
        )?;
        let pending = stmt
            .query_map(
                rusqlite::params![
                    sanitizer::SANITIZER_VERSION,
                    STARTUP_SANITIZER_REPAIR_BATCH_LIMIT as i64
                ],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, Option<String>>(3)?,
                    ))
                },
            )?
            .collect::<Result<Vec<_>, _>>()?;
        let repaired_rows = pending.len();

        if pending.is_empty() {
            return Ok(0);
        }

        let tx = self.writer.unchecked_transaction()?;
        {
            let mut update = tx.prepare(
                "UPDATE articles
                 SET content_sanitized = ?1,
                     content_text = ?2,
                     content_text_version = ?3,
                     sanitizer_version = ?4
                 WHERE id = ?5",
            )?;
            for (id, content_raw, existing_sanitized, summary) in pending {
                let content_source = if content_raw.trim().is_empty() {
                    existing_sanitized.as_str()
                } else {
                    content_raw.as_str()
                };
                let content_sanitized = sanitizer::sanitize_html(content_source);
                let content_text = super::super::sqlite_article::article_body_text(
                    &content_sanitized,
                    summary.as_deref(),
                );
                update.execute(rusqlite::params![
                    content_sanitized,
                    content_text,
                    super::super::sqlite_article::CONTENT_TEXT_VERSION,
                    sanitizer::SANITIZER_VERSION,
                    id
                ])?;
            }
        }
        tx.commit()?;
        Ok(repaired_rows)
    }

    pub(super) fn reconcile_feed_unread_counts(&self) -> DomainResult<usize> {
        let has_mute_keywords_table: bool = self.writer.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mute_keywords')",
            [],
            |row| row.get(0),
        )?;
        let mute_filter = if has_mute_keywords_table {
            "AND NOT EXISTS (SELECT 1 FROM article_mute_matches WHERE article_id = articles.id)"
        } else {
            ""
        };
        let visible_counts: HashMap<String, i64> = {
            let mut stmt = self.writer.prepare(&format!(
                "SELECT feed_id, COUNT(*)
                 FROM articles
                 WHERE articles.is_read = 0
                   {mute_filter}
                 GROUP BY feed_id"
            ))?;
            let counts = stmt
                .query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
                })?
                .collect::<Result<HashMap<_, _>, _>>()?;
            counts
        };

        let stale_counts: Vec<(String, i64)> = {
            let mut stmt = self.writer.prepare("SELECT id, unread_count FROM feeds")?;
            let stored_counts = stmt
                .query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            stored_counts
                .into_iter()
                .filter_map(|(feed_id, stored_count)| {
                    let visible_count = visible_counts.get(&feed_id).copied().unwrap_or(0);
                    (visible_count != stored_count).then_some((feed_id, visible_count))
                })
                .collect()
        };

        if stale_counts.is_empty() {
            return Ok(0);
        }

        let updated_rows = stale_counts.len();
        let tx = self.writer.unchecked_transaction()?;
        {
            let mut update = tx.prepare("UPDATE feeds SET unread_count = ?1 WHERE id = ?2")?;
            for (feed_id, visible_count) in &stale_counts {
                update.execute(rusqlite::params![visible_count, feed_id])?;
            }
        }
        tx.commit()?;

        tracing::info!("Reconciled unread counts for {updated_rows} feed(s) on startup");

        Ok(updated_rows)
    }

    pub(super) fn reconcile_article_content_text(&self) -> DomainResult<usize> {
        self.reconcile_article_content_text_with_limit(
            STARTUP_CONTENT_TEXT_REPAIR_BATCH_LIMIT as i64,
        )
    }

    fn content_text_backfill_pending(&self) -> DomainResult<bool> {
        let has_backfill_table: bool = self.writer.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'content_text_backfill')",
            [],
            |row| row.get(0),
        )?;
        if !has_backfill_table {
            return Ok(false);
        }

        let pending: bool = self.writer.query_row(
            "SELECT EXISTS(SELECT 1 FROM content_text_backfill WHERE id = 1 AND pending != 0)",
            [],
            |row| row.get(0),
        )?;
        Ok(pending)
    }

    fn clear_content_text_backfill_if_drained(&self) -> DomainResult<()> {
        let remaining_pending: i64 = self.writer.query_row(
            "SELECT COUNT(*) FROM articles WHERE content_text_version < ?1",
            rusqlite::params![super::super::sqlite_article::CONTENT_TEXT_VERSION],
            |row| row.get(0),
        )?;
        if remaining_pending == 0 {
            self.writer.execute(
                "UPDATE content_text_backfill SET pending = 0 WHERE id = 1",
                [],
            )?;
        }
        Ok(())
    }

    fn reconcile_article_content_text_with_limit(&self, batch_limit: i64) -> DomainResult<usize> {
        let has_content_text_version: i32 = self.writer.query_row(
            "SELECT COUNT(*)
             FROM pragma_table_info('articles')
             WHERE name = 'content_text_version'",
            [],
            |row| row.get(0),
        )?;
        if has_content_text_version == 0 {
            return Ok(0);
        }

        let mut stmt = self.writer.prepare(
            "SELECT id, content_sanitized, summary
             FROM articles
             WHERE content_text_version < ?1
             ORDER BY content_text_version ASC, fetched_at ASC, id ASC
             LIMIT ?2",
        )?;

        let pending = stmt
            .query_map(
                rusqlite::params![
                    super::super::sqlite_article::CONTENT_TEXT_VERSION,
                    batch_limit
                ],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, Option<String>>(2)?,
                    ))
                },
            )?
            .collect::<Result<Vec<_>, _>>()?;
        let repaired_rows = pending.len();

        if pending.is_empty() {
            return Ok(0);
        }

        let tx = self.writer.unchecked_transaction()?;
        {
            let mut update = tx.prepare(
                "UPDATE articles
                 SET content_text = ?1,
                     content_text_version = ?2
                 WHERE id = ?3",
            )?;
            for (id, content_sanitized, summary) in pending {
                let content_text = super::super::sqlite_article::article_body_text(
                    &content_sanitized,
                    summary.as_deref(),
                );
                update.execute(rusqlite::params![
                    content_text,
                    super::super::sqlite_article::CONTENT_TEXT_VERSION,
                    id
                ])?;
            }
        }
        tx.commit()?;
        Ok(repaired_rows)
    }

    fn reconcile_articles_fts_contract(&self) -> DomainResult<bool> {
        const UPDATE_TRIGGER: &str = "CREATE TRIGGER articles_au
            AFTER UPDATE OF title, content_text, rowid, _rowid_, oid ON articles
            WHEN NEW.rowid IS NOT OLD.rowid OR NEW.title IS NOT OLD.title
                OR NEW.content_text IS NOT OLD.content_text
            BEGIN
                INSERT INTO articles_fts(articles_fts, rowid, title, content_sanitized)
                    VALUES ('delete', OLD.rowid, OLD.title, OLD.content_text);
                INSERT INTO articles_fts(rowid, title, content_sanitized)
                    VALUES (NEW.rowid, NEW.title, NEW.content_text);
            END";

        let has_articles_fts: bool = self.writer.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'articles_fts')",
            [],
            |row| row.get(0),
        )?;
        let has_content_text: bool = self.writer.query_row(
            "SELECT EXISTS(
                 SELECT 1
                 FROM pragma_table_info('articles')
                 WHERE name = 'content_text'
             )",
            [],
            |row| row.get(0),
        )?;
        if !has_articles_fts || !has_content_text {
            return Ok(false);
        }

        let (index_current, update_current): (bool, bool) = self.writer.query_row(
            "SELECT COUNT(*) = ?1, COUNT(*) FILTER (WHERE name = 'articles_au' AND sql = ?3) = 1
             FROM sqlite_master
             WHERE type = 'trigger'
               AND name IN ('articles_ai', 'articles_ad', 'articles_au')
               AND sql LIKE '%' || ?2 || '%'",
            rusqlite::params![
                ARTICLES_FTS_TRIGGER_COUNT,
                ARTICLES_FTS_TRIGGER_SQL_MARKER,
                UPDATE_TRIGGER
            ],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        if index_current && update_current {
            return Ok(false);
        }

        let tx = self.writer.unchecked_transaction()?;
        tx.execute_batch("DROP TRIGGER IF EXISTS articles_au")?;
        tx.execute_batch(UPDATE_TRIGGER)?;
        if !index_current {
            tx.execute_batch(
                "DROP TRIGGER IF EXISTS articles_ai;
                 DROP TRIGGER IF EXISTS articles_ad;

                 CREATE TRIGGER articles_ai AFTER INSERT ON articles BEGIN
                   INSERT INTO articles_fts(rowid, title, content_sanitized)
                     VALUES (new.rowid, new.title, new.content_text);
                 END;

                 CREATE TRIGGER articles_ad AFTER DELETE ON articles BEGIN
                   INSERT INTO articles_fts(articles_fts, rowid, title, content_sanitized)
                     VALUES ('delete', old.rowid, old.title, old.content_text);
                 END;

                 INSERT INTO articles_fts(articles_fts) VALUES ('delete-all');
                 INSERT INTO articles_fts(rowid, title, content_sanitized)
                   SELECT rowid, title, content_text FROM articles;",
            )?;
        }
        tx.commit()?;
        Ok(!index_current)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_legacy_fts_update_trigger_once_without_rebuilding_index() {
        let temp = tempfile::tempdir().unwrap();
        let db = DbManager::new(&temp.path().join("fts.db")).unwrap();
        let conn = db.writer();
        conn.execute_batch(
            "DROP TRIGGER articles_au;
             CREATE TRIGGER articles_au AFTER UPDATE OF title, content_text ON articles BEGIN
               INSERT INTO articles_fts(articles_fts, rowid, title, content_sanitized)
                 VALUES ('delete', old.rowid, old.title, old.content_text);
               INSERT INTO articles_fts(rowid, title, content_sanitized)
                 VALUES (new.rowid, new.title, new.content_text);
             END;
             INSERT INTO accounts (id, kind, name) VALUES ('a', 'Local', 'Account');
             INSERT INTO feeds (id, account_id, title, url)
               VALUES ('f', 'a', 'Feed', 'https://example.com/feed');
             INSERT INTO articles (id, feed_id, title, content_text, published_at, fetched_at)
               VALUES ('article', 'f', 'Title', 'Quantum', '2026-01-01', '2026-01-01');",
        )
        .unwrap();

        let stored_trigger = || {
            conn.query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'articles_au'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap()
        };
        let hit_count = || {
            conn.query_row(
                "SELECT COUNT(*) FROM articles_fts WHERE articles_fts MATCH 'quantum'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap()
        };
        let schema_version = || {
            conn.query_row("PRAGMA schema_version", [], |row| row.get::<_, i64>(0))
                .unwrap()
        };
        let old_trigger = stored_trigger();
        let changes_before = conn.total_changes();
        assert_eq!(hit_count(), 1);

        assert!(!db.reconcile_articles_fts_contract().unwrap());
        let new_trigger = stored_trigger();
        assert_ne!(new_trigger, old_trigger);
        assert!(new_trigger.contains("WHEN NEW.rowid IS NOT OLD.rowid"));
        assert_eq!(conn.total_changes(), changes_before);
        assert_eq!(hit_count(), 1);

        let version_after_upgrade = schema_version();
        assert!(!db.reconcile_articles_fts_contract().unwrap());
        assert_eq!(schema_version(), version_after_upgrade);
        assert_eq!(stored_trigger(), new_trigger);
        assert_eq!(conn.total_changes(), changes_before);
        assert_eq!(hit_count(), 1);
    }
}
