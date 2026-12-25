import type { TagDto } from "@/api/tauri-commands";
import type { ParsedBrowserMockArgs } from "@/dev/mock-command-types";
import { mockArticles, mockArticleTags, mockFeeds, mockTags } from "@/dev/mock-data";
import { cloneMockResponse } from "@/dev/mock-response";
import { applyMuteKeywordFilter, collectFeedIdsByAccount, takeNextDevMockTagId } from "@/dev/mock-state";

export function listMockTags() {
  return cloneMockResponse(mockTags);
}

export function reorderMockTags({ orderedTagIds }: ParsedBrowserMockArgs<"reorder_tags">) {
  const byId = new Map(mockTags.map((tag) => [tag.id, tag]));
  const uniqueOrderedIds = new Set(orderedTagIds);
  if (
    uniqueOrderedIds.size !== orderedTagIds.length ||
    orderedTagIds.length !== mockTags.length ||
    orderedTagIds.some((id) => !byId.has(id))
  ) {
    throw { type: "UserVisible", message: "Tag list is out of date. Try again." };
  }
  const reordered: TagDto[] = [];
  for (const id of orderedTagIds) {
    const tag = byId.get(id);
    if (tag) reordered.push(tag);
  }
  mockTags.splice(0, mockTags.length, ...reordered);
  return cloneMockResponse(mockTags);
}

export function createMockTag({ name, color }: ParsedBrowserMockArgs<"create_tag">) {
  const tag: TagDto = {
    id: `dev-tag-${takeNextDevMockTagId()}`,
    name,
    color: color ?? null,
  };
  mockTags.push(tag);
  return cloneMockResponse(tag);
}

export function createMockTagAndAssignArticle({
  articleId,
  name,
  color,
}: ParsedBrowserMockArgs<"create_tag_and_assign_article">) {
  let tag = mockTags.find((t) => t.name === name);
  if (!tag) {
    tag = {
      id: `dev-tag-${takeNextDevMockTagId()}`,
      name,
      color: color ?? null,
    };
    mockTags.push(tag);
  }
  const exists = mockArticleTags.some((at) => at.article_id === articleId && at.tag_id === tag.id);
  if (!exists) {
    mockArticleTags.push({
      article_id: articleId,
      tag_id: tag.id,
    });
  }
  return cloneMockResponse(tag);
}

export function renameMockTag({ tagId, name, color }: ParsedBrowserMockArgs<"rename_tag">) {
  const renameIdx = mockTags.findIndex((t) => t.id === tagId);
  if (renameIdx >= 0) {
    mockTags[renameIdx].name = name;
    mockTags[renameIdx].color = color ?? null;
    return cloneMockResponse(mockTags[renameIdx]);
  }
  throw { type: "UserVisible", message: "Tag not found" };
}

export function deleteMockTag({ tagId }: ParsedBrowserMockArgs<"delete_tag">) {
  const tagIdx = mockTags.findIndex((t) => t.id === tagId);
  if (tagIdx >= 0) mockTags.splice(tagIdx, 1);
  for (let i = mockArticleTags.length - 1; i >= 0; i--) {
    if (mockArticleTags[i].tag_id === tagId) mockArticleTags.splice(i, 1);
  }
  return null;
}

export function tagMockArticle({ articleId, tagId }: ParsedBrowserMockArgs<"tag_article">) {
  const exists = mockArticleTags.some((at) => at.article_id === articleId && at.tag_id === tagId);
  if (!exists) {
    mockArticleTags.push({
      article_id: articleId,
      tag_id: tagId,
    });
  }
  return null;
}

export function untagMockArticle({ articleId, tagId }: ParsedBrowserMockArgs<"untag_article">) {
  const atIdx = mockArticleTags.findIndex((at) => at.article_id === articleId && at.tag_id === tagId);
  if (atIdx >= 0) mockArticleTags.splice(atIdx, 1);
  return null;
}

export function getMockArticleTags({ articleId }: ParsedBrowserMockArgs<"get_article_tags">) {
  const tagIds = new Set<string>();
  for (const articleTag of mockArticleTags) {
    if (articleTag.article_id === articleId) {
      tagIds.add(articleTag.tag_id);
    }
  }
  return cloneMockResponse(mockTags.filter((t) => tagIds.has(t.id)));
}

export function listMockArticlesByTag({
  tagId,
  accountId,
  mode = "all",
  offset = 0,
  limit = 50,
}: ParsedBrowserMockArgs<"list_articles_by_tag">) {
  const articleIds = new Set<string>();
  for (const articleTag of mockArticleTags) {
    if (articleTag.tag_id === tagId) {
      articleIds.add(articleTag.article_id);
    }
  }
  let filtered = mockArticles.filter((a) => articleIds.has(a.id));
  if (accountId) {
    const feedIds = collectFeedIdsByAccount(accountId);
    filtered = filtered.filter((a) => feedIds.has(a.feed_id));
  }
  if (mode === "unread") {
    filtered = filtered.filter((article) => !article.is_read);
  } else if (mode === "starred") {
    filtered = filtered.filter((article) => article.is_starred);
  }
  return cloneMockResponse(applyMuteKeywordFilter(filtered).slice(offset, offset + limit));
}

export function getMockTagArticleCounts({ accountId }: ParsedBrowserMockArgs<"get_tag_article_counts">) {
  const counts: Record<string, number> = {};
  const articleById = new Map(mockArticles.map((article) => [article.id, article]));
  const feedById = new Map(mockFeeds.map((feed) => [feed.id, feed]));
  for (const at of mockArticleTags) {
    if (accountId) {
      const article = articleById.get(at.article_id);
      if (!article) continue;
      const feed = feedById.get(article.feed_id);
      if (!feed || feed.account_id !== accountId) continue;
    }
    counts[at.tag_id] = (counts[at.tag_id] ?? 0) + 1;
  }
  return counts;
}
