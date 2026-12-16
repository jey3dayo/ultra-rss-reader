import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { MAX_IPC_PAGINATION_LIMIT, MAX_IPC_PAGINATION_OFFSET } from "@/api/schemas/commands/shared";
import {
  type ArticleDto,
  getArticle,
  getArticleTags,
  listArticles,
  listFeeds,
  listFeedTags,
  listFolders,
  listMuteKeywords,
  listRecentArticles,
} from "@/api/tauri-commands";
import { isAccountKnownDeleted } from "@/hooks/article-cache-projection";
import { queryKeys } from "@/lib/query/query-invalidation";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";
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

async function isListed(position: ReadingPosition, article: ArticleDto, signal: AbortSignal) {
  const { selection, accountId } = position;
  const recent = selection.type === "smart" && selection.kind === "recent";
  if (!recent && !(await listMuteKeywords().then(Result.unwrap())).length) return true;
  for (let offset = 0; offset <= MAX_IPC_PAGINATION_OFFSET && !signal.aborted; offset += MAX_IPC_PAGINATION_LIMIT) {
    const articles = await (recent
      ? listRecentArticles(accountId, offset, MAX_IPC_PAGINATION_LIMIT, "all")
      : listArticles(article.feed_id, false, offset, MAX_IPC_PAGINATION_LIMIT)
    ).then(Result.unwrap());
    if (articles.some((row) => row.id === article.id && row.feed_id === article.feed_id)) return true;
    if (articles.length < MAX_IPC_PAGINATION_LIMIT) break;
  }
  return false;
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
    const selected = feedTags?.filter((tag) => tag.account_id === accountId && requested.includes(tag.id));
    if (
      !selected ||
      new Set(selected.map((tag) => tag.id)).size !== requested.length ||
      !selected.some((tag) => tag.feed_ids.includes(feed.id))
    ) {
      return "resume_scope_unavailable";
    }
  }
  if (signal.aborted || !(await isListed(position, article, signal)) || signal.aborted)
    return "resume_scope_unavailable";
  if (!hasReadingAnchor(article.content_sanitized, feed.title, position.anchor)) return "resume_content_changed";
  return { article, feeds, feedTags, folderId: plan.folderId ?? (plan.feedId ? feed.folder_id : null) };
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
      cancel();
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
      before.resumeReading(position, checked.folderId);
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
