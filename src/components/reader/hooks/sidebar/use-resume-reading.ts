import { Result } from "@praha/byethrow";
import { type QueryClient, type QueryKey, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import {
  type ArticleDto,
  type FeedDto,
  type FeedTagDto,
  type FolderDto,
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
import { tagArticlesQueryOptions, tagQueryKeys } from "@/hooks/use-tags";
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
import { type UiStoreState, useUiStore } from "@/stores/ui-store";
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
type PageBudget = { remaining: number };
type ResumeFailure =
  | "resume_scope_unavailable"
  | "resume_article_unavailable"
  | "resume_failed"
  | "resume_content_changed"
  | "resume_refresh_limit"
  | "resume_list_limit";
type StagedList = { queryKey: QueryKey; data: { pages: ArticleDto[][]; pageParams: number[] } };

type PageStage = {
  queryKey: QueryKey;
  pageSize: number;
  target: ArticleDto | undefined;
  loaded: ArticleDto[][];
  tail: string | undefined;
  probe: number;
  rebuild: boolean;
  pages: ArticleDto[][];
  pageParams: number[];
  index: number;
};

function matchesTarget(row: ArticleDto, target: ArticleDto | undefined) {
  return target !== undefined && row.id === target.id && row.feed_id === target.feed_id;
}

function createPageStage(client: QueryClient, query: ArticleListQuery, target?: ArticleDto): PageStage {
  const { queryKey, pageSize } = query;
  const original = client.getQueryData<ReturnType<typeof createInfiniteArticleQueryData<ArticleDto>> | ArticleDto[]>(
    queryKey,
  );
  const cached = Array.isArray(original) ? createInfiniteArticleQueryData<ArticleDto>(original) : original;
  const loaded = cached?.pages ?? [];
  const tail = target ? undefined : loaded.at(-1)?.at(-1)?.id;
  const record = client.getQueryCache().find({ queryKey, exact: true });
  const rebuild = Boolean(record?.state.isInvalidated);
  const known = target ? loaded.findIndex((page) => page.some((row) => matchesTarget(row, target))) : 0;
  const probe = known < 0 ? Math.max(0, loaded.length - 1) : known;
  return {
    queryKey,
    pageSize,
    target,
    loaded,
    tail,
    probe,
    rebuild,
    pages: rebuild ? [] : loaded.slice(),
    pageParams: rebuild ? [] : (cached?.pageParams.slice() ?? []),
    index: rebuild || !record?.isActive() || record.isStale() ? 0 : probe,
  };
}

function stageOffset(stage: PageStage) {
  const { pages, pageParams, index, pageSize } = stage;
  if (pages[index]) return pageParams[index];
  return index === 0 ? 0 : getNextArticlePageParam(pages[index - 1], pages, pageSize);
}

function isSamePage(rows: ArticleDto[], page: ArticleDto[]) {
  return rows.length === page.length && rows.every((row, i) => row.id === page[i].id);
}

function resetStage(stage: PageStage) {
  stage.rebuild = true;
  stage.pages.length = 0;
  stage.pageParams.length = 0;
  stage.index = 0;
}

function hasDuplicateArticle(pages: ArticleDto[][], page: ArticleDto[]) {
  const existing = new Set(pages.flatMap((rows) => rows.map((row) => row.id)));
  return page.some((row) => existing.has(row.id));
}

function isStageVerified(stage: PageStage, end: boolean) {
  if (stage.target) {
    return stage.pages.some((rows) => rows.some((row) => matchesTarget(row, stage.target)));
  }
  if (!stage.rebuild || end) return true;
  return (
    stage.pages.length >= stage.loaded.length &&
    (!stage.tail || stage.pages.some((rows) => rows.some((row) => row.id === stage.tail)))
  );
}

type StageOutcome = "continue" | "failed" | "exhausted" | { list: StagedList };

function prepareStageSlot(stage: PageStage, offset: number, page: ArticleDto[]): StageOutcome | null {
  const previous = stage.pages[stage.index];
  if (previous && !isSamePage(previous, page)) {
    resetStage(stage);
    if (offset !== 0) return "continue";
  }
  if (!stage.pages[stage.index] && stage.pages.length && hasDuplicateArticle(stage.pages, page)) {
    return "failed";
  }
  stage.pages[stage.index] = page;
  stage.pageParams[stage.index] = offset;
  if (!stage.rebuild && stage.index === 0 && stage.probe > 0) {
    stage.index = stage.probe;
    return "continue";
  }
  return null;
}

function applyStagePage(stage: PageStage, offset: number, page: ArticleDto[]): StageOutcome {
  const slot = prepareStageSlot(stage, offset, page);
  if (slot) return slot;
  const end = page.length < stage.pageSize;
  if (isStageVerified(stage, end)) {
    return { list: { queryKey: stage.queryKey, data: { pages: stage.pages, pageParams: stage.pageParams } } };
  }
  if (end) return "exhausted";
  stage.index++;
  return "continue";
}

async function stagePages(
  client: QueryClient,
  query: ArticleListQuery,
  signal: AbortSignal,
  budget: PageBudget,
  target?: ArticleDto,
): Promise<StagedList | ResumeFailure | null> {
  const stage = createPageStage(client, query, target);
  while (budget.remaining > 0 && !signal.aborted) {
    const offset = stageOffset(stage);
    if (offset === undefined) return null;
    budget.remaining--;
    const page = await query.readPage(offset);
    if (signal.aborted) return null;
    const outcome = applyStagePage(stage, offset, page);
    if (outcome === "continue") continue;
    if (outcome === "failed") return "resume_failed";
    if (outcome === "exhausted") return null;
    return outcome.list;
  }
  return stage.rebuild ? "resume_refresh_limit" : "resume_list_limit";
}

async function prepareReadingList(
  position: ReadingPosition,
  article: ArticleDto,
  plan: ReaderSourcePlan,
  signal: AbortSignal,
  client: QueryClient,
  budget: PageBudget,
): Promise<StagedList | ResumeFailure | null> {
  if (!plan.query) return null;
  const { accountId } = position;
  const query = targetQuery(plan, accountId, plan.query.filter);
  if (!query) return null;
  const readInPlace = article.is_read && position.retained && plan.query.filter === "unread";
  if (!readInPlace) return stagePages(client, query, signal, budget, article);
  if (plan.preservesRecentOrder) return null;
  const lookup = targetQuery(plan, accountId, "all");
  if (!lookup) return null;
  const unreadBudget = { remaining: budget.remaining - 1 };
  const visible = await stagePages(client, query, signal, unreadBudget);
  if (!visible || typeof visible === "string" || signal.aborted) return visible;
  budget.remaining = unreadBudget.remaining + 1;
  const verified = await stagePages(client, lookup, signal, budget, article);
  return verified && typeof verified !== "string" ? visible : verified;
}

type VerifiedScope = {
  article: ArticleDto;
  feeds: FeedDto[];
  feedTags: FeedTagDto[] | undefined;
  feed: FeedDto;
};
type CheckedPosition = {
  article: ArticleDto;
  feeds: FeedDto[];
  feedTags: FeedTagDto[] | undefined;
  list: StagedList;
  folderId: string | null;
};

async function loadResumeArticle(articleId: string, signal: AbortSignal): Promise<ArticleDto | ResumeFailure> {
  const result = await getArticle(articleId);
  if (Result.isFailure(result)) {
    const error = Result.unwrapError(result);
    return error.type === "UserVisible" && !error.kind ? "resume_article_unavailable" : "resume_failed";
  }
  const article = Result.unwrap(result);
  return article.id !== articleId || signal.aborted ? "resume_article_unavailable" : article;
}

function isArticleInScope(
  article: ArticleDto,
  position: ReadingPosition,
  filter: ReaderFilter,
  viewMode: ReaderFilter,
) {
  const filters = [filter, viewMode];
  if (filters.includes("starred") && !article.is_starred) return false;
  return !(filters.includes("unread") && article.is_read && !position.retained);
}

async function loadScopeData(accountId: string, plan: ReaderSourcePlan) {
  const [feeds, folders, feedTags] = await Promise.all([
    listFeeds(accountId).then(Result.unwrap()),
    plan.folderId ? listFolders(accountId).then(Result.unwrap()) : undefined,
    plan.feedTagScope ? listFeedTags(accountId).then(Result.unwrap()) : undefined,
  ]);
  return { feeds, folders, feedTags };
}

function isFeedScopeValid(plan: ReaderSourcePlan, accountId: string, feed: FeedDto, folders: FolderDto[] | undefined) {
  if (plan.feedId && plan.feedId !== feed.id) return false;
  if (!plan.folderId) return true;
  return (
    feed.folder_id === plan.folderId &&
    Boolean(folders?.some((folder) => folder.account_id === accountId && folder.id === plan.folderId))
  );
}

async function hasPlanTag(plan: ReaderSourcePlan, articleId: string) {
  if (!plan.tagId) return true;
  const tags = await getArticleTags(articleId).then(Result.unwrap());
  return tags.some((tag) => tag.id === plan.tagId);
}

function hasRequestedFeedTags(
  plan: ReaderSourcePlan,
  accountId: string,
  feed: FeedDto,
  feedTags: FeedTagDto[] | undefined,
) {
  const requested = plan.feedTagScope?.tagIds;
  if (!requested) return true;
  const requestedIds = new Set(requested);
  const selected = feedTags?.filter((tag) => tag.account_id === accountId && requestedIds.has(tag.id));
  if (!selected || new Set(selected.map((tag) => tag.id)).size !== requested.length) return false;
  return selected.some((tag) => tag.feed_ids.includes(feed.id));
}

async function verifyPositionScope(
  position: ReadingPosition,
  plan: ReaderSourcePlan,
  signal: AbortSignal,
): Promise<VerifiedScope | ResumeFailure> {
  const { accountId, articleId } = position;
  const article = await loadResumeArticle(articleId, signal);
  if (typeof article === "string") return article;
  const query = plan.query;
  if (!query || !isArticleInScope(article, position, query.filter, plan.effectiveViewMode)) {
    return "resume_scope_unavailable";
  }
  const { feeds, folders, feedTags } = await loadScopeData(accountId, plan);
  const feed = feeds.find((item) => item.account_id === accountId && item.id === article.feed_id);
  if (!feed || signal.aborted || !isFeedScopeValid(plan, accountId, feed, folders)) {
    return "resume_scope_unavailable";
  }
  if (!(await hasPlanTag(plan, article.id))) return "resume_scope_unavailable";
  if (!hasRequestedFeedTags(plan, accountId, feed, feedTags)) return "resume_scope_unavailable";
  if (signal.aborted || !hasReadingAnchor(article.content_sanitized, feed.title, position.anchor)) {
    return "resume_content_changed";
  }
  return { article, feeds, feedTags, feed };
}

async function checkPosition(
  position: ReadingPosition,
  signal: AbortSignal,
  client: QueryClient,
  budget: PageBudget,
): Promise<CheckedPosition | ResumeFailure> {
  const { accountId, selection, viewMode } = position;
  const plan = resolveReaderSourcePlan(selection, viewMode, accountId);
  if (!plan.query || !isScopeVisible(position)) return "resume_scope_unavailable";
  const scope = await verifyPositionScope(position, plan, signal);
  if (typeof scope === "string") return scope;
  const list = await prepareReadingList(position, scope.article, plan, signal, client, budget);
  if (typeof list === "string") return list;
  if (!list) return "resume_scope_unavailable";
  return {
    article: scope.article,
    feeds: scope.feeds,
    feedTags: scope.feedTags,
    list,
    folderId: plan.folderId ?? (plan.feedId ? scope.feed.folder_id : null),
  };
}

function resumeKeys(position: ReadingPosition): QueryKey[] {
  const { accountId, articleId, selection, viewMode } = position;
  const plan = resolveReaderSourcePlan(selection, viewMode, accountId);
  const keys: QueryKey[] = [queryKeys.articles.byId(articleId), queryKeys.feeds.byAccount(accountId)];
  if (plan.folderId) keys.push([...queryKeys.folders.root, accountId]);
  if (plan.feedTagScope) keys.push(queryKeys.feedTags.byAccount(accountId));
  if (plan.tagId) keys.push(tagQueryKeys.articleTags.byArticle(articleId));
  const modes = new Set([plan.query?.filter]);
  if (position.retained && plan.query?.filter === "unread") modes.add("all");
  for (const mode of modes) {
    const query = mode && targetQuery(plan, accountId, mode);
    if (query) keys.push(query.queryKey);
  }
  return keys;
}

function waitForIdle(client: QueryClient, busy: () => boolean, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const release = () => {
      untrackQueries();
      untrackSync();
      signal.removeEventListener("abort", release);
      resolve();
    };
    const check = () => {
      if (!busy()) release();
    };
    const untrackQueries = client.getQueryCache().subscribe(check);
    const untrackSync = useUiStore.subscribe(check);
    signal.addEventListener("abort", release, { once: true });
    if (signal.aborted) release();
    else check();
  });
}

function isAccountSyncing(accountId: string) {
  const { active, activeAccountIds } = useUiStore.getState().syncProgress;
  return active && (activeAccountIds.size === 0 || activeAccountIds.has(accountId));
}

async function checkStablePosition(position: ReadingPosition, signal: AbortSignal, client: QueryClient) {
  const keys = resumeKeys(position);
  const busy = () =>
    isAccountSyncing(position.accountId) || keys.some((key) => client.getQueryState(key)?.fetchStatus === "fetching");
  for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
    if (busy()) await waitForIdle(client, busy, signal);
    if (signal.aborted) return null;
    const snapshot = keys.map((key) => client.getQueryState(key));
    const lastSync = useUiStore.getState().syncProgress.lastSettledSessionId;
    const checked = await checkPosition(position, signal, client, { remaining: maxPageReads }).catch(
      () => "resume_failed" as const,
    );
    if (signal.aborted) return null;
    const changed = keys.some((key, index) => {
      const latest = client.getQueryState(key);
      return (
        snapshot[index]?.data !== latest?.data ||
        Boolean(snapshot[index]?.isInvalidated) !== Boolean(latest?.isInvalidated)
      );
    });
    if (!busy() && !changed && lastSync === useUiStore.getState().syncProgress.lastSettledSessionId) return checked;
  }
  return "resume_failed";
}

function hasPosition() {
  return readReadingPosition() !== null;
}

function isResumeBlocked(state: UiStoreState) {
  return Boolean(
    state.subscriptionsWorkspace || state.browserCloseInFlight || state.settingsOpen || state.commandPaletteOpen,
  );
}

function hasResumeContextChanged(state: UiStoreState, before: UiStoreState, position: ReadingPosition) {
  return (
    state.selectedAccountId !== position.accountId ||
    state.selection !== before.selection ||
    state.viewMode !== before.viewMode ||
    state.selectedArticleId !== before.selectedArticleId ||
    state.contentMode !== before.contentMode ||
    state.browserCloseInFlight ||
    state.subscriptionsWorkspace ||
    state.settingsOpen ||
    state.commandPaletteOpen
  );
}

function startResumeRun(
  controller: AbortController,
  position: ReadingPosition,
  before: UiStoreState,
  t: TFunction<"sidebar">,
  onAbort: () => void,
) {
  const { signal } = controller;
  const generation = beginReadingResume();
  const cancel = () => controller.abort();
  for (const event of ["pointerdown", "wheel", "keydown", "input", "focusin"]) {
    document.addEventListener(event, cancel, { capture: true, signal, passive: true });
  }
  const unsubscribe = useUiStore.subscribe((state) => {
    if (hasResumeContextChanged(state, before, position)) cancel();
  });
  const timeout = window.setTimeout(() => {
    cancel();
    if (generation === readingPositionGeneration())
      before.showToast({
        message: t(isAccountSyncing(position.accountId) ? "resume_sync_pending" : "resume_failed"),
        severity: "warning",
      });
  }, resumeTimeoutMs);
  const cancelled = new Promise<null>((resolve) => {
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timeout);
        unsubscribe();
        onAbort();
        resolve(null);
      },
      { once: true },
    );
  });
  return { generation, cancelled };
}

function resolveResumeOutcome(
  checked: CheckedPosition | ResumeFailure,
  client: QueryClient,
  position: ReadingPosition,
): CheckedPosition | ResumeFailure {
  if (typeof checked === "string") return checked;
  if (isAccountKnownDeleted(client, position.accountId) || !isScopeVisible(position)) {
    return "resume_scope_unavailable";
  }
  return checked;
}

function applyResumeResult(
  client: QueryClient,
  position: ReadingPosition,
  checked: CheckedPosition,
  before: UiStoreState,
) {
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
}

function showResumeFailureToast(
  signal: AbortSignal,
  generation: number,
  before: UiStoreState,
  t: TFunction<"sidebar">,
) {
  if (signal.aborted || generation !== readingPositionGeneration()) return;
  before.showToast({ message: t("resume_failed"), severity: "warning" });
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
    if (!position || isResumeBlocked(before)) return;
    if (position.accountId !== before.selectedAccountId) {
      before.showToast({ message: t("resume_other_account"), severity: "warning" });
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    pending.current = controller;
    const { signal } = controller;
    const { generation, cancelled } = startResumeRun(controller, position, before, t, () => {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    });
    try {
      const checked = await Promise.race([checkStablePosition(position, signal, client), cancelled]);
      if (!checked || signal.aborted || generation !== readingPositionGeneration()) return;
      const outcome = resolveResumeOutcome(checked, client, position);
      if (typeof outcome === "string") {
        before.showToast({ message: t(outcome), severity: "warning" });
        return;
      }
      controller.abort();
      applyResumeResult(client, position, outcome, before);
    } catch {
      showResumeFailureToast(signal, generation, before, t);
    } finally {
      controller.abort();
    }
  }
  return available ? { resume, busy } : null;
}
