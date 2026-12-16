import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { MAX_IPC_PAGINATION_OFFSET } from "@/api/schemas/commands/shared";
import {
  type ArticleDto,
  getArticle,
  getArticleTags,
  listFeeds,
  listFeedTags,
  listFolders,
} from "@/api/tauri-commands";
import { createInfiniteArticleQueryData, isAccountKnownDeleted } from "@/hooks/article-cache-projection";
import {
  accountArticlesQueryOptions,
  feedArticlesQueryOptions,
  folderArticlesQueryOptions,
  recentArticlesQueryOptions,
} from "@/hooks/use-articles";
import { tagArticlesQueryOptions } from "@/hooks/use-tags";
import { queryKeys } from "@/lib/query/query-invalidation";
import { type ReaderFilter, type ReaderSourcePlan, resolveReaderSourcePlan } from "@/lib/reader/reader-query";
import { hasReadingAnchor } from "@/lib/reader/reading-anchor";
import {
  beginReadingResume,
  readingPositionGeneration,
  readReadingPosition,
  subscribeReadingPosition,
} from "@/lib/reader/reading-position-storage";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import type { ReadingPosition } from "@/schemas/reading-position";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { resolveSidebarVisibilityFallback } from "./use-sidebar-visibility-fallback";

function isScopeVisible({ selection, viewMode }: ReadingPosition) {
  const { prefs } = usePreferencesStore.getState();
  return (
    resolveSidebarVisibilityFallback({
      firstFeedId: null,
      selection,
      viewMode,
      tags: undefined,
      showSidebarUnread: resolvePreferenceValue(prefs, "show_sidebar_unread") === "true",
      showSidebarStarred: resolvePreferenceValue(prefs, "show_sidebar_starred") === "true",
      showSidebarRecentArticles: resolvePreferenceValue(prefs, "show_sidebar_recent_articles") === "true",
      showSidebarTags: resolvePreferenceValue(prefs, "show_sidebar_tags") === "true",
    }).type === "none"
  );
}

function targetQuery(plan: ReaderSourcePlan, accountId: string, mode: ReaderFilter) {
  switch (plan.sourceKind) {
    case "feed":
      return feedArticlesQueryOptions(plan.feedId, mode);
    case "folder":
      return folderArticlesQueryOptions(plan.folderId, { mode, feedTagScope: plan.feedTagScope });
    case "recent":
      return recentArticlesQueryOptions(accountId, { mode });
    case "tag":
      return tagArticlesQueryOptions(plan.tagId, accountId, mode);
    case "account":
      return accountArticlesQueryOptions(accountId, { mode, feedTagScope: plan.feedTagScope });
    default:
      return null;
  }
}

async function prepareReadingList(
  position: ReadingPosition,
  article: ArticleDto,
  plan: ReaderSourcePlan,
  signal: AbortSignal,
) {
  if (!plan.query) return null;
  const { accountId } = position;
  const query = targetQuery(plan, accountId, plan.query.filter);
  if (!query) return null;
  const first = await query.readPage(0);
  const matches = (row: ArticleDto) => row.id === article.id && row.feed_id === article.feed_id;
  const prepared = { queryKey: query.queryKey, data: createInfiniteArticleQueryData(first) };
  if (first.some(matches)) return { ...prepared, retain: false };
  const readInPlace = article.is_read && position.retained && plan.query.filter === "unread";
  if (!readInPlace && first.length < query.pageSize) return null;
  const lookup = readInPlace ? targetQuery(plan, accountId, "all") : query;
  if (!lookup) return null;
  let offset = readInPlace ? 0 : first.length;
  while (!signal.aborted && offset <= MAX_IPC_PAGINATION_OFFSET) {
    const page = await lookup.readPage(offset);
    if (page.some(matches)) return { ...prepared, retain: true };
    if (page.length < lookup.pageSize) break;
    offset += page.length;
  }
  return null;
}

async function checkPosition(position: ReadingPosition, signal: AbortSignal) {
  const { accountId, articleId, selection, viewMode } = position;
  const plan = resolveReaderSourcePlan(selection, viewMode, accountId);
  if (!plan.query || !isScopeVisible(position)) return "resume_scope_unavailable";
  const result = await getArticle(articleId);
  if (Result.isFailure(result)) {
    const error = Result.unwrapError(result);
    return error.type === "UserVisible" && !error.kind ? "resume_article_unavailable" : "resume_failed";
  }
  const article = Result.unwrap(result);
  if (article.id !== articleId || signal.aborted) return "resume_article_unavailable";
  const filters = [plan.query.filter, plan.effectiveViewMode];
  if (
    (filters.includes("starred") && !article.is_starred) ||
    (filters.includes("unread") && article.is_read && !position.retained)
  )
    return "resume_scope_unavailable";

  const [feeds, folders, feedTags] = await Promise.all([
    listFeeds(accountId).then(Result.unwrap()),
    plan.folderId ? listFolders(accountId).then(Result.unwrap()) : undefined,
    plan.feedTagScope ? listFeedTags(accountId).then(Result.unwrap()) : undefined,
  ]);
  const feed = feeds.find((item) => item.account_id === accountId && item.id === article.feed_id);
  if (!feed || signal.aborted || (plan.feedId && plan.feedId !== feed.id)) return "resume_scope_unavailable";
  if (
    plan.folderId &&
    (feed.folder_id !== plan.folderId ||
      !folders?.some((folder) => folder.account_id === accountId && folder.id === plan.folderId))
  )
    return "resume_scope_unavailable";
  if (plan.tagId) {
    const tags = await getArticleTags(article.id).then(Result.unwrap());
    if (!tags.some((tag) => tag.id === plan.tagId)) return "resume_scope_unavailable";
  }
  const requested = plan.feedTagScope?.tagIds;
  if (requested) {
    const requestedIds = new Set(requested);
    const selected = feedTags?.filter((tag) => tag.account_id === accountId && requestedIds.has(tag.id));
    if (
      !selected ||
      new Set(selected.map((tag) => tag.id)).size !== requested.length ||
      !selected.some((tag) => tag.feed_ids.includes(feed.id))
    ) {
      return "resume_scope_unavailable";
    }
  }
  if (signal.aborted || !hasReadingAnchor(article.content_sanitized, feed.title, position.anchor))
    return "resume_content_changed";
  const list = await prepareReadingList(position, article, plan, signal);
  if (!list) return "resume_scope_unavailable";
  return { article, feeds, feedTags, list, folderId: plan.folderId ?? (plan.feedId ? feed.folder_id : null) };
}

function hasPosition() {
  return readReadingPosition() !== null;
}

export function useResumeReading() {
  const { t } = useTranslation("sidebar");
  const client = useQueryClient();
  const available = useSyncExternalStore(subscribeReadingPosition, hasPosition, () => false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function resume() {
    pending.current?.abort();
    const position = readReadingPosition();
    const before = useUiStore.getState();
    if (
      !position ||
      before.subscriptionsWorkspace ||
      before.browserCloseInFlight ||
      before.settingsOpen ||
      before.commandPaletteOpen
    )
      return;
    if (position.accountId !== before.selectedAccountId) {
      before.showToast(t("resume_other_account"));
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const generation = beginReadingResume();
    const cancel = () => controller.abort();
    for (const event of ["pointerdown", "wheel", "keydown", "input", "focusin"]) {
      document.addEventListener(event, cancel, { capture: true, signal, passive: true });
    }
    const unsubscribe = useUiStore.subscribe((state) => {
      if (
        state.selectedAccountId !== position.accountId ||
        state.selection !== before.selection ||
        state.viewMode !== before.viewMode ||
        state.selectedArticleId !== before.selectedArticleId ||
        state.contentMode !== before.contentMode ||
        state.browserCloseInFlight ||
        state.subscriptionsWorkspace ||
        state.settingsOpen ||
        state.commandPaletteOpen
      )
        cancel();
    });
    signal.addEventListener("abort", unsubscribe, { once: true });
    try {
      const checked = await checkPosition(position, signal);
      if (signal.aborted || generation !== readingPositionGeneration()) return;
      if (
        typeof checked === "string" ||
        isAccountKnownDeleted(client, position.accountId) ||
        !isScopeVisible(position)
      ) {
        before.showToast({
          message: t(typeof checked === "string" ? checked : "resume_scope_unavailable"),
          severity: "warning",
        });
        return;
      }
      if (client.isFetching({ queryKey: checked.list.queryKey, exact: true })) {
        before.showToast({ message: t("resume_failed"), severity: "warning" });
        return;
      }
      cancel();
      client.setQueryData(checked.list.queryKey, checked.list.data);
      client.setQueryData(
        queryKeys.feeds.byAccount(position.accountId),
        checked.feeds.filter((feed) => feed.account_id === position.accountId),
      );
      if (checked.feedTags)
        client.setQueryData(
          queryKeys.feedTags.byAccount(position.accountId),
          checked.feedTags.filter((tag) => tag.account_id === position.accountId),
        );
      client.setQueryData(queryKeys.articles.byId(position.articleId), checked.article);
      before.resumeReading(position, checked.folderId, checked.list.retain);
    } catch {
      if (!signal.aborted && generation === readingPositionGeneration()) {
        before.showToast({ message: t("resume_failed"), severity: "warning" });
      }
    } finally {
      cancel();
      if (pending.current === controller) pending.current = null;
    }
  }
  return available ? resume : null;
}
