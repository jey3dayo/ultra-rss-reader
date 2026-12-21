use rusqlite::Connection;
use serde::Serialize;

use super::metadata::safe_text;
use super::protocol::Failure;
use crate::infra::db::sqlite_mute_keyword::{
    build_mute_keyword_exclusion_clause, SqliteMuteKeywordRepository,
};
use crate::repository::mute_keyword::MuteKeywordRepository;

#[derive(Serialize)]
pub(super) struct StarredArticle {
    pub(super) id: String,
    title: String,
    subscription: String,
    published_at: String,
    is_read: bool,
}

pub(super) fn list(conn: &Connection, account: &str) -> Result<Vec<StarredArticle>, Failure> {
    let mute_clause = SqliteMuteKeywordRepository::new(conn)
        .has_any()
        .map_err(|_| Failure::Unavailable)?
        .then(|| {
            build_mute_keyword_exclusion_clause(
                "a.title",
                "CASE WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '') ELSE a.content_text END",
            )
        })
        .map(|clause| format!("AND {clause}"))
        .unwrap_or_default();
    let sql = format!(
        "SELECT a.id, a.title, f.title, a.published_at, a.is_read
         FROM articles a
         JOIN feeds f ON f.id = a.feed_id
         WHERE a.account_id = ?1
           AND f.account_id = ?1
           AND a.is_starred = 1
           {mute_clause}
         ORDER BY a.id"
    );
    let mut stmt = conn.prepare(&sql).map_err(|_| Failure::Unavailable)?;
    let articles = stmt
        .query_map([account], |row| {
            Ok(StarredArticle {
                id: row.get(0)?,
                title: safe_text(row.get(1)?),
                subscription: safe_text(row.get(2)?),
                published_at: row.get(3)?,
                is_read: row.get(4)?,
            })
        })
        .map_err(|_| Failure::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| Failure::Unavailable)?;
    Ok(articles)
}
