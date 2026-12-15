mod feed_tagged;

use super::*;

use crate::domain::error::DomainError;
use crate::repository::article::{
    ArticleSearchLocation, ArticleSearchMode, ArticleSearchScope,
    MAX_ARTICLE_SEARCH_RETAINED_ARTICLE_IDS,
};
use rusqlite::types::Value;
use rusqlite::{params_from_iter, OptionalExtension};

const SQLITE_MAX_LIKE_PATTERN_BYTES: usize = 50_000;
const MAX_TRIGRAM_QUERY_TERMS: usize = 128;
const SMALL_SEARCH_SCOPE_ARTICLE_LIMIT: i64 = 128;

pub(super) struct SearchSqlScope {
    feed_tag_ids_json: Option<String>,
    location: ArticleSearchLocation,
    mode: ArticleSearchMode,
    retained_article_ids_json: Option<String>,
}

struct SearchRequest<'a> {
    account_id: &'a AccountId,
    query: &'a str,
    pagination: &'a Pagination,
    scope: Option<&'a SearchSqlScope>,
    select_cols_prefixed: &'a str,
    mute_clause: &'a str,
}

impl SearchSqlScope {
    pub(super) fn from_scope(scope: Option<&ArticleSearchScope>) -> DomainResult<Option<Self>> {
        scope.map(Self::new).transpose()
    }

    fn new(scope: &ArticleSearchScope) -> DomainResult<Self> {
        if scope.retained_article_ids.len() > MAX_ARTICLE_SEARCH_RETAINED_ARTICLE_IDS {
            return Err(DomainError::Validation(format!(
                "Article search may retain at most {MAX_ARTICLE_SEARCH_RETAINED_ARTICLE_IDS} article IDs"
            )));
        }
        let retained_article_ids_json = if scope.mode == ArticleSearchMode::All
            || scope.retained_article_ids.is_empty()
        {
            None
        } else {
            let ids = scope
                .retained_article_ids
                .iter()
                .map(|article_id| article_id.0.as_str())
                .collect::<Vec<_>>();
            Some(serde_json::to_string(&ids).map_err(|error| {
                DomainError::Validation(format!("Article search retained IDs are invalid: {error}"))
            })?)
        };
        Ok(Self {
            feed_tag_ids_json: None,
            location: scope.location.clone(),
            mode: scope.mode,
            retained_article_ids_json,
        })
    }
}

pub(super) fn search_mute_clause() -> String {
    build_mute_keyword_exclusion_clause(
        "a.title",
        "CASE WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '') ELSE a.content_text END",
    )
}

fn quote_fts_term(term: &str) -> String {
    format!("\"{}\"", term.replace('"', "\"\""))
}

pub(super) fn build_fts_query(query: &str) -> Option<String> {
    let terms = query
        .split_whitespace()
        .filter(|term| !term.is_empty())
        .map(quote_fts_term)
        .collect::<Vec<_>>();
    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" "))
    }
}

fn build_trigram_query(query: &str) -> Option<String> {
    let chars = query
        .chars()
        .take(MAX_TRIGRAM_QUERY_TERMS + 2)
        .collect::<Vec<_>>();
    let terms = chars
        .windows(3)
        .map(|window| quote_fts_term(&window.iter().collect::<String>()))
        .collect::<Vec<_>>();
    (!terms.is_empty()).then(|| terms.join(" "))
}

pub(super) fn escaped_like_pattern(query: &str) -> String {
    let escaped_query = query
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped_query}%")
}

fn append_text_parameter(
    values: &mut Vec<Value>,
    next_parameter: &mut usize,
    value: &str,
) -> String {
    let placeholder = format!("?{}", *next_parameter);
    *next_parameter += 1;
    values.push(Value::Text(value.to_string()));
    placeholder
}

fn append_search_scope_filters(
    scope: Option<&SearchSqlScope>,
    values: &mut Vec<Value>,
    next_parameter: &mut usize,
) -> String {
    let Some(scope) = scope else {
        return String::new();
    };

    let mut filters = Vec::new();
    let location_filter = match &scope.location {
        ArticleSearchLocation::Account => None,
        ArticleSearchLocation::Feed(feed_id) => Some(format!(
            "a.feed_id = {}",
            append_text_parameter(values, next_parameter, &feed_id.0)
        )),
        ArticleSearchLocation::Folder(folder_id) => Some(format!(
            "f.folder_id = {}",
            append_text_parameter(values, next_parameter, &folder_id.0)
        )),
        ArticleSearchLocation::Tag(tag_id) => Some(format!(
            "a.id IN (SELECT article_id FROM article_tags WHERE tag_id = {})",
            append_text_parameter(values, next_parameter, &tag_id.0)
        )),
    };
    if let Some(filter) = location_filter {
        filters.push(filter);
    }

    if let Some(ids) = &scope.feed_tag_ids_json {
        let parameter = append_text_parameter(values, next_parameter, ids);
        filters.push(format!(
            "a.account_id = f.account_id AND EXISTS (
                SELECT 1 FROM feed_tag_links l
                WHERE l.account_id = f.account_id AND l.feed_id = f.id
                  AND l.tag_id IN (SELECT value FROM json_each({parameter}))
            )"
        ));
    }

    let status_filter = match scope.mode {
        ArticleSearchMode::All => None,
        ArticleSearchMode::Unread => Some("a.is_read = 0"),
        ArticleSearchMode::Starred => Some("a.is_starred = 1"),
        ArticleSearchMode::UnreadStarred => Some("a.is_read = 0 AND a.is_starred = 1"),
    };
    if let Some(status_filter) = status_filter {
        if let Some(retained_ids_json) = &scope.retained_article_ids_json {
            let retained_ids_parameter =
                append_text_parameter(values, next_parameter, retained_ids_json);
            filters.push(format!(
                "({status_filter} OR a.id IN (SELECT value FROM json_each({retained_ids_parameter})))"
            ));
        } else {
            filters.push(status_filter.to_string());
        }
    }

    if filters.is_empty() {
        String::new()
    } else {
        format!("AND {}", filters.join(" AND "))
    }
}

fn build_search_fts_sql_with_scope(
    select_cols_prefixed: &str,
    mute_clause: &str,
    scope_clause: &str,
    feed_first_fts: bool,
) -> String {
    let fts_join = if feed_first_fts {
        "CROSS JOIN articles_fts fts ON a.rowid = fts.rowid"
    } else {
        "JOIN articles_fts fts ON a.rowid = fts.rowid"
    };
    format!(
        "WITH matched(article_id, published_at, fetched_at) AS (
           SELECT a.id, a.published_at, a.fetched_at FROM articles a
           JOIN feeds f ON a.feed_id = f.id
           {fts_join}
           WHERE f.account_id = ?1
             AND articles_fts MATCH ?2
             {scope_clause}
             AND {mute_clause}
         )
         SELECT {select_cols_prefixed} FROM articles a
         JOIN matched m ON m.article_id = a.id
         ORDER BY m.published_at DESC, m.fetched_at DESC, m.article_id DESC
         LIMIT ?3 OFFSET ?4"
    )
}

#[cfg(test)]
pub(super) fn build_search_fts_sql(select_cols_prefixed: &str, mute_clause: &str) -> String {
    build_search_fts_sql_with_scope(select_cols_prefixed, mute_clause, "", false)
}

#[cfg(test)]
pub(super) use self::build_search_fts_sql as build_search_list_fts_sql;

fn build_search_like_sql_with_scope(
    select_cols_prefixed: &str,
    mute_clause: &str,
    use_trigram: bool,
    scope_clause: &str,
) -> String {
    let candidate_filter = if use_trigram {
        "AND a.rowid IN (SELECT rowid FROM articles_trigram WHERE articles_trigram MATCH ?5)"
    } else {
        ""
    };
    format!(
        "WITH matched(article_id, published_at, fetched_at) AS (
           SELECT a.id, a.published_at, a.fetched_at FROM articles a
           JOIN feeds f ON a.feed_id = f.id
           WHERE f.account_id = ?1
             {candidate_filter}
             {scope_clause}
             AND (
               a.title LIKE ?2 ESCAPE '\\'
               OR (
                 CASE
                   WHEN trim(coalesce(a.content_text, '')) = '' THEN coalesce(a.summary, '')
                   ELSE a.content_text
                 END
               ) LIKE ?2 ESCAPE '\\'
             )
             AND {mute_clause}
         )
         SELECT {select_cols_prefixed} FROM articles a
         JOIN matched m ON m.article_id = a.id
         ORDER BY m.published_at DESC, m.fetched_at DESC, m.article_id DESC
         LIMIT ?3 OFFSET ?4"
    )
}

#[cfg(test)]
pub(super) fn build_search_like_sql(
    select_cols_prefixed: &str,
    mute_clause: &str,
    use_trigram: bool,
) -> String {
    build_search_like_sql_with_scope(select_cols_prefixed, mute_clause, use_trigram, "")
}

fn search_fts_has_any_scoped(
    conn: &Connection,
    account_id: &AccountId,
    fts_query: &str,
    mute_clause: &str,
    scope: Option<&SearchSqlScope>,
    feed_first_fts: bool,
) -> DomainResult<bool> {
    let mut parameters = vec![
        Value::Text(account_id.0.clone()),
        Value::Text(fts_query.to_string()),
    ];
    let mut next_parameter = 3;
    let scope_clause = append_search_scope_filters(scope, &mut parameters, &mut next_parameter);
    let fts_join = if feed_first_fts {
        "CROSS JOIN articles_fts fts ON a.rowid = fts.rowid"
    } else {
        "JOIN articles_fts fts ON a.rowid = fts.rowid"
    };
    let sql = format!(
        "SELECT 1 FROM articles a
         JOIN feeds f ON a.feed_id = f.id
         {fts_join}
         WHERE f.account_id = ?1
           AND articles_fts MATCH ?2
           {scope_clause}
           AND {mute_clause}
         LIMIT 1"
    );
    let has_any = conn
        .query_row(&sql, params_from_iter(parameters.iter()), |_| Ok(()))
        .optional()?
        .is_some();
    Ok(has_any)
}

#[cfg(test)]
pub(super) fn search_fts_has_any(
    conn: &Connection,
    account_id: &AccountId,
    fts_query: &str,
    mute_clause: &str,
) -> DomainResult<bool> {
    search_fts_has_any_scoped(conn, account_id, fts_query, mute_clause, None, false)
}

impl SqliteArticleRepository<'_> {
    pub(super) fn search_with_scope<T>(
        &self,
        account_id: &AccountId,
        query: &str,
        pagination: &Pagination,
        scope: Option<SearchSqlScope>,
        select_cols_prefixed: &str,
        map_row: impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>,
    ) -> DomainResult<Vec<T>> {
        let Some(fts_query) = build_fts_query(query) else {
            return Ok(Vec::new());
        };

        let feed_first_fts = self.feed_first_fts_enabled(query, scope.as_ref())?;
        let mute_clause = search_mute_clause();
        let mut fts_parameters = vec![
            Value::Text(account_id.0.clone()),
            Value::Text(fts_query.clone()),
            Value::Integer(pagination.limit as i64),
            Value::Integer(pagination.offset as i64),
        ];
        let mut next_parameter = 5;
        let scope_clause =
            append_search_scope_filters(scope.as_ref(), &mut fts_parameters, &mut next_parameter);
        let search_sql = build_search_fts_sql_with_scope(
            select_cols_prefixed,
            &mute_clause,
            &scope_clause,
            feed_first_fts,
        );
        let mut map_row = map_row;
        let articles = {
            let mut stmt = self.conn.prepare(&search_sql)?;
            let articles = stmt
                .query_map(params_from_iter(fts_parameters.iter()), &mut map_row)?
                .collect::<Result<Vec<_>, _>>()?;
            articles
        };
        if !articles.is_empty() {
            return Ok(articles);
        }
        if pagination.offset > 0
            && search_fts_has_any_scoped(
                self.conn,
                account_id,
                &fts_query,
                &mute_clause,
                scope.as_ref(),
                feed_first_fts,
            )?
        {
            return Ok(Vec::new());
        }

        let request = SearchRequest {
            account_id,
            query,
            pagination,
            scope: scope.as_ref(),
            select_cols_prefixed,
            mute_clause: &mute_clause,
        };
        self.search_like(&request, &mut map_row)
    }

    fn search_like<T>(
        &self,
        request: &SearchRequest<'_>,
        map_row: &mut impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>,
    ) -> DomainResult<Vec<T>> {
        let like_pattern = escaped_like_pattern(request.query);
        let trigram =
            if request.query.contains('\0') || like_pattern.len() > SQLITE_MAX_LIKE_PATTERN_BYTES {
                None
            } else {
                build_trigram_query(request.query)
            };
        let trigram = match trigram {
            Some(term) if self.has_large_search_scope(request.account_id, request.scope)? => {
                Some(term)
            }
            _ => None,
        };
        let mut parameters = vec![
            Value::Text(request.account_id.0.clone()),
            Value::Text(like_pattern),
            Value::Integer(request.pagination.limit as i64),
            Value::Integer(request.pagination.offset as i64),
        ];
        let mut next_parameter = 5;
        if let Some(term) = &trigram {
            parameters.push(Value::Text(term.clone()));
            next_parameter += 1;
        }
        let scope_clause =
            append_search_scope_filters(request.scope, &mut parameters, &mut next_parameter);
        let sql = build_search_like_sql_with_scope(
            request.select_cols_prefixed,
            request.mute_clause,
            trigram.is_some(),
            &scope_clause,
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(parameters.iter()), map_row)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    fn has_large_search_scope(
        &self,
        account_id: &AccountId,
        scope: Option<&SearchSqlScope>,
    ) -> DomainResult<bool> {
        let mut parameters = vec![
            Value::Text(account_id.0.clone()),
            Value::Integer(SMALL_SEARCH_SCOPE_ARTICLE_LIMIT),
        ];
        let mut next_parameter = 3;
        let scope_clause = append_search_scope_filters(scope, &mut parameters, &mut next_parameter);
        let sql = format!(
            "SELECT EXISTS (
               SELECT 1 FROM feeds f
               JOIN articles a ON a.feed_id = f.id
               WHERE f.account_id = ?1
                 {scope_clause}
               LIMIT 1 OFFSET ?2
             )"
        );
        let exists = self
            .conn
            .query_row(&sql, params_from_iter(parameters.iter()), |row| row.get(0))?;
        Ok(exists)
    }

    fn has_large_feed_scope(&self, feed_id: &FeedId) -> DomainResult<bool> {
        let exists = self.conn.query_row(
            "SELECT EXISTS (
               SELECT 1 FROM articles
               WHERE feed_id = ?1
               LIMIT 1 OFFSET ?2
             )",
            rusqlite::params![feed_id.0, SMALL_SEARCH_SCOPE_ARTICLE_LIMIT],
            |row| row.get(0),
        )?;
        Ok(exists)
    }

    fn feed_first_fts_enabled(
        &self,
        query: &str,
        scope: Option<&SearchSqlScope>,
    ) -> DomainResult<bool> {
        if query.chars().count() < 3 {
            return Ok(false);
        }
        match scope.map(|scope| &scope.location) {
            Some(ArticleSearchLocation::Feed(feed_id)) => Ok(!self.has_large_feed_scope(feed_id)?),
            _ => Ok(false),
        }
    }
}

#[cfg(test)]
pub(super) fn build_scoped_search_fts_sql_for_test(
    conn: &Connection,
    select_cols_prefixed: &str,
    mute_clause: &str,
    scope: &ArticleSearchScope,
    query: &str,
) -> DomainResult<String> {
    let scope = SearchSqlScope::from_scope(Some(scope))?;
    let repository = SqliteArticleRepository::new(conn);
    let feed_first_fts = repository.feed_first_fts_enabled(query, scope.as_ref())?;
    let mut ignored_parameters = Vec::new();
    let mut next_parameter = 5;
    let scope_clause =
        append_search_scope_filters(scope.as_ref(), &mut ignored_parameters, &mut next_parameter);
    Ok(build_search_fts_sql_with_scope(
        select_cols_prefixed,
        mute_clause,
        &scope_clause,
        feed_first_fts,
    ))
}

#[cfg(test)]
pub(super) fn build_scoped_search_like_sql_for_test(
    scope: &ArticleSearchScope,
) -> DomainResult<String> {
    let scope = SearchSqlScope::from_scope(Some(scope))?;
    let mut ignored_parameters = Vec::new();
    let mut next_parameter = 5;
    let scope_clause =
        append_search_scope_filters(scope.as_ref(), &mut ignored_parameters, &mut next_parameter);
    Ok(build_search_like_sql_with_scope(
        "a.id",
        "1 = 1",
        false,
        &scope_clause,
    ))
}
