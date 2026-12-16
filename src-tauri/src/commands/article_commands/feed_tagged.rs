use super::queries::{
    article_command_pagination, article_summary_list_dtos, normalize_backend_article_search_query,
    parse_article_list_mode, search_status, ArticleSearchModeInput, DEFAULT_ARTICLE_LIST_LIMIT,
};
use crate::commands::dto::{AppError, ArticleDto};
use crate::commands::AppState;
use crate::domain::types::{AccountId, FolderId};
use crate::infra::db::sqlite_article::SqliteArticleRepository;
use serde::Deserialize;
use tauri::State;

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum FeedTaggedArticleScopeInput {
    Account {
        account_id: AccountId,
        tag_ids: Vec<String>,
    },
    Folder {
        account_id: AccountId,
        folder_id: FolderId,
        tag_ids: Vec<String>,
    },
}

impl FeedTaggedArticleScopeInput {
    fn into_parts(self) -> (AccountId, Option<FolderId>, Vec<String>) {
        match self {
            Self::Account {
                account_id,
                tag_ids,
            } => (account_id, None, tag_ids),
            Self::Folder {
                account_id,
                folder_id,
                tag_ids,
            } => (account_id, Some(folder_id), tag_ids),
        }
    }
}

#[tauri::command]
pub fn list_feed_tagged_articles(
    state: State<'_, AppState>,
    scope: FeedTaggedArticleScopeInput,
    mode: String,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<Vec<ArticleDto>, AppError> {
    let (account_id, folder_id, tag_ids) = scope.into_parts();
    let mode = parse_article_list_mode(Some(&mode))?;
    let pagination = article_command_pagination(offset, limit, DEFAULT_ARTICLE_LIST_LIMIT)?;
    let db = crate::commands::lock_db(&state.db)?;
    let tagged =
        SqliteArticleRepository::new(db.reader()).feed_tagged(account_id, folder_id, tag_ids)?;
    Ok(article_summary_list_dtos(tagged.list(mode, &pagination)?))
}

#[tauri::command]
pub fn search_feed_tagged_articles(
    state: State<'_, AppState>,
    scope: FeedTaggedArticleScopeInput,
    query: String,
    mode: ArticleSearchModeInput,
    retained_article_ids: Option<Vec<String>>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<Vec<ArticleDto>, AppError> {
    let (account_id, folder_id, tag_ids) = scope.into_parts();
    let (mode, retained) = search_status(Some(mode), retained_article_ids)?;
    let pagination = article_command_pagination(offset, limit, DEFAULT_ARTICLE_LIST_LIMIT)?;
    let query = normalize_backend_article_search_query(&query);
    let db = crate::commands::lock_db(&state.db)?;
    let tagged =
        SqliteArticleRepository::new(db.reader()).feed_tagged(account_id, folder_id, tag_ids)?;
    Ok(article_summary_list_dtos(tagged.search(
        &query,
        &pagination,
        mode,
        retained,
    )?))
}

#[tauri::command]
pub fn count_feed_tagged_unread_articles(
    state: State<'_, AppState>,
    scope: FeedTaggedArticleScopeInput,
) -> Result<i32, AppError> {
    let (account_id, folder_id, tag_ids) = scope.into_parts();
    let db = crate::commands::lock_db(&state.db)?;
    let tagged =
        SqliteArticleRepository::new(db.reader()).feed_tagged(account_id, folder_id, tag_ids)?;
    Ok(tagged.count_unread()?)
}
