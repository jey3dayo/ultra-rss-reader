//! Orphaned-article cleanup and aggregate queries for integrity diagnostics.

use super::*;

impl<'a> SqliteArticleRepository<'a> {
    pub fn count_orphaned_articles(&self) -> DomainResult<i64> {
        let count = self.conn.query_row(
            "SELECT COUNT(*)
             FROM articles a
             LEFT JOIN feeds f ON a.feed_id = f.id
             WHERE f.id IS NULL",
            [],
            |row| row.get(0),
        )?;
        Ok(count)
    }

    pub fn list_orphaned_article_ids(&self) -> DomainResult<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT a.id
             FROM articles a
             LEFT JOIN feeds f ON a.feed_id = f.id
             WHERE f.id IS NULL
             ORDER BY a.id ASC",
        )?;
        let ids = stmt
            .query_map([], |row| row.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(ids)
    }

    pub fn delete_orphaned_articles(&self) -> DomainResult<i64> {
        let deleted = self.conn.execute(
            "DELETE FROM articles
             WHERE NOT EXISTS (
                 SELECT 1
                 FROM feeds f
                 WHERE f.id = articles.feed_id
             )",
            [],
        )?;
        Ok(deleted as i64)
    }

    pub fn delete_orphaned_articles_by_ids(&self, article_ids: &[String]) -> DomainResult<i64> {
        let mut deleted = 0_i64;
        for article_id in article_ids {
            deleted += self.conn.execute(
                "DELETE FROM articles
                 WHERE id = ?1
                   AND NOT EXISTS (
                       SELECT 1
                       FROM feeds f
                       WHERE f.id = articles.feed_id
                   )",
                params![article_id],
            )? as i64;
        }
        Ok(deleted)
    }

    pub fn list_orphaned_feed_groups(&self) -> DomainResult<Vec<OrphanedFeedGroup>> {
        let mut stmt = self.conn.prepare(
            "SELECT
                a.feed_id,
                COUNT(*) AS article_count,
                (
                    SELECT a2.title
                    FROM articles a2
                    WHERE a2.feed_id = a.feed_id
                    ORDER BY a2.published_at DESC, a2.fetched_at DESC, a2.id DESC
                    LIMIT 1
                ) AS latest_article_title,
                (
                    SELECT a2.published_at
                    FROM articles a2
                    WHERE a2.feed_id = a.feed_id
                    ORDER BY a2.published_at DESC, a2.fetched_at DESC, a2.id DESC
                    LIMIT 1
                ) AS latest_article_published_at
            FROM articles a
            LEFT JOIN feeds f ON a.feed_id = f.id
            WHERE f.id IS NULL
            GROUP BY a.feed_id
            ORDER BY article_count DESC, latest_article_published_at DESC, a.feed_id ASC",
        )?;
        let groups = stmt
            .query_map([], |row| {
                Ok(OrphanedFeedGroup {
                    missing_feed_id: row.get(0)?,
                    article_count: row.get(1)?,
                    latest_article_title: row.get(2)?,
                    latest_article_published_at: row.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(groups)
    }
}
