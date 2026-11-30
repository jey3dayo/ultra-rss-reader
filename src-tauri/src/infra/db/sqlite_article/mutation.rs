use std::collections::HashSet;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

use super::SqliteArticleRepository;
use crate::domain::article::Article;
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::provider::is_greader_managed_feed_remote_id;
use crate::domain::types::{AccountId, ArticleId, FeedId, FolderId};
use crate::infra::db::sqlite_feed::recalculate_unread_count_with_conn;
use crate::infra::db::sqlite_mute_keyword::{
    build_mute_keyword_match_clause, SqliteMuteKeywordRepository,
};
use crate::infra::db::sqlite_pending_mutation::SqlitePendingMutationRepository;
use crate::repository::article::ArticleMutationRepository;
use crate::repository::mute_keyword::MuteKeywordRepository;
use crate::repository::pending_mutation::{
    PendingMutationAxis, PendingMutationRepository, PendingMutationType,
};

/// The single upsert of materialized `Article` rows into `articles`.
/// Does not open or commit a transaction: callers provide the transaction
/// scope, either `SqliteArticleRepository::upsert`'s own `unchecked_transaction`
/// or an existing transaction the caller already holds (e.g. local feed sync).
pub(crate) fn upsert_articles_with_conn(
    conn: &Connection,
    articles: &[Article],
) -> DomainResult<()> {
    let mut stmt = conn.prepare(
        "INSERT INTO articles (id, account_id, feed_id, remote_id, title, content_raw, content_sanitized, sanitizer_version, summary, url, author, published_at, thumbnail, is_read, is_starred, fetched_at, content_text, content_text_version)
         VALUES (?1, (SELECT account_id FROM feeds WHERE id = ?2), ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
         ON CONFLICT(id) DO UPDATE SET
           account_id = excluded.account_id,
           feed_id = excluded.feed_id,
           title = excluded.title,
           content_raw = excluded.content_raw,
           content_sanitized = excluded.content_sanitized,
           content_text = excluded.content_text,
           content_text_version = excluded.content_text_version,
           sanitizer_version = excluded.sanitizer_version,
           summary = excluded.summary,
           url = excluded.url,
           author = excluded.author,
           published_at = MIN(articles.published_at, excluded.published_at),
           thumbnail = excluded.thumbnail,
           fetched_at = excluded.fetched_at",
    )?;
    let mut affected_feeds = HashSet::new();
    let mut existing_feed_stmt = conn.prepare("SELECT feed_id FROM articles WHERE id = ?1")?;
    for article in articles {
        if let Some(feed_id) = existing_feed_stmt
            .query_row(params![article.id.0], |row| row.get::<_, String>(0))
            .optional()?
        {
            affected_feeds.insert(feed_id);
        }
        affected_feeds.insert(article.feed_id.0.clone());
        stmt.execute(params![
            article.id.0,
            article.feed_id.0,
            article.remote_id,
            article.title,
            article.content_raw,
            article.content_sanitized,
            article.sanitizer_version,
            article.summary,
            article.url,
            article.author,
            article.published_at.to_rfc3339(),
            article.thumbnail,
            article.is_read,
            article.is_starred,
            article.fetched_at.to_rfc3339(),
            article_body_text(&article.content_sanitized, article.summary.as_deref()),
            CONTENT_TEXT_VERSION,
        ])?;
    }

    for feed_id in affected_feeds {
        conn.execute(
            "UPDATE feeds
             SET last_seen_article_at = (
                 SELECT CASE
                     WHEN latest IS NULL THEN last_seen_unstored_article_at
                     WHEN julianday(last_seen_unstored_article_at) > julianday(latest)
                         THEN last_seen_unstored_article_at
                     ELSE latest
                 END
                 FROM (SELECT MAX(published_at) AS latest FROM articles WHERE feed_id = ?1)
             )
             WHERE id = ?1",
            params![feed_id],
        )?;
    }
    Ok(())
}

/// Records activity observed without materializing an article, preserving it across later upserts.
pub(crate) fn record_feed_last_seen_article_at_with_conn(
    conn: &Connection,
    feed_id: &FeedId,
    published_at: &chrono::DateTime<Utc>,
) -> DomainResult<()> {
    conn.execute(
        "UPDATE feeds
         SET last_seen_article_at = CASE
                 WHEN last_seen_article_at IS NULL OR julianday(last_seen_article_at) < julianday(?2)
                     THEN ?2 ELSE last_seen_article_at END,
             last_seen_unstored_article_at = CASE
                 WHEN last_seen_unstored_article_at IS NULL
                     OR julianday(last_seen_unstored_article_at) < julianday(?2)
                     THEN ?2 ELSE last_seen_unstored_article_at END
         WHERE id = ?1",
        params![feed_id.0, published_at.to_rfc3339()],
    )?;
    Ok(())
}

/// Version of the `article_body_text` derivation last applied to a row,
/// stored in `articles.content_text_version`. Every write path that stores a
/// derived `content_text` stamps this version, so the startup repair can
/// select only rows derived by an older pipeline instead of rescanning rows
/// whose text is legitimately empty. Bump when the derivation changes; V33
/// stamped rows with non-empty stored text as version 1.
pub(in crate::infra::db) const CONTENT_TEXT_VERSION: u32 = 1;

pub(in crate::infra::db) fn article_body_text(value: &str, summary: Option<&str>) -> String {
    if value.trim().is_empty() {
        summary.unwrap_or("").to_string()
    } else {
        crate::infra::sanitizer::extract_visible_text(value)
    }
}

pub(crate) fn mark_muted_unread_as_read_with_conn(
    conn: &Connection,
    account_id: &AccountId,
    candidate_ids: Option<&[ArticleId]>,
) -> DomainResult<usize> {
    let scope = candidate_ids
        .map(MutedUnreadCandidateScope::ArticleIds)
        .unwrap_or(MutedUnreadCandidateScope::Account);
    mark_muted_unread_as_read_with_scope(conn, account_id, scope)
}

pub(crate) fn mark_muted_unread_as_read_for_feed_with_conn(
    conn: &Connection,
    account_id: &AccountId,
    feed_id: &FeedId,
) -> DomainResult<usize> {
    mark_muted_unread_as_read_with_scope(conn, account_id, MutedUnreadCandidateScope::Feed(feed_id))
}

enum MutedUnreadCandidateScope<'a> {
    Account,
    Feed(&'a FeedId),
    ArticleIds(&'a [ArticleId]),
}

fn mark_muted_unread_as_read_with_scope(
    conn: &Connection,
    account_id: &AccountId,
    scope: MutedUnreadCandidateScope<'_>,
) -> DomainResult<usize> {
    let auto_mark_read_enabled = conn
        .query_row(
            "SELECT value FROM preferences WHERE key = 'mute_auto_mark_read'",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()?
        .is_some_and(|value| value == "true");

    if !auto_mark_read_enabled || !SqliteMuteKeywordRepository::new(conn).has_any()? {
        return Ok(0);
    }

    if matches!(scope, MutedUnreadCandidateScope::ArticleIds([])) {
        return Ok(0);
    }

    let match_clause = build_mute_keyword_match_clause(
        "a.title",
        "CASE WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '') ELSE a.content_text END",
    );

    let (scope_clause, params): (String, Vec<&dyn rusqlite::ToSql>) = match scope {
        MutedUnreadCandidateScope::Account => ("".to_string(), vec![&account_id.0]),
        MutedUnreadCandidateScope::Feed(feed_id) => (
            "AND a.feed_id = ?2".to_string(),
            vec![&account_id.0, &feed_id.0],
        ),
        MutedUnreadCandidateScope::ArticleIds(ids) => {
            let placeholders = ids
                .iter()
                .enumerate()
                .map(|(index, _)| format!("?{}", index + 2))
                .collect::<Vec<_>>()
                .join(", ");
            let mut params: Vec<&dyn rusqlite::ToSql> = vec![&account_id.0];
            for id in ids {
                params.push(&id.0);
            }
            (format!("AND a.id IN ({placeholders})"), params)
        }
    };
    let sql = format!(
        "SELECT a.id, a.feed_id, a.remote_id, acc.kind, f.account_id, f.remote_id
         FROM articles a
         JOIN feeds f ON a.feed_id = f.id
         JOIN accounts acc ON f.account_id = acc.id
         WHERE f.account_id = ?1
           AND a.is_read = 0
           {scope_clause}
           AND {match_clause}"
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params.as_slice(), |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, Option<String>>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    if rows.is_empty() {
        return Ok(0);
    }

    {
        let mut update_stmt = conn.prepare("UPDATE articles SET is_read = 1 WHERE id = ?1")?;
        for (article_id, _, _, _, _, _) in &rows {
            update_stmt.execute(params![article_id])?;
        }
    }

    {
        let mut pending_remote_entry_ids = Vec::new();
        let mut seen_pending_remote_entry_ids = HashSet::new();
        for (_, _, remote_entry_id, account_kind, _, feed_remote_id) in &rows {
            let Some(remote_entry_id) = remote_entry_id else {
                continue;
            };
            let supports_remote_mutations = matches!(account_kind.as_str(), "FreshRss")
                && is_greader_managed_feed_remote_id(feed_remote_id.as_deref());
            if supports_remote_mutations
                && seen_pending_remote_entry_ids.insert(remote_entry_id.clone())
            {
                pending_remote_entry_ids.push(remote_entry_id.clone());
            }
        }

        let pending_repo = SqlitePendingMutationRepository::new(conn);
        pending_repo.delete_by_account_remote_entry_ids_and_axis(
            account_id,
            &pending_remote_entry_ids,
            PendingMutationAxis::ReadState,
        )?;

        let mut insert_pending_stmt = conn.prepare(
            "INSERT INTO pending_mutations (account_id, mutation_type, remote_entry_id, created_at)
             VALUES (?1, ?2, ?3, ?4)",
        )?;
        let now = Utc::now().to_rfc3339();

        for remote_entry_id in pending_remote_entry_ids {
            insert_pending_stmt.execute(params![
                account_id.0,
                PendingMutationType::MarkRead.as_str(),
                remote_entry_id,
                now.clone(),
            ])?;
        }
    }

    {
        let mut feed_ids = rows
            .iter()
            .map(|(_, feed_id, _, _, _, _)| feed_id.clone())
            .collect::<Vec<_>>();
        feed_ids.sort();
        feed_ids.dedup();
        for feed_id in &feed_ids {
            recalculate_unread_count_with_conn(conn, &FeedId(feed_id.clone()))?;
        }
    }

    Ok(rows.len())
}

impl ArticleMutationRepository for SqliteArticleRepository<'_> {
    fn upsert(&self, articles: &[Article]) -> DomainResult<()> {
        let tx = self.conn.unchecked_transaction()?;
        upsert_articles_with_conn(&tx, articles)?;
        tx.commit()?;
        Ok(())
    }

    fn reassign_ids(&self, pairs: &[(ArticleId, ArticleId)]) -> DomainResult<()> {
        if pairs.is_empty() {
            return Ok(());
        }
        let tx = self.conn.unchecked_transaction()?;
        for (old_id, new_id) in pairs {
            tx.execute(
                "UPDATE article_tags SET article_id = ?1 WHERE article_id = ?2",
                params![new_id.0, old_id.0],
            )?;
            tx.execute(
                "UPDATE article_view_history SET article_id = ?1 WHERE article_id = ?2",
                params![new_id.0, old_id.0],
            )?;
            tx.execute(
                "UPDATE articles SET id = ?1 WHERE id = ?2",
                params![new_id.0, old_id.0],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    fn mark_as_read(&self, id: &ArticleId, read: bool) -> DomainResult<()> {
        let affected_rows = self.conn.execute(
            "UPDATE articles SET is_read = ?1 WHERE id = ?2",
            params![read, id.0],
        )?;
        require_article_row_affected(affected_rows, id)
    }

    fn mark_many_as_read(&self, ids: &[ArticleId]) -> DomainResult<()> {
        if ids.is_empty() {
            return Ok(());
        }
        let tx = self.conn.unchecked_transaction()?;
        {
            let mut stmt = tx.prepare("UPDATE articles SET is_read = 1 WHERE id = ?1")?;
            for id in ids {
                stmt.execute(params![id.0])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    fn mark_muted_unread_as_read(
        &self,
        account_id: &AccountId,
        candidate_ids: Option<&[ArticleId]>,
    ) -> DomainResult<usize> {
        let tx = self.conn.unchecked_transaction()?;
        let changed = mark_muted_unread_as_read_with_conn(&tx, account_id, candidate_ids)?;
        tx.commit()?;
        Ok(changed)
    }

    fn mark_feed_as_read(&self, feed_id: &FeedId) -> DomainResult<u64> {
        let updated = self.conn.execute(
            "UPDATE articles SET is_read = 1 WHERE feed_id = ?1 AND is_read = 0",
            params![feed_id.0],
        )?;
        Ok(updated as u64)
    }

    fn mark_folder_as_read(&self, folder_id: &FolderId) -> DomainResult<u64> {
        let updated = self.conn.execute(
            "UPDATE articles SET is_read = 1 WHERE feed_id IN (SELECT id FROM feeds WHERE folder_id = ?1) AND is_read = 0",
            params![folder_id.0],
        )?;
        Ok(updated as u64)
    }

    fn mark_as_starred(&self, id: &ArticleId, starred: bool) -> DomainResult<()> {
        let affected_rows = self.conn.execute(
            "UPDATE articles SET is_starred = ?1 WHERE id = ?2",
            params![starred, id.0],
        )?;
        require_article_row_affected(affected_rows, id)
    }
}

fn require_article_row_affected(rows_affected: usize, id: &ArticleId) -> DomainResult<()> {
    if rows_affected == 0 {
        return Err(DomainError::Validation(format!(
            "Article not found: {}",
            id.as_ref()
        )));
    }
    Ok(())
}
