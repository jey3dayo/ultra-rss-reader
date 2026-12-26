use rusqlite::{params, Connection, OptionalExtension};

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed::{feed_url_identity, Feed};
use crate::domain::site_domain::{
    classify_source_kind, normalize_site_domain, SiteDomainApproval, SourceKind,
    PROVENANCE_UNKNOWN, PROVENANCE_USER_CONFIRMED, SOURCE_KIND_PUBLISHER, SOURCE_KIND_UNKNOWN,
};
use crate::domain::types::{AccountId, FeedId, FolderId};
use crate::infra::db::sqlite_mute_keyword::SqliteMuteKeywordRepository;
use crate::infra::db::sqlite_sync_state::SqliteSyncStateRepository;
use crate::repository::feed::FeedRepository;
use crate::repository::mute_keyword::MuteKeywordRepository;
use crate::repository::sync_state::SyncStateScopeKey;

mod mapping;
#[cfg(test)]
mod tests;
mod unread;

use mapping::{normalize_unread_count, row_to_feed};
pub(crate) use unread::{
    recalculate_unread_count_with_conn, recalculate_unread_counts_with_conn,
    unread_counts_for_feed_ids_with_conn,
};

pub struct SqliteFeedRepository<'a> {
    conn: &'a Connection,
}

impl<'a> SqliteFeedRepository<'a> {
    pub fn new(conn: &'a Connection) -> Self {
        Self { conn }
    }

    pub(crate) fn has_feeds_for_account(&self, account_id: &str) -> DomainResult<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM feeds WHERE account_id = ?1)",
            params![account_id],
            |row| row.get::<_, bool>(0),
        )?)
    }

    pub(crate) fn has_feed_with_url_identity(
        &self,
        account_id: &AccountId,
        url: &str,
        excluded_feed_id: Option<&FeedId>,
    ) -> DomainResult<bool> {
        let Some(key) = feed_url_identity(url) else {
            return Ok(self
                .find_by_url(account_id, url)?
                .is_some_and(|feed| Some(&feed.id) != excluded_feed_id));
        };

        let mut stmt = self
            .conn
            .prepare("SELECT url FROM feeds WHERE account_id = ?1 AND id IS NOT ?2")?;
        let mut rows = stmt.query(params![account_id.0, excluded_feed_id.map(|id| &id.0)])?;
        while let Some(row) = rows.next()? {
            let stored_url: &str = row.get_ref(0)?.as_str().map_err(rusqlite::Error::from)?;
            if feed_url_identity(stored_url).as_deref() == Some(key.as_str()) {
                return Ok(true);
            }
        }
        Ok(false)
    }

    fn delete_feed_sync_state(&self, feed: &Feed) -> DomainResult<()> {
        self.conn.execute(
            "DELETE FROM sync_state WHERE account_id = ?1 AND scope_key IN (?2, ?3)",
            params![
                feed.account_id.0,
                SyncStateScopeKey::local_feed(&feed.id, &feed.url).as_string(),
                SyncStateScopeKey::previous_local_feed_url(&feed.url).as_string(),
            ],
        )?;
        SqliteSyncStateRepository::new(self.conn).delete_unshared_legacy_local_feed(feed)
    }

    fn validate_display_mode(name: &str, mode: &str) -> DomainResult<()> {
        if matches!(mode, "inherit" | "on" | "off") {
            Ok(())
        } else {
            Err(DomainError::Validation(format!(
                "invalid feed {name}: {mode}"
            )))
        }
    }

    fn validate_display_modes(reader_mode: &str, web_preview_mode: &str) -> DomainResult<()> {
        Self::validate_display_mode("reader mode", reader_mode)?;
        Self::validate_display_mode("web preview mode", web_preview_mode)
    }

    fn load_conflicting_provenance(
        &self,
        feed: &Feed,
    ) -> DomainResult<Option<(String, Option<String>)>> {
        let existing = self
            .conn
            .query_row(
                "SELECT url, public_site_domain FROM feeds
                 WHERE id = ?1
                    OR (account_id = ?2 AND url = ?3)
                    OR (account_id = ?2 AND remote_id IS NOT NULL AND remote_id = ?4)
                 ORDER BY CASE
                    WHEN id = ?1 THEN 0
                    WHEN account_id = ?2 AND url = ?3 THEN 1
                    ELSE 2
                 END
                 LIMIT 1",
                params![feed.id.0, feed.account_id.0, feed.url, feed.remote_id],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?)),
            )
            .optional()?;
        Ok(existing)
    }

    fn preserved_provenance(
        existing: Option<&(String, Option<String>)>,
        feed: &Feed,
    ) -> (&'static str, &'static str, Option<String>) {
        let candidate = normalize_site_domain(&feed.site_url);
        let keep = candidate.is_some()
            && existing.is_some_and(|(url, public_site_domain)| {
                url == &feed.url && public_site_domain.as_deref() == candidate.as_deref()
            });
        if keep {
            (SOURCE_KIND_PUBLISHER, PROVENANCE_USER_CONFIRMED, candidate)
        } else {
            (SOURCE_KIND_UNKNOWN, PROVENANCE_UNKNOWN, None)
        }
    }

    pub(crate) fn site_domain_approval(
        &self,
        feed_id: &FeedId,
    ) -> DomainResult<Option<SiteDomainApproval>> {
        Ok(self
            .conn
            .query_row(
                "SELECT id, url, site_url, source_kind, source_provenance, public_site_domain
                 FROM feeds WHERE id = ?1",
                params![feed_id.0],
                |row| {
                    Ok(SiteDomainApproval {
                        feed_id: row.get(0)?,
                        feed_url: row.get(1)?,
                        site_url: row.get(2)?,
                        source_kind: row.get(3)?,
                        source_provenance: row.get(4)?,
                        public_site_domain: row.get(5)?,
                    })
                },
            )
            .optional()?)
    }

    pub(crate) fn set_site_domain_approval(
        &self,
        feed_id: &FeedId,
        approved: bool,
        expected_candidate_domain: Option<&str>,
    ) -> DomainResult<Option<SiteDomainApproval>> {
        let Some(current) = self.site_domain_approval(feed_id)? else {
            return Ok(None);
        };
        if approved {
            if classify_source_kind(&current.feed_url) == SourceKind::Transform {
                return Err(DomainError::Validation(
                    "Transform-service feeds cannot be published".to_string(),
                ));
            }
            let candidate = current.candidate_domain().ok_or_else(|| {
                DomainError::Validation("Feed has no publishable site domain".to_string())
            })?;
            // The user confirmed the domain shown in the dialog; reject if the candidate changed since.
            if expected_candidate_domain != Some(candidate.as_str()) {
                return Err(DomainError::Validation(
                    "Site domain candidate changed; review the current domain before approving"
                        .to_string(),
                ));
            }
            self.conn.execute(
                "UPDATE feeds
                 SET source_kind = ?1, source_provenance = ?2, public_site_domain = ?3
                 WHERE id = ?4",
                params![
                    SOURCE_KIND_PUBLISHER,
                    PROVENANCE_USER_CONFIRMED,
                    candidate,
                    feed_id.0
                ],
            )?;
        } else {
            self.conn.execute(
                "UPDATE feeds
                 SET source_kind = ?1, source_provenance = ?2, public_site_domain = NULL
                 WHERE id = ?3",
                params![SOURCE_KIND_UNKNOWN, PROVENANCE_UNKNOWN, feed_id.0],
            )?;
        }
        self.site_domain_approval(feed_id)
    }

    fn validate_folder_account(&self, feed: &Feed) -> DomainResult<()> {
        let Some(folder_id) = &feed.folder_id else {
            return Ok(());
        };

        let belongs_to_account: bool = self.conn.query_row(
            "SELECT EXISTS(
                SELECT 1
                  FROM folders
                 WHERE id = ?1
                   AND account_id = ?2
            )",
            params![folder_id.0, feed.account_id.0],
            |row| row.get::<_, i64>(0).map(|exists| exists != 0),
        )?;

        if !belongs_to_account {
            return Err(DomainError::Validation(
                "feed folder does not belong to feed account".to_string(),
            ));
        }

        Ok(())
    }
}

const SELECT_COLS: &str = "id, account_id, folder_id, remote_id, title, url, site_url, icon, icon_url, unread_count, reader_mode, web_preview_mode, created_at";

impl FeedRepository for SqliteFeedRepository<'_> {
    fn find_by_account(&self, account_id: &AccountId) -> DomainResult<Vec<Feed>> {
        let sql = if !SqliteMuteKeywordRepository::new(self.conn).has_any()? {
            format!(
                "SELECT {SELECT_COLS} FROM feeds WHERE account_id = ?1 ORDER BY title COLLATE NOCASE, id"
            )
        } else {
            "SELECT
                    f.id,
                    f.account_id,
                    f.folder_id,
                    f.remote_id,
                    f.title,
                    f.url,
                    f.site_url,
                    f.icon,
                    f.icon_url,
                    (
                        SELECT COUNT(*)
                        FROM articles a
                        WHERE a.feed_id = f.id
                          AND a.is_read = 0
                          AND NOT EXISTS (SELECT 1 FROM article_mute_matches WHERE article_id = a.id)
                    ) AS unread_count,
                    f.reader_mode,
                    f.web_preview_mode,
                    f.created_at
                 FROM feeds f
                 WHERE f.account_id = ?1
                 ORDER BY f.title COLLATE NOCASE, f.id"
                .to_string()
        };
        let mut stmt = self.conn.prepare(&sql)?;
        let feeds = stmt
            .query_map(params![account_id.0], row_to_feed)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(feeds)
    }

    fn find_by_id(&self, feed_id: &FeedId) -> DomainResult<Option<Feed>> {
        let sql = format!("SELECT {SELECT_COLS} FROM feeds WHERE id = ?1");
        let mut stmt = self.conn.prepare(&sql)?;
        let mut rows = stmt.query_map(params![feed_id.0], row_to_feed)?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    fn save(&self, feed: &Feed) -> DomainResult<()> {
        self.validate_folder_account(feed)?;
        Self::validate_display_modes(&feed.reader_mode, &feed.web_preview_mode)?;
        let existing = self.load_conflicting_provenance(feed)?;
        let (source_kind, source_provenance, public_site_domain) =
            Self::preserved_provenance(existing.as_ref(), feed);

        self.conn.execute(
            "INSERT INTO feeds (id, account_id, folder_id, remote_id, title, url, site_url, icon, icon_url, unread_count, reader_mode, web_preview_mode, source_kind, source_provenance, public_site_domain)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
             ON CONFLICT(id) DO UPDATE SET
               folder_id = excluded.folder_id,
               remote_id = excluded.remote_id,
               title = excluded.title,
               url = excluded.url,
               site_url = excluded.site_url,
               icon = excluded.icon,
               icon_url = excluded.icon_url,
               unread_count = excluded.unread_count,
               reader_mode = excluded.reader_mode,
               web_preview_mode = excluded.web_preview_mode,
               source_kind = excluded.source_kind,
               source_provenance = excluded.source_provenance,
               public_site_domain = excluded.public_site_domain
             ON CONFLICT(account_id, url) DO UPDATE SET
               folder_id = excluded.folder_id,
               remote_id = CASE
                 WHEN excluded.remote_id IS NULL THEN NULL
                 WHEN NOT EXISTS (
                   SELECT 1
                     FROM feeds AS conflicting_remote
                    WHERE conflicting_remote.account_id = feeds.account_id
                      AND conflicting_remote.remote_id = excluded.remote_id
                      AND conflicting_remote.id <> feeds.id
                 ) THEN excluded.remote_id
                 ELSE feeds.remote_id
               END,
               title = excluded.title,
               site_url = excluded.site_url,
               icon = excluded.icon,
               icon_url = excluded.icon_url,
               unread_count = excluded.unread_count,
               source_kind = excluded.source_kind,
               source_provenance = excluded.source_provenance,
               public_site_domain = excluded.public_site_domain
             ON CONFLICT(account_id, remote_id) DO UPDATE SET
               folder_id = excluded.folder_id,
               url = excluded.url,
               icon = excluded.icon,
               icon_url = excluded.icon_url,
               unread_count = excluded.unread_count,
               source_kind = excluded.source_kind,
               source_provenance = excluded.source_provenance,
               public_site_domain = excluded.public_site_domain",
            params![
                feed.id.0,
                feed.account_id.0,
                feed.folder_id.as_ref().map(|f| &f.0),
                feed.remote_id,
                feed.title,
                feed.url,
                feed.site_url,
                feed.icon,
                feed.icon_url,
                normalize_unread_count(i64::from(feed.unread_count)),
                feed.reader_mode,
                feed.web_preview_mode,
                source_kind,
                source_provenance,
                public_site_domain,
            ],
        )?;
        Ok(())
    }

    fn update_unread_count(&self, feed_id: &FeedId, count: i32) -> DomainResult<()> {
        self.conn.execute(
            "UPDATE feeds SET unread_count = ?1 WHERE id = ?2",
            params![normalize_unread_count(i64::from(count)), feed_id.0],
        )?;
        Ok(())
    }

    fn recalculate_unread_count(&self, feed_id: &FeedId) -> DomainResult<i32> {
        recalculate_unread_count_with_conn(self.conn, feed_id)
    }

    fn recalculate_unread_counts(&self, feed_ids: &[FeedId]) -> DomainResult<()> {
        recalculate_unread_counts_with_conn(self.conn, feed_ids)
    }

    fn find_by_remote_id(
        &self,
        account_id: &AccountId,
        remote_id: &str,
    ) -> DomainResult<Option<Feed>> {
        let sql =
            format!("SELECT {SELECT_COLS} FROM feeds WHERE account_id = ?1 AND remote_id = ?2");
        let mut stmt = self.conn.prepare(&sql)?;
        let mut rows = stmt.query_map(params![account_id.0, remote_id], row_to_feed)?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    fn find_by_url(&self, account_id: &AccountId, url: &str) -> DomainResult<Option<Feed>> {
        let sql = format!("SELECT {SELECT_COLS} FROM feeds WHERE account_id = ?1 AND url = ?2");
        let mut stmt = self.conn.prepare(&sql)?;
        let mut rows = stmt.query_map(params![account_id.0, url], row_to_feed)?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    fn delete(&self, feed_id: &FeedId) -> DomainResult<()> {
        let transaction = self
            .conn
            .is_autocommit()
            .then(|| self.conn.unchecked_transaction())
            .transpose()?;
        let feed = self.find_by_id(feed_id)?;
        let affected_rows = self
            .conn
            .execute("DELETE FROM feeds WHERE id = ?1", params![feed_id.0])?;
        if affected_rows == 0 {
            return Err(DomainError::Validation("feed not found".to_string()));
        }
        if let Some(feed) = feed {
            self.delete_feed_sync_state(&feed)?;
            SqliteSyncStateRepository::new(self.conn)
                .clear_orphaned_legacy_local_feed_validators(&feed.account_id, None)?;
        }
        if let Some(transaction) = transaction {
            transaction.commit()?;
        }
        Ok(())
    }

    fn discard_failed_subscription(&self, feed_id: &FeedId) -> DomainResult<()> {
        let feed = self.find_by_id(feed_id)?;
        let previous_removed_at: Option<String> = match &feed {
            Some(feed) => self
                .conn
                .query_row(
                    "SELECT removed_at FROM local_sync_tombstones
                     WHERE kind = 'feed' AND account_id = ?1 AND key = ?2",
                    params![feed.account_id.0, feed.url],
                    |row| row.get(0),
                )
                .optional()?,
            None => None,
        };
        self.delete(feed_id)?;
        if let Some(feed) = feed {
            match previous_removed_at {
                Some(removed_at) => self.conn.execute(
                    "INSERT OR REPLACE INTO local_sync_tombstones (kind, account_id, key, key2, removed_at)
                     VALUES ('feed', ?1, ?2, '', ?3)",
                    params![feed.account_id.0, feed.url, removed_at],
                )?,
                None => self.conn.execute(
                    "DELETE FROM local_sync_tombstones
                     WHERE kind = 'feed' AND account_id = ?1 AND key = ?2",
                    params![feed.account_id.0, feed.url],
                )?,
            };
        }
        Ok(())
    }

    fn rename(&self, feed_id: &FeedId, title: &str) -> DomainResult<()> {
        let affected_rows = self.conn.execute(
            "UPDATE feeds SET title = ?1 WHERE id = ?2",
            params![title, feed_id.0],
        )?;
        if affected_rows == 0 {
            return Err(DomainError::Validation("feed not found".to_string()));
        }
        Ok(())
    }

    fn update_url(&self, feed_id: &FeedId, url: &str) -> DomainResult<()> {
        let transaction = self
            .conn
            .is_autocommit()
            .then(|| self.conn.unchecked_transaction())
            .transpose()?;
        let feed = self
            .find_by_id(feed_id)?
            .ok_or_else(|| DomainError::Validation("feed not found".to_string()))?;
        let url_changed = feed.url != url;
        if url_changed {
            SqliteSyncStateRepository::new(self.conn)
                .clear_orphaned_legacy_local_feed_validators(&feed.account_id, Some(url))?;
        }
        if url_changed {
            self.conn.execute(
                "UPDATE feeds
                 SET url = ?1, remote_id = ?1,
                     source_kind = ?3, source_provenance = ?4, public_site_domain = NULL
                 WHERE id = ?2",
                params![url, feed_id.0, SOURCE_KIND_UNKNOWN, PROVENANCE_UNKNOWN],
            )?;
        } else {
            self.conn.execute(
                "UPDATE feeds SET url = ?1, remote_id = ?1 WHERE id = ?2",
                params![url, feed_id.0],
            )?;
        }
        if url_changed {
            self.delete_feed_sync_state(&feed)?;
        }
        if let Some(transaction) = transaction {
            transaction.commit()?;
        }
        Ok(())
    }

    fn update_folder(&self, feed_id: &FeedId, folder_id: Option<&FolderId>) -> DomainResult<()> {
        let affected_rows = self.conn.execute(
            "UPDATE feeds
             SET folder_id = ?1
             WHERE id = ?2
               AND (
                 ?1 IS NULL
                 OR EXISTS (
                   SELECT 1
                   FROM folders
                   WHERE folders.id = ?1
                     AND folders.account_id = feeds.account_id
                 )
               )",
            params![folder_id.map(|f| &f.0), feed_id.0],
        )?;
        if affected_rows == 0 {
            return Err(DomainError::Validation(
                "feed not found or folder does not belong to feed account".to_string(),
            ));
        }
        Ok(())
    }

    fn update_display_settings(
        &self,
        feed_id: &FeedId,
        reader_mode: &str,
        web_preview_mode: &str,
    ) -> DomainResult<()> {
        Self::validate_display_modes(reader_mode, web_preview_mode)?;

        let affected_rows = self.conn.execute(
            "UPDATE feeds SET reader_mode = ?1, web_preview_mode = ?2 WHERE id = ?3",
            params![reader_mode, web_preview_mode, feed_id.0],
        )?;
        if affected_rows == 0 {
            return Err(DomainError::Validation("feed not found".to_string()));
        }
        Ok(())
    }
}
