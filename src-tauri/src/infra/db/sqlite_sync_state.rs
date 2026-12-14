use std::collections::HashSet;

use rusqlite::{params, Connection};

use crate::domain::error::DomainResult;
use crate::domain::feed::Feed;
use crate::domain::types::{AccountId, FeedId};
use crate::repository::sync_state::{SyncState, SyncStateRepository, SyncStateScopeKey};

pub struct SqliteSyncStateRepository<'a> {
    conn: &'a Connection,
}

impl<'a> SqliteSyncStateRepository<'a> {
    pub fn new(conn: &'a Connection) -> Self {
        Self { conn }
    }

    pub fn get_local_feed(&self, feed: &Feed) -> DomainResult<Option<SyncState>> {
        if let Some(state) = self.get(
            &feed.account_id,
            SyncStateScopeKey::local_feed(&feed.id, &feed.url),
        )? {
            return Ok(Some(state));
        }

        let previous_scope = SyncStateScopeKey::previous_local_feed_url(&feed.url);
        let previous_state = match self.get(&feed.account_id, previous_scope)? {
            Some(state) => Some(state),
            None => self.get_unique_legacy_local_feed(feed)?,
        };
        Ok(previous_state.map(|mut state| {
            state.etag = None;
            state.last_modified = None;
            state
        }))
    }

    fn get_unique_legacy_local_feed(&self, feed: &Feed) -> DomainResult<Option<SyncState>> {
        let key = SyncStateScopeKey::legacy_local_feed(&feed.url);
        let Some(state) = self.get(&feed.account_id, key)? else {
            return Ok(None);
        };

        let scopes = self.legacy_local_feed_scopes(&feed.account_id)?;
        let mut matches = scopes.iter().filter(|(_, key)| *key == state.scope_key);
        let unique =
            matches.next().is_some_and(|(id, _)| *id == feed.id) && matches.next().is_none();
        Ok(unique.then_some(state))
    }

    fn legacy_local_feed_scopes(
        &self,
        account_id: &AccountId,
    ) -> DomainResult<Vec<(FeedId, String)>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, url FROM feeds WHERE account_id = ?1")?;
        let scopes = stmt
            .query_map([account_id.as_ref()], |row| {
                let url: String = row.get(1)?;
                Ok((
                    FeedId(row.get(0)?),
                    SyncStateScopeKey::legacy_local_feed(&url).as_string(),
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(scopes)
    }

    pub(super) fn delete_unshared_legacy_local_feed(&self, feed: &Feed) -> DomainResult<()> {
        let key = SyncStateScopeKey::legacy_local_feed(&feed.url).as_string();
        let parameters = params![feed.account_id.as_ref(), &key];
        let exists: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM sync_state WHERE account_id = ?1 AND scope_key = ?2)",
            parameters,
            |row| row.get(0),
        )?;
        if exists
            && !self
                .legacy_local_feed_scopes(&feed.account_id)?
                .iter()
                .any(|(id, scope_key)| *id != feed.id && *scope_key == key)
        {
            self.conn.execute(
                "DELETE FROM sync_state WHERE account_id = ?1 AND scope_key = ?2",
                parameters,
            )?;
        }
        Ok(())
    }

    pub(super) fn clear_orphaned_legacy_local_feed_validators(
        &self,
        account_id: &AccountId,
        target_url: Option<&str>,
    ) -> DomainResult<()> {
        let target_key =
            target_url.map(|url| SyncStateScopeKey::legacy_local_feed(url).as_string());
        let mut stmt = self.conn.prepare(
            "SELECT scope_key FROM sync_state
             WHERE account_id = ?1 AND scope_key GLOB 'local_feed:*'
               AND (etag IS NOT NULL OR last_modified IS NOT NULL)
               AND (?2 IS NULL OR scope_key = ?2)",
        )?;
        let legacy_keys = stmt
            .query_map(params![account_id.as_ref(), target_key], |row| {
                row.get::<_, String>(0)
            })?
            .collect::<Result<Vec<_>, _>>()?;
        if legacy_keys.is_empty() {
            return Ok(());
        }

        let active_keys: HashSet<_> = self
            .legacy_local_feed_scopes(account_id)?
            .into_iter()
            .map(|(_, key)| key)
            .collect();
        let mut clear_validators = self.conn.prepare(
            "UPDATE sync_state SET etag = NULL, last_modified = NULL
             WHERE account_id = ?1 AND scope_key = ?2",
        )?;
        for key in legacy_keys.iter().filter(|key| !active_keys.contains(*key)) {
            clear_validators.execute(params![account_id.as_ref(), key])?;
        }
        Ok(())
    }

    /// All `sync_state` rows for an account, across every scope. Not part of
    /// `SyncStateRepository`: that trait's `get` is scope-keyed; `urr
    /// sync-state show` is the only caller that needs every scope at once.
    pub fn find_all_by_account(&self, account_id: &AccountId) -> DomainResult<Vec<SyncState>> {
        let mut stmt = self.conn.prepare(
            "SELECT account_id, scope_key, timestamp_usec, continuation, etag, last_modified, last_success_at, last_error, error_count, next_retry_at FROM sync_state WHERE account_id = ?1 ORDER BY scope_key ASC",
        )?;
        let rows = stmt
            .query_map(params![account_id.0], |row| {
                Ok(SyncState {
                    account_id: AccountId(row.get(0)?),
                    scope_key: row.get(1)?,
                    timestamp_usec: row.get(2)?,
                    continuation: row.get(3)?,
                    etag: row.get(4)?,
                    last_modified: row.get(5)?,
                    last_success_at: row.get(6)?,
                    last_error: row.get(7)?,
                    error_count: row.get(8)?,
                    next_retry_at: row.get(9)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }
}

impl SyncStateRepository for SqliteSyncStateRepository<'_> {
    fn get<K>(&self, account_id: &AccountId, scope_key: K) -> DomainResult<Option<SyncState>>
    where
        K: Into<SyncStateScopeKey>,
    {
        let scope_key = scope_key.into();
        let mut stmt = self.conn.prepare(
            "SELECT account_id, scope_key, timestamp_usec, continuation, etag, last_modified, last_success_at, last_error, error_count, next_retry_at FROM sync_state WHERE account_id = ?1 AND scope_key = ?2",
        )?;
        let mut rows = stmt.query_map(params![account_id.0, scope_key.as_string()], |row| {
            Ok(SyncState {
                account_id: AccountId(row.get(0)?),
                scope_key: row.get(1)?,
                timestamp_usec: row.get(2)?,
                continuation: row.get(3)?,
                etag: row.get(4)?,
                last_modified: row.get(5)?,
                last_success_at: row.get(6)?,
                last_error: row.get(7)?,
                error_count: row.get(8)?,
                next_retry_at: row.get(9)?,
            })
        })?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    fn save(&self, state: &SyncState) -> DomainResult<()> {
        self.conn.execute(
            "INSERT INTO sync_state (account_id, scope_key, timestamp_usec, continuation, etag, last_modified, last_success_at, last_error, error_count, next_retry_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(account_id, scope_key) DO UPDATE SET
                timestamp_usec = excluded.timestamp_usec,
                continuation = excluded.continuation,
                etag = excluded.etag,
                last_modified = excluded.last_modified,
                last_success_at = excluded.last_success_at,
                last_error = excluded.last_error,
                error_count = excluded.error_count,
                next_retry_at = excluded.next_retry_at",
            params![
                state.account_id.0,
                state.scope_key,
                state.timestamp_usec,
                state.continuation,
                state.etag,
                state.last_modified,
                state.last_success_at,
                state.last_error,
                state.error_count,
                state.next_retry_at,
            ],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
