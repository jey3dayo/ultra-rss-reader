use super::*;

pub(super) fn apply_operation(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
) -> Result<(), String> {
    match (&operation.entity_key, &operation.action) {
        (
            LocalSyncEntityKey::Feed {
                normalized_feed_url,
            },
            LocalSyncAction::UpsertFeed {
                title,
                site_url,
                icon_url,
                folder_name,
            },
        ) => apply_upsert_feed(
            projection,
            operation,
            normalized_feed_url,
            title,
            site_url,
            icon_url,
            folder_name,
        ),
        (
            LocalSyncEntityKey::Folder { normalized_name },
            LocalSyncAction::UpsertFolder {
                display_name,
                sort_order,
            },
        ) => apply_upsert_folder(
            projection,
            operation,
            normalized_name,
            display_name,
            *sort_order,
        ),
        (LocalSyncEntityKey::Article { article_key }, LocalSyncAction::SetRead { is_read }) => {
            apply_set_read(projection, operation, article_key, *is_read)
        }
        (
            LocalSyncEntityKey::Article { article_key },
            LocalSyncAction::SetStarred { is_starred },
        ) => apply_set_starred(projection, operation, article_key, *is_starred),
        (LocalSyncEntityKey::Tag { normalized_name }, LocalSyncAction::AddTag { display_name }) => {
            apply_add_tag(projection, operation, normalized_name, display_name)
        }
        (LocalSyncEntityKey::Tag { normalized_name }, LocalSyncAction::RemoveTag) => {
            apply_remove_tag(projection, operation, normalized_name)
        }
        (
            LocalSyncEntityKey::ArticleTag {
                article_key,
                normalized_tag_name,
            },
            LocalSyncAction::AddArticleTag,
        ) => apply_add_article_tag(projection, operation, article_key, normalized_tag_name),
        (
            LocalSyncEntityKey::ArticleTag {
                article_key,
                normalized_tag_name,
            },
            LocalSyncAction::RemoveArticleTag,
        ) => apply_remove_article_tag(projection, operation, article_key, normalized_tag_name),
        (
            LocalSyncEntityKey::MuteKeyword {
                normalized_keyword,
                scope,
            },
            LocalSyncAction::UpsertMuteKeyword,
        ) => apply_upsert_mute_keyword(projection, operation, normalized_keyword, scope),
        (
            LocalSyncEntityKey::MuteKeyword {
                normalized_keyword,
                scope,
            },
            LocalSyncAction::RemoveMuteKeyword,
        ) => apply_remove_mute_keyword(projection, operation, normalized_keyword, scope),
        (entity_key, LocalSyncAction::ReportFeedFolderConflict { reason }) => {
            apply_report_feed_folder_conflict(projection, operation, entity_key, reason)
        }
        _ => Err("Local sync operation action does not match entity key".to_string()),
    }
}

fn apply_upsert_feed(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    normalized_feed_url: &str,
    title: &str,
    site_url: &str,
    icon_url: &Option<String>,
    folder_name: &Option<String>,
) -> Result<(), String> {
    let is_stale = projection
        .feeds
        .get(normalized_feed_url)
        .is_some_and(|state| operation.occurred_at < state.updated_at);
    if !is_stale {
        projection.feeds.insert(
            normalized_feed_url.to_string(),
            LocalSyncFeedState {
                title: title.to_string(),
                site_url: site_url.to_string(),
                icon_url: icon_url.clone(),
                folder_name: folder_name.clone(),
                updated_at: operation.occurred_at,
            },
        );
    }
    Ok(())
}

fn apply_upsert_folder(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    normalized_name: &str,
    display_name: &str,
    sort_order: i32,
) -> Result<(), String> {
    let is_stale = projection
        .folders
        .get(normalized_name)
        .is_some_and(|state| operation.occurred_at < state.updated_at);
    if !is_stale {
        projection.folders.insert(
            normalized_name.to_string(),
            LocalSyncFolderState {
                display_name: display_name.to_string(),
                sort_order,
                updated_at: operation.occurred_at,
            },
        );
    }
    Ok(())
}

fn apply_set_read(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    article_key: &LocalSyncArticleKey,
    is_read: bool,
) -> Result<(), String> {
    let state = projection.articles.entry(article_key.clone()).or_default();
    if state
        .read_updated_at
        .is_none_or(|current| operation.occurred_at >= current)
    {
        state.is_read = Some(is_read);
        state.read_updated_at = Some(operation.occurred_at);
    }
    Ok(())
}

fn apply_set_starred(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    article_key: &LocalSyncArticleKey,
    is_starred: bool,
) -> Result<(), String> {
    let state = projection.articles.entry(article_key.clone()).or_default();
    if state
        .starred_updated_at
        .is_none_or(|current| operation.occurred_at >= current)
    {
        state.is_starred = Some(is_starred);
        state.starred_updated_at = Some(operation.occurred_at);
    }
    Ok(())
}

fn apply_add_tag(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    normalized_name: &str,
    display_name: &str,
) -> Result<(), String> {
    let is_stale = projection
        .tags
        .get(normalized_name)
        .is_some_and(|state| operation.occurred_at < state.updated_at);
    if !is_stale {
        projection.tags.insert(
            normalized_name.to_string(),
            LocalSyncTagState {
                display_name: display_name.to_string(),
                updated_at: operation.occurred_at,
                removed_at: None,
            },
        );
    }
    Ok(())
}

fn apply_remove_tag(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    normalized_name: &str,
) -> Result<(), String> {
    let is_stale = projection
        .tags
        .get(normalized_name)
        .is_some_and(|state| operation.occurred_at < state.updated_at);
    if !is_stale {
        projection.tags.insert(
            normalized_name.to_string(),
            LocalSyncTagState {
                display_name: normalized_name.to_string(),
                updated_at: operation.occurred_at,
                removed_at: Some(operation.occurred_at),
            },
        );
    }
    Ok(())
}

fn apply_add_article_tag(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    article_key: &LocalSyncArticleKey,
    normalized_tag_name: &str,
) -> Result<(), String> {
    let key = (article_key.clone(), normalized_tag_name.to_string());
    let tombstone_is_newer = projection
        .article_tag_tombstones
        .get(&key)
        .is_some_and(|removed_at| *removed_at > operation.occurred_at);
    if !tombstone_is_newer {
        projection
            .article_tag_added_at
            .entry(key.clone())
            .and_modify(|added_at| *added_at = (*added_at).max(operation.occurred_at))
            .or_insert(operation.occurred_at);
        projection.article_tags.insert(key);
    }
    Ok(())
}

fn apply_remove_article_tag(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    article_key: &LocalSyncArticleKey,
    normalized_tag_name: &str,
) -> Result<(), String> {
    let key = (article_key.clone(), normalized_tag_name.to_string());
    projection.article_tags.remove(&key);
    projection.article_tag_added_at.remove(&key);
    projection
        .article_tag_tombstones
        .insert(key, operation.occurred_at);
    Ok(())
}

fn apply_upsert_mute_keyword(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    normalized_keyword: &str,
    scope: &str,
) -> Result<(), String> {
    let trimmed_scope = scope.trim();
    let key = (normalized_keyword.to_string(), trimmed_scope.to_string());
    let tombstone_is_newer = projection
        .mute_keyword_tombstones
        .get(&key)
        .is_some_and(|removed_at| *removed_at > operation.occurred_at);
    let should_apply = !tombstone_is_newer
        && projection
            .mute_keywords
            .get(&key)
            .is_none_or(|state| operation.occurred_at >= state.updated_at);
    if should_apply {
        projection.mute_keywords.insert(
            key,
            LocalSyncMuteKeywordState {
                keyword: normalized_keyword.to_string(),
                scope: trimmed_scope.to_string(),
                updated_at: operation.occurred_at,
            },
        );
    }
    Ok(())
}

fn apply_remove_mute_keyword(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    normalized_keyword: &str,
    scope: &str,
) -> Result<(), String> {
    let key = (normalized_keyword.to_string(), scope.trim().to_string());
    projection.mute_keywords.remove(&key);
    projection
        .mute_keyword_tombstones
        .insert(key, operation.occurred_at);
    Ok(())
}

fn apply_report_feed_folder_conflict(
    projection: &mut LocalAccountSyncProjection,
    operation: &LocalAccountSyncOperation,
    entity_key: &LocalSyncEntityKey,
    reason: &str,
) -> Result<(), String> {
    projection
        .feed_folder_conflicts
        .push(LocalSyncFeedFolderConflict {
            entity_key: entity_key.clone(),
            reason: reason.trim().to_string(),
            occurred_at: operation.occurred_at,
            operation_id: operation.operation_id.clone(),
        });
    Ok(())
}
