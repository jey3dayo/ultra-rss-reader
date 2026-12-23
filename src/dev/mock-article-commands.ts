import type { ArticleDto, FeedArticleSummaryDto, MuteKeywordDto } from "@/api/tauri-commands";
import type { ParsedBrowserMockArgs } from "@/dev/mock-command-types";
import { mockArticles, mockArticleTags, mockFeeds, mockFolders } from "@/dev/mock-data";
import { listMockFeedTags } from "@/dev/mock-feed-tag-commands";
import { cloneMockResponse } from "@/dev/mock-response";
import {
  applyMuteKeywordFilter,
  collectFeedIdsByAccount,
  collectFeedIdsByFolder,
  countStarredByAccount,
  countUnreadByAccount,
  findLatestPublishedAt,
  findOldUnreadArticles,
  mockArticleViewHistory,
  mockMuteKeywords,
  recalcUnread,
  takeNextDevMockMuteKeywordId,
} from "@/dev/mock-state";
import { getCurrentDate, getCurrentIsoTimestamp, getDateInputTimeMs } from "@/lib/datetime";
import { SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS } from "@/lib/subscriptions/subscription-update-frequency";

export function getMockArticle({ articleId }: ParsedBrowserMockArgs<"get_article">) {
  const article = mockArticles.find((candidate) => candidate.id === articleId) ?? mockArticles[0];
  return cloneMockResponse(article);
}

export function listMockArticles({
  feedId,
  unreadOnly = false,
  starredOnly = false,
  offset = 0,
  limit = 50,
}: ParsedBrowserMockArgs<"list_articles">) {
  const articles = mockArticles.filter(
    (article) =>
      article.feed_id === feedId && (!unreadOnly || !article.is_read) && (!starredOnly || article.is_starred),
  );
  return cloneMockResponse(applyMuteKeywordFilter(articles).slice(offset, offset + limit));
}

export function listMockAccountArticles({
  accountId,
  unreadOnly = false,
  offset = 0,
  limit = 50,
}: ParsedBrowserMockArgs<"list_account_articles">) {
  const feedIds = collectFeedIdsByAccount(accountId);
  const articles = mockArticles.filter((a) => feedIds.has(a.feed_id) && (!unreadOnly || !a.is_read));
  return cloneMockResponse(applyMuteKeywordFilter(articles).slice(offset, offset + limit));
}

export function listMockFeedArticleSummaries({ accountId }: ParsedBrowserMockArgs<"list_feed_article_summaries">) {
  const visibleArticles = applyMuteKeywordFilter(mockArticles);
  const nowMs = getCurrentDate().getTime();
  const windowStartMs = nowMs - SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const summaries: FeedArticleSummaryDto[] = [];
  for (const feed of mockFeeds) {
    if (feed.account_id !== accountId) {
      continue;
    }

    const feedArticles = visibleArticles.filter((article) => article.feed_id === feed.id);
    summaries.push({
      feed_id: feed.id,
      latest_article_at: findLatestPublishedAt(feedArticles),
      last_seen_article_at: findLatestPublishedAt(mockArticles.filter((article) => article.feed_id === feed.id)),
      last_seen_article_probe_completed: false,
      starred_count: feedArticles.filter((article) => article.is_starred).length,
      recent_article_count: feedArticles.filter((article) => {
        const publishedMs = getDateInputTimeMs(article.published_at);
        return publishedMs !== null && publishedMs >= windowStartMs && publishedMs <= nowMs;
      }).length,
    });
  }
  return cloneMockResponse(summaries);
}

export function listMockFeedStarredCounts({ accountId }: ParsedBrowserMockArgs<"list_feed_starred_counts">) {
  const feedIds = collectFeedIdsByAccount(accountId);
  const starred = mockArticles.filter((article) => article.is_starred && feedIds.has(article.feed_id));
  const countsByFeed = new Map<string, number>();
  for (const article of applyMuteKeywordFilter(starred)) {
    countsByFeed.set(article.feed_id, (countsByFeed.get(article.feed_id) ?? 0) + 1);
  }
  return Array.from(countsByFeed, ([feed_id, starred_count]) => ({ feed_id, starred_count }));
}

function feedTaggedArticles(
  scope: ParsedBrowserMockArgs<"list_feed_tagged_articles">["scope"],
  mode: ParsedBrowserMockArgs<"search_feed_tagged_articles">["mode"],
  retainedArticleIds: string[] = [],
) {
  const tags = new Map(listMockFeedTags({ accountId: scope.accountId }).map((tag) => [tag.id, tag.feed_ids]));
  if (
    scope.kind === "folder" &&
    !mockFolders.some((f) => f.account_id === scope.accountId && f.id === scope.folderId)
  ) {
    throw new Error("Feed tag scope is unavailable");
  }
  const tagged = new Set(
    scope.tagIds.flatMap((tagId) => {
      const ids = tags.get(tagId);
      if (!ids) throw new Error("Feed tag scope is unavailable");
      return ids;
    }),
  );
  const feeds = new Set(
    mockFeeds
      .filter(
        (feed) =>
          feed.account_id === scope.accountId &&
          tagged.has(feed.id) &&
          (scope.kind === "account" || feed.folder_id === scope.folderId),
      )
      .map((feed) => feed.id),
  );
  const retained = new Set(retainedArticleIds);
  const unreadOnly = mode === "unread" || mode === "unreadStarred";
  const starredOnly = mode === "starred" || mode === "unreadStarred";
  const articles = mockArticles.filter(
    (article) =>
      feeds.has(article.feed_id) &&
      (retained.has(article.id) || ((!unreadOnly || !article.is_read) && (!starredOnly || article.is_starred))),
  );
  return applyMuteKeywordFilter(articles).toSorted(
    (a, b) => b.published_at.localeCompare(a.published_at) || b.id.localeCompare(a.id),
  );
}

export function listMockFeedTaggedArticles({
  scope,
  mode,
  offset = 0,
  limit = 50,
}: ParsedBrowserMockArgs<"list_feed_tagged_articles">) {
  return cloneMockResponse(feedTaggedArticles(scope, mode).slice(offset, offset + limit));
}

export function searchMockFeedTaggedArticles({
  scope,
  mode,
  retainedArticleIds,
  query,
  offset = 0,
  limit = 50,
}: ParsedBrowserMockArgs<"search_feed_tagged_articles">) {
  const needle = query.toLowerCase();
  const matches = feedTaggedArticles(scope, mode, retainedArticleIds).filter((article) =>
    [article.title, article.content_sanitized || article.summary || ""].some((text) =>
      text.toLowerCase().includes(needle),
    ),
  );
  return cloneMockResponse(matches.slice(offset, offset + limit));
}

export function countMockFeedTaggedUnreadArticles({
  scope,
}: ParsedBrowserMockArgs<"count_feed_tagged_unread_articles">) {
  return feedTaggedArticles(scope, "unread").length;
}

export function listMockFolderArticles({
  folderId,
  mode = "all",
  offset = 0,
  limit = 50,
}: ParsedBrowserMockArgs<"list_folder_articles">) {
  const feedIds = collectFeedIdsByFolder(folderId);
  const articles = mockArticles.filter((article) => {
    if (!feedIds.has(article.feed_id)) {
      return false;
    }
    if (mode === "unread") {
      return !article.is_read;
    }
    if (mode === "starred") {
      return article.is_starred;
    }
    return true;
  });
  return cloneMockResponse(applyMuteKeywordFilter(articles).slice(offset, offset + limit));
}

export function countMockAccountUnreadArticles({ accountId }: ParsedBrowserMockArgs<"count_account_unread_articles">) {
  return countUnreadByAccount(accountId);
}

export function countMockAccountStarredArticles({
  accountId,
}: ParsedBrowserMockArgs<"count_account_starred_articles">) {
  return countStarredByAccount(accountId);
}

export function markMockAccountRead({ accountId }: ParsedBrowserMockArgs<"mark_account_read">) {
  const feedIds = collectFeedIdsByAccount(accountId);
  for (const article of mockArticles) {
    if (feedIds.has(article.feed_id)) {
      article.is_read = true;
    }
  }
  for (const feedId of feedIds) recalcUnread(feedId);
  return null;
}

export function markMockAccountStarredRead({ accountId }: ParsedBrowserMockArgs<"mark_account_starred_read">) {
  const feedIds = collectFeedIdsByAccount(accountId);
  const affectedFeedIds = new Set<string>();
  for (const article of mockArticles) {
    if (feedIds.has(article.feed_id) && article.is_starred) {
      article.is_read = true;
      affectedFeedIds.add(article.feed_id);
    }
  }
  for (const feedId of affectedFeedIds) recalcUnread(feedId);
  return null;
}

export function countMockOldUnreadArticles({
  scopeKind,
  targetId,
  olderThanDays,
}: ParsedBrowserMockArgs<"count_old_unread_articles">) {
  return findOldUnreadArticles(scopeKind, targetId, olderThanDays).length;
}

export function markMockOldUnreadRead({
  scopeKind,
  targetId,
  olderThanDays,
}: ParsedBrowserMockArgs<"mark_old_unread_read">) {
  const affectedFeedIds = new Set<string>();
  for (const article of findOldUnreadArticles(scopeKind, targetId, olderThanDays)) {
    article.is_read = true;
    affectedFeedIds.add(article.feed_id);
  }
  for (const feedId of affectedFeedIds) recalcUnread(feedId);
  return null;
}

export function unstarMockAccountArticles({ accountId }: ParsedBrowserMockArgs<"unstar_account_articles">) {
  const feedIds = new Set<string>();
  for (const feed of mockFeeds) {
    if (feed.account_id === accountId) {
      feedIds.add(feed.id);
    }
  }
  for (const article of mockArticles) {
    if (feedIds.has(article.feed_id)) {
      article.is_starred = false;
    }
  }
  return null;
}

export function listMockStarredArticles({ accountId }: ParsedBrowserMockArgs<"list_starred_articles">) {
  const feedIds = collectFeedIdsByAccount(accountId);
  return cloneMockResponse(applyMuteKeywordFilter(mockArticles.filter((a) => feedIds.has(a.feed_id) && a.is_starred)));
}

export function listMockRecentArticles({
  accountId,
  mode = "all",
  offset = 0,
  limit = 20,
}: ParsedBrowserMockArgs<"list_recent_articles">) {
  const feedIds = collectFeedIdsByAccount(accountId);
  const articleById = new Map(mockArticles.map((article) => [article.id, article]));
  const articles: ArticleDto[] = [];
  for (const item of mockArticleViewHistory) {
    if (item.accountId !== accountId) {
      continue;
    }

    const article = articleById.get(item.articleId);
    if (!article || !feedIds.has(article.feed_id)) {
      continue;
    }
    if (mode === "unread" && article.is_read) {
      continue;
    }
    if (mode === "starred" && !article.is_starred) {
      continue;
    }

    articles.push({ ...article, viewed_at: item.viewedAt });
  }
  return cloneMockResponse(applyMuteKeywordFilter(articles).slice(offset, offset + limit));
}

export function cleanupMockFeedIntegrityOrphans(
  { dryRun }: ParsedBrowserMockArgs<"cleanup_feed_integrity_orphans">,
  feedIntegrityReport: {
    orphaned_article_count: number;
    orphaned_feeds: never[];
  },
) {
  return {
    dry_run: dryRun,
    orphaned_article_count: feedIntegrityReport.orphaned_article_count,
    deleted_article_count: dryRun ? 0 : feedIntegrityReport.orphaned_article_count,
    ...(dryRun ? { orphaned_article_ids: [] } : {}),
  };
}

export function searchMockArticles({
  accountId,
  query,
  offset = 0,
  limit = 50,
  scope,
}: ParsedBrowserMockArgs<"search_articles">) {
  const accountFeedIds = collectFeedIdsByAccount(accountId);
  const scopedFeedIds =
    scope?.kind === "feed"
      ? new Set([scope.id])
      : scope?.kind === "folder"
        ? collectFeedIdsByFolder(scope.id)
        : accountFeedIds;
  const taggedArticleIds =
    scope?.kind === "tag"
      ? new Set(
          mockArticleTags
            .filter((articleTag) => articleTag.tag_id === scope.id)
            .map((articleTag) => articleTag.article_id),
        )
      : null;
  const retainedArticleIds = new Set(scope?.retainedArticleIds ?? []);
  const normalizedQuery = query.toLowerCase();
  const articles = mockArticles.filter(
    (article) =>
      accountFeedIds.has(article.feed_id) &&
      scopedFeedIds.has(article.feed_id) &&
      (taggedArticleIds === null || taggedArticleIds.has(article.id)) &&
      article.title.toLowerCase().includes(normalizedQuery),
  );
  const statusFilteredArticles = articles.filter((article) => {
    if (retainedArticleIds.has(article.id)) {
      return true;
    }
    if (scope?.mode === "unread") {
      return !article.is_read;
    }
    if (scope?.mode === "starred") {
      return article.is_starred;
    }
    if (scope?.mode === "unreadStarred") {
      return !article.is_read && article.is_starred;
    }
    return true;
  });
  return cloneMockResponse(applyMuteKeywordFilter(statusFilteredArticles).slice(offset, offset + limit));
}

export function listMockMuteKeywords() {
  return cloneMockResponse(mockMuteKeywords.toSorted((a, b) => b.created_at.localeCompare(a.created_at)));
}

export function createMockMuteKeyword({ keyword, scope }: ParsedBrowserMockArgs<"create_mute_keyword">) {
  const normalizedKeyword = keyword.trim().toLowerCase();
  const exists = mockMuteKeywords.some(
    (rule) => rule.keyword.trim().toLowerCase() === normalizedKeyword && rule.scope === scope,
  );
  if (exists) {
    throw { type: "UserVisible", message: "Mute keyword already exists" };
  }

  const now = getCurrentIsoTimestamp();
  const rule: MuteKeywordDto = {
    id: `dev-mute-${takeNextDevMockMuteKeywordId()}`,
    keyword: keyword.trim(),
    scope,
    created_at: now,
    updated_at: now,
  };
  mockMuteKeywords.unshift(rule);
  return cloneMockResponse(rule);
}

export function updateMockMuteKeyword({ muteKeywordId, scope }: ParsedBrowserMockArgs<"update_mute_keyword">) {
  const rule = mockMuteKeywords.find((candidate) => candidate.id === muteKeywordId);
  if (!rule) {
    throw { type: "UserVisible", message: "Mute keyword not found" };
  }
  const duplicate = mockMuteKeywords.some(
    (candidate) =>
      candidate.id !== muteKeywordId &&
      candidate.keyword.trim().toLowerCase() === rule.keyword.trim().toLowerCase() &&
      candidate.scope === scope,
  );
  if (duplicate) {
    throw { type: "UserVisible", message: "Mute keyword already exists" };
  }
  rule.scope = scope;
  rule.updated_at = getCurrentIsoTimestamp();
  return cloneMockResponse(rule);
}

export function deleteMockMuteKeyword({ muteKeywordId }: ParsedBrowserMockArgs<"delete_mute_keyword">) {
  const index = mockMuteKeywords.findIndex((rule) => rule.id === muteKeywordId);
  if (index >= 0) {
    mockMuteKeywords.splice(index, 1);
  }
  return null;
}

export function markMockArticleRead({ articleId, read }: ParsedBrowserMockArgs<"mark_article_read">) {
  const art = mockArticles.find((a) => a.id === articleId);
  if (art) {
    art.is_read = read ?? true;
    recalcUnread(art.feed_id);
  }
  return null;
}

export function recordMockArticleView({ accountId, articleId }: ParsedBrowserMockArgs<"record_article_view">) {
  const feedIds = collectFeedIdsByAccount(accountId);
  const article = mockArticles.find((candidate) => candidate.id === articleId);
  if (!article || !feedIds.has(article.feed_id)) {
    return null;
  }
  const existingIndex = mockArticleViewHistory.findIndex(
    (item) => item.accountId === accountId && item.articleId === articleId,
  );
  if (existingIndex >= 0) {
    mockArticleViewHistory.splice(existingIndex, 1);
  }
  mockArticleViewHistory.unshift({
    accountId,
    articleId,
    viewedAt: getCurrentIsoTimestamp(),
  });
  mockArticleViewHistory.splice(20);
  return null;
}

export function clearMockArticleViewHistory({ accountId }: ParsedBrowserMockArgs<"clear_article_view_history">) {
  let removed = 0;
  for (let index = mockArticleViewHistory.length - 1; index >= 0; index--) {
    if (mockArticleViewHistory[index].accountId === accountId) {
      mockArticleViewHistory.splice(index, 1);
      removed++;
    }
  }
  return removed;
}

export function markMockArticlesRead({ articleIds }: ParsedBrowserMockArgs<"mark_articles_read">) {
  const affectedFeedIds = new Set<string>();
  const articleById = new Map(mockArticles.map((article) => [article.id, article]));
  for (const id of articleIds) {
    const art = articleById.get(id);
    if (art) {
      art.is_read = true;
      affectedFeedIds.add(art.feed_id);
    }
  }
  for (const fid of affectedFeedIds) recalcUnread(fid);
  return null;
}

export function markMockFeedRead({ feedId }: ParsedBrowserMockArgs<"mark_feed_read">) {
  const markedArticleIds: string[] = [];
  for (const art of mockArticles) {
    if (art.feed_id === feedId && !art.is_read) {
      art.is_read = true;
      markedArticleIds.push(art.id);
    }
  }
  recalcUnread(feedId);
  return markedArticleIds;
}

export function markMockFeedTagRead({ accountId, tagId }: ParsedBrowserMockArgs<"mark_feed_tag_read">) {
  const feedIds = new Set(listMockFeedTags({ accountId }).find((tag) => tag.id === tagId)?.feed_ids ?? []);
  const markedArticleIds: string[] = [];
  for (const art of mockArticles) {
    if (feedIds.has(art.feed_id) && !art.is_read) {
      art.is_read = true;
      markedArticleIds.push(art.id);
    }
  }
  for (const fid of feedIds) recalcUnread(fid);
  return markedArticleIds;
}

export function markMockFolderRead({ folderId }: ParsedBrowserMockArgs<"mark_folder_read">) {
  const folderFeedIds = new Set<string>();
  for (const feed of mockFeeds) {
    if (feed.folder_id === folderId) {
      folderFeedIds.add(feed.id);
    }
  }
  const markedArticleIds: string[] = [];
  for (const art of mockArticles) {
    if (folderFeedIds.has(art.feed_id) && !art.is_read) {
      art.is_read = true;
      markedArticleIds.push(art.id);
    }
  }
  for (const fid of folderFeedIds) recalcUnread(fid);
  return markedArticleIds;
}

export function toggleMockArticleStar({ articleId, starred }: ParsedBrowserMockArgs<"toggle_article_star">) {
  const art = mockArticles.find((a) => a.id === articleId);
  if (art) art.is_starred = starred;
  return null;
}
