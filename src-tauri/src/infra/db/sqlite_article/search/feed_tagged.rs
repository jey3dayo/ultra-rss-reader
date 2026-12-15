use super::*;
use crate::infra::db::sqlite_feed_tag::validate_id;
use rusqlite::Transaction;

const MAX_FEED_TAG_FILTER_IDS: usize = 64;

pub(crate) struct FeedTaggedArticles<'a> {
    tx: Transaction<'a>,
    account_id: AccountId,
    location: ArticleSearchLocation,
    tag_ids_json: String,
}

impl<'a> SqliteArticleRepository<'a> {
    pub(crate) fn feed_tagged(
        &self,
        account_id: AccountId,
        folder_id: Option<FolderId>,
        mut tag_ids: Vec<String>,
    ) -> DomainResult<FeedTaggedArticles<'a>> {
        if tag_ids.is_empty() || tag_ids.len() > MAX_FEED_TAG_FILTER_IDS * 2 {
            return Err(DomainError::Validation(
                "Invalid feed tag filter size".into(),
            ));
        }
        validate_id(&account_id.0)?;
        if let Some(folder) = &folder_id {
            validate_id(&folder.0)?;
        }
        for id in &tag_ids {
            validate_id(id)?;
            if id.encode_utf16().count() > 128 {
                return Err(DomainError::Validation("Invalid feed tag ID".into()));
            }
        }
        tag_ids.sort_unstable();
        tag_ids.dedup();
        if tag_ids.len() > MAX_FEED_TAG_FILTER_IDS {
            return Err(DomainError::Validation("Too many feed tags".into()));
        }
        let tag_ids_json = serde_json::to_string(&tag_ids)
            .map_err(|error| DomainError::Validation(error.to_string()))?;
        let tx = self.conn.unchecked_transaction()?;
        let valid: bool = tx.query_row(
            "SELECT (SELECT COUNT(*) FROM feed_tags
                     WHERE account_id = ?1 AND id IN (SELECT value FROM json_each(?2))) = ?3
                AND (?4 IS NULL OR EXISTS (
                    SELECT 1 FROM folders WHERE account_id = ?1 AND id = ?4
                ))",
            params![
                account_id.0,
                tag_ids_json,
                tag_ids.len() as i64,
                folder_id.as_ref().map(|id| &id.0)
            ],
            |row| row.get(0),
        )?;
        if !valid {
            return Err(DomainError::Validation(
                "Feed tag scope is unavailable".into(),
            ));
        }
        Ok(FeedTaggedArticles {
            tx,
            account_id,
            location: folder_id.map_or(
                ArticleSearchLocation::Account,
                ArticleSearchLocation::Folder,
            ),
            tag_ids_json,
        })
    }
}

impl FeedTaggedArticles<'_> {
    fn sql_scope(
        &self,
        mode: ArticleSearchMode,
        retained_article_ids: Vec<ArticleId>,
    ) -> DomainResult<SearchSqlScope> {
        let mut scope = SearchSqlScope::new(&ArticleSearchScope {
            location: self.location.clone(),
            mode,
            retained_article_ids,
        })?;
        scope.feed_tag_ids_json = Some(self.tag_ids_json.clone());
        Ok(scope)
    }

    fn visible_articles(&self, mode: ArticleSearchMode) -> DomainResult<(String, Vec<Value>)> {
        let scope = self.sql_scope(mode, Vec::new())?;
        let mut parameters = vec![Value::Text(self.account_id.0.clone())];
        let mut next_parameter = 2;
        let filters =
            append_search_scope_filters(Some(&scope), &mut parameters, &mut next_parameter);
        let mute_clause = search_mute_clause();
        let from = format!(
            "FROM articles a JOIN feeds f ON f.id = a.feed_id
             WHERE f.account_id = ?1 {filters} AND {mute_clause}"
        );
        Ok((from, parameters))
    }

    pub(crate) fn list(
        &self,
        mode: ArticleListMode,
        pagination: &Pagination,
    ) -> DomainResult<Vec<ArticleListItem>> {
        let mode = match mode {
            ArticleListMode::All => ArticleSearchMode::All,
            ArticleListMode::Unread => ArticleSearchMode::Unread,
            ArticleListMode::Starred => ArticleSearchMode::Starred,
        };
        let (from, mut parameters) = self.visible_articles(mode)?;
        let cols = SqliteArticleRepository::select_cols_prefixed(ARTICLE_LIST_SELECT_COLS, "a");
        let sql =
            format!("SELECT {cols} {from} ORDER BY {ARTICLE_ORDER_DESC_PREFIXED} LIMIT ? OFFSET ?");
        parameters.push(Value::Integer(pagination.limit as i64));
        parameters.push(Value::Integer(pagination.offset as i64));
        let mut stmt = self.tx.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(parameters), row_to_article_list_item)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub(crate) fn count_unread(&self) -> DomainResult<i32> {
        let (from, parameters) = self.visible_articles(ArticleSearchMode::Unread)?;
        let sql = format!("SELECT COUNT(*) {from}");
        Ok(self
            .tx
            .query_row(&sql, params_from_iter(parameters), |row| row.get(0))?)
    }

    pub(crate) fn search(
        &self,
        query: &str,
        pagination: &Pagination,
        mode: ArticleSearchMode,
        retained_article_ids: Vec<ArticleId>,
    ) -> DomainResult<Vec<ArticleListItem>> {
        let scope = self.sql_scope(mode, retained_article_ids)?;
        let cols = SqliteArticleRepository::select_cols_prefixed(ARTICLE_LIST_SELECT_COLS, "a");
        SqliteArticleRepository::new(&self.tx).search_with_scope(
            &self.account_id,
            query,
            pagination,
            Some(scope),
            &cols,
            row_to_article_list_item,
        )
    }
}
