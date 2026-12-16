import { Result } from "@praha/byethrow";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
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
  getNextArticlePageParam,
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

const maxPageReads = 4;
const resumeTimeoutMs = 5000;
type ArticleListQuery = NonNullable<ReturnType<typeof targetQuery>>;

async function stagePages(
  client: QueryClient,
  query: ArticleListQuery,
  signal: AbortSignal,
  remaining: number,
  target?: ArticleDto,
) {
  const { queryKey, pageSize } = query;
  const original = client.getQueryData<ReturnType<typeof createInfiniteArticleQueryData<ArticleDto>> | ArticleDto[]>(
    queryKey,
  );
  const cached = Array.isArray(original) ? createInfiniteArticleQueryData<ArticleDto>(original) : original;
  const pages = cached?.pages.slice() ?? [];
  const pageParams = cached?.pageParams.slice() ?? [];
  const matches = (row: ArticleDto) => target !== undefined && row.id === target.id && row.feed_id === target.feed_id;
  const known = target ? pages.findIndex((page) => page.some(matches)) : 0;
  let index = known < 0 ? Math.max(0, pages.length - 1) : known;
  for (let count = 0; count < remaining && !signal.aborted; count++) {
    const previous = pages[index];
    const offset = previous
      ? pageParams[index]
      : index === 0
        ? 0
        : getNextArticlePageParam(pages[index - 1], pages, pageSize);
    if (offset === undefined) return null;
    const page = await query.readPage(offset);
    if (signal.aborted) return null;
    if (previous && (previous.length !== page.length || previous.some((row, i) => row.id !== page[i].id)))
      return "resume_failed";
    if (!previous && pages.length) {
      const existing = new Set(pages.flatMap((rows) => rows.map((row) => row.id)));
      if (page.some((row) => existing.has(row.id))) return "resume_failed";
    }
    pages[index] = page;
    pageParams[index] = offset;
    if (!target || page.some(matches)) return { queryKey, data: { pages, pageParams }, original };
    if (page.length < pageSize) return null;
    index++;
  }
  return "resume_list_limit";
}

async function prepareReadingList(
  position: ReadingPosition,
  article: ArticleDto,
  plan: ReaderSourcePlan,
  signal: AbortSignal,
  client: QueryClient,
) {
  if (!plan.query) return null;
  const { accountId } = position;
  const query = targetQuery(plan, accountId, plan.query.filter);
  if (!query) return null;
  const readInPlace = article.is_read && position.retained && plan.query.filter === "unread";
  if (!readInPlace) return stagePages(client, query, signal, maxPageReads, article);
  if (plan.preservesRecentOrder) return null;
  const lookup = targetQuery(plan, accountId, "all");
  if (!lookup) return null;
  const visible = await stagePages(client, query, signal, 1);
  if (!visible || typeof visible === "string" || signal.aborted) return visible;
  const verified = await stagePages(client, lookup, signal, maxPageReads - 1, article);
  return verified && typeof verified !== "string" ? visible : verified;
}

async function checkPosition(position: ReadingPosition, signal: AbortSignal, client: QueryClient) {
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
  const list = await prepareReadingList(position, article, plan, signal, client);
  if (typeof list === "string") return list;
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
  const [busy, setBusy] = useState(false);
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
    setBusy(true);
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
    const watched = [
      queryKeys.articles.byId(position.articleId),
      queryKeys.feeds.byAccount(position.accountId),
      queryKeys.feedTags.byAccount(position.accountId),
    ].map((key) => ({ key, state: client.getQueryState(key) }));
    const timeout = window.setTimeout(() => {
      cancel();
      if (generation === readingPositionGeneration())
        before.showToast({ message: t("resume_failed"), severity: "warning" });
    }, resumeTimeoutMs);
    const cancelled = new Promise<null>((resolve) => {
      signal.addEventListener(
        "abort",
        () => {
          window.clearTimeout(timeout);
          unsubscribe();
          if (pending.current === controller) {
            pending.current = null;
            setBusy(false);
          }
          resolve(null);
        },
        { once: true },
      );
    });
    try {
      const checked = await Promise.race([checkPosition(position, signal, client), cancelled]);
      if (!checked || signal.aborted || generation !== readingPositionGeneration()) return;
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
      if (
        client.isFetching({ queryKey: checked.list.queryKey, exact: true }) ||
        client.getQueryData(checked.list.queryKey) !== checked.list.original ||
        watched.some(({ key, state }) => client.getQueryState(key) !== state || state?.fetchStatus === "fetching")
      ) {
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
      before.resumeReading({ ...position, retained: position.retained && checked.article.is_read }, checked.folderId);
    } catch {
      if (!signal.aborted && generation === readingPositionGeneration()) {
        before.showToast({ message: t("resume_failed"), severity: "warning" });
      }
    } finally {
      cancel();
    }
  }
  return available ? { resume, busy } : null;
}
