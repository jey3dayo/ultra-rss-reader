import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import type { ArticleDto, FeedDto, FeedTagDto, FeedTaggedArticleScope } from "@/api/tauri-commands";
import { subscribeToArticleProjection } from "@/hooks/article-cache-projection";
import { useAccountArticles, useArticles, useFolderArticles, useRecentArticles } from "@/hooks/use-articles";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { useFeeds } from "@/hooks/use-feeds";
import { useFolders } from "@/hooks/use-folders";
import { adoptSnapshotByKey, useScreenSnapshot } from "@/hooks/use-screen-snapshot";
import { useArticlesByTag, useTags } from "@/hooks/use-tags";
import {
  collectRetainedArticlesFromSources,
  mergeResolvedArticlesWithRetained,
  mergeRetainedArticlesSnapshot,
  type RetainedArticlesSnapshot,
} from "@/lib/articles/article-list";
import { queryKeys } from "@/lib/query/query-invalidation";
import { getArticleDetailQueryId } from "@/lib/query/query-keys";
import {
  hasFeedTagFilter,
  type ReaderQuerySelection,
  type ReaderSelectionAvailability,
  type ReaderSourceKind,
  type ReaderSourcePlan,
  resolveReaderSourcePlan,
  shouldRecoverUnavailableReaderSelection,
} from "@/lib/reader/reader-query";
import { resolveReaderSourceArticles, resolveReaderSourceValue } from "@/lib/reader/reader-source-articles";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import { useUiStore } from "@/stores/ui-store";
import type { UseArticleListSourcesParams, UseArticleListSourcesResult } from "./article-list-controller.types";

type ArticleListPrimarySourceSnapshot = {
  contextKey: string;
  articles: ArticleDto[] | undefined;
};

type SourceArticleQuery = ReturnType<typeof useArticles>;
type SourceArticleQueries = {
  feed: SourceArticleQuery;
  folder: SourceArticleQuery;
  tag: SourceArticleQuery;
  recent: SourceArticleQuery;
  account: SourceArticleQuery;
};

function useResumedArticle(id: string | null) {
  const client = useQueryClient();
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!id) return () => {};
      return client.getQueryCache().subscribe(({ query }) => {
        if (getArticleDetailQueryId(query.queryKey) === id) notify();
      });
    },
    [client, id],
  );
  return useSyncExternalStore(
    subscribe,
    () => (id ? client.getQueryData<ArticleDto>(queryKeys.articles.byId(id)) : undefined),
    () => undefined,
  );
}

function resolveLatestFeedsForAccount(feeds: FeedDto[] | undefined, selectedAccountId: string | null) {
  if (feeds === undefined || selectedAccountId === null) {
    return feeds;
  }

  return feeds.filter((feed) => feed.account_id === selectedAccountId);
}

function resolveLatestFeedArticles(articles: ArticleDto[] | undefined, feedId: string | null) {
  if (articles === undefined || feedId === null) {
    return articles;
  }

  return articles.every((article) => article.feed_id === feedId) ? articles : undefined;
}

function resolveLatestAccountArticles(params: {
  articles: ArticleDto[] | undefined;
  sourceKind: ReaderSourceKind;
  feeds: FeedDto[] | undefined;
}) {
  const { articles, sourceKind, feeds } = params;
  if (articles === undefined || sourceKind === "feed" || sourceKind === "tag") {
    return articles;
  }

  if (feeds === undefined) {
    return undefined;
  }

  const feedIds = new Set(feeds.map((feed) => feed.id));
  return articles.filter((article) => feedIds.has(article.feed_id));
}

function recoverStaleReaderSelection(selection: UseArticleListSourcesParams["selection"]): void {
  const currentSelection = useUiStore.getState().selection;

  if (hasFeedTagFilter(currentSelection)) return;
  switch (selection.type) {
    case "feed":
      if (currentSelection.type !== "feed" || currentSelection.feedId !== selection.feedId) {
        return;
      }
      break;
    case "folder":
      if (currentSelection.type !== "folder" || currentSelection.folderId !== selection.folderId) {
        return;
      }
      break;
    case "tag":
      if (currentSelection.type !== "tag" || currentSelection.tagId !== selection.tagId) {
        return;
      }
      break;
    default:
      return;
  }

  useUiStore.getState().selectAll();
}

function resolvePrimaryArticleQuery(sourceKind: ReaderSourceKind, queries: SourceArticleQueries): SourceArticleQuery {
  switch (sourceKind) {
    case "feed":
      return queries.feed;
    case "folder":
      return queries.folder;
    case "tag":
      return queries.tag;
    case "recent":
      return queries.recent;
    default:
      return queries.account;
  }
}

function useArticleListSourceQueries(sourcePlan: ReaderSourcePlan, selectedAccountId: string | null) {
  const scope = sourcePlan.feedTagScope;
  const accountOptions = scope?.kind === "account" ? { feedTagScope: scope } : {};
  const folderOptions = scope?.kind === "folder" ? { feedTagScope: scope } : {};
  const feedTags = useFeedTags(scope?.accountId ?? null);
  const { data: feeds, isLoading: isLoadingFeeds } = useFeeds(selectedAccountId);
  const { data: folders, isLoading: isLoadingFolders } = useFolders(selectedAccountId);
  const { data: tags, isError: articleTagsUnavailable, isPending: articleTagsPending } = useTags();
  const allFeedArticlesQuery = useArticles(sourcePlan.feedId, { mode: "all" });
  const feedArticlesQuery = useArticles(sourcePlan.feedId, { mode: sourcePlan.feedMode });
  const allAccountArticlesQuery = useAccountArticles(sourcePlan.accountId, { mode: "all", ...accountOptions });
  const accountArticlesQuery = useAccountArticles(sourcePlan.accountId, {
    mode: sourcePlan.accountMode,
    ...accountOptions,
  });
  const folderArticlesQuery = useFolderArticles(sourcePlan.folderId, {
    mode: sourcePlan.folderMode,
    ...folderOptions,
  });
  const allFolderArticlesQuery = useFolderArticles(sourcePlan.folderId, { mode: "all", ...folderOptions });
  const recentArticlesQuery = useRecentArticles(sourcePlan.sourceKind === "recent" ? sourcePlan.accountId : null, {
    mode: sourcePlan.recentMode,
  });
  const tagArticlesQuery = useArticlesByTag(sourcePlan.tagId, selectedAccountId, { mode: sourcePlan.tagMode });
  const primaryArticleQuery = resolvePrimaryArticleQuery(sourcePlan.sourceKind, {
    feed: feedArticlesQuery,
    folder: folderArticlesQuery,
    tag: tagArticlesQuery,
    recent: recentArticlesQuery,
    account: accountArticlesQuery,
  });

  return {
    scope,
    feedTags,
    feeds,
    isLoadingFeeds,
    folders,
    isLoadingFolders,
    tags,
    articleTagsUnavailable,
    articleTagsPending,
    allFeedArticles: allFeedArticlesQuery.data,
    articles: feedArticlesQuery.data,
    isLoadingFeedArticles: feedArticlesQuery.isLoading,
    allAccountArticles: allAccountArticlesQuery.data,
    accountArticles: accountArticlesQuery.data,
    isLoadingAccountArticles: accountArticlesQuery.isLoading,
    folderArticles: folderArticlesQuery.data,
    isLoadingFolderArticles: folderArticlesQuery.isLoading,
    allFolderArticles: allFolderArticlesQuery.data,
    recentArticles: recentArticlesQuery.data,
    isLoadingRecentArticles: recentArticlesQuery.isLoading,
    tagArticles: tagArticlesQuery.data,
    isLoadingTagArticles: tagArticlesQuery.isLoading,
    primaryArticleQuery,
  };
}

function useResolvedSourceData(
  sourcePlan: ReaderSourcePlan,
  selectedAccountId: string | null,
  queries: ReturnType<typeof useArticleListSourceQueries>,
) {
  const { feeds, articles, allFeedArticles, accountArticles, allAccountArticles, recentArticles } = queries;
  const { folderArticles, allFolderArticles } = queries;
  const latestFeeds = useMemo(() => resolveLatestFeedsForAccount(feeds, selectedAccountId), [feeds, selectedAccountId]);
  const latestFeedArticles = useMemo(
    () => resolveLatestFeedArticles(articles, sourcePlan.feedId),
    [articles, sourcePlan.feedId],
  );
  const latestAllFeedArticles = useMemo(
    () => resolveLatestFeedArticles(allFeedArticles, sourcePlan.feedId),
    [allFeedArticles, sourcePlan.feedId],
  );
  const latestAccountArticles = useMemo(
    () =>
      resolveLatestAccountArticles({
        articles: accountArticles,
        sourceKind: sourcePlan.sourceKind,
        feeds: latestFeeds,
      }),
    [accountArticles, latestFeeds, sourcePlan.sourceKind],
  );
  const latestAllAccountArticles = useMemo(
    () =>
      resolveLatestAccountArticles({
        articles: allAccountArticles,
        sourceKind: sourcePlan.sourceKind,
        feeds: latestFeeds,
      }),
    [allAccountArticles, latestFeeds, sourcePlan.sourceKind],
  );
  const latestRecentArticles = useMemo(
    () =>
      resolveLatestAccountArticles({
        articles: recentArticles,
        sourceKind: sourcePlan.sourceKind,
        feeds: latestFeeds,
      }),
    [latestFeeds, recentArticles, sourcePlan.sourceKind],
  );
  const latestFolderArticles = useMemo(
    () =>
      resolveLatestAccountArticles({
        articles: folderArticles,
        sourceKind: "folder",
        feeds: latestFeeds,
      }),
    [folderArticles, latestFeeds],
  );
  const latestAllFolderArticles = useMemo(
    () =>
      resolveLatestAccountArticles({
        articles: allFolderArticles,
        sourceKind: "folder",
        feeds: latestFeeds,
      }),
    [allFolderArticles, latestFeeds],
  );
  const feedsSnapshotCandidate = useMemo(
    () =>
      selectedAccountId !== null && latestFeeds !== undefined
        ? { accountId: selectedAccountId, feeds: latestFeeds }
        : null,
    [latestFeeds, selectedAccountId],
  );
  const { snapshot: feedsSnapshot } = useScreenSnapshot(feedsSnapshotCandidate, feedsSnapshotCandidate !== null);
  const adoptedFeedsSnapshot = adoptSnapshotByKey(feedsSnapshot, "accountId", selectedAccountId);

  return {
    latestFeeds,
    latestFeedArticles,
    latestAllFeedArticles,
    latestAccountArticles,
    latestAllAccountArticles,
    latestRecentArticles,
    latestFolderArticles,
    latestAllFolderArticles,
    resolvedFeeds: adoptedFeedsSnapshot?.feeds ?? latestFeeds,
  };
}

function hasLoadedSelectedSource(
  selection: ReaderQuerySelection,
  articles: {
    feed: ArticleDto[] | undefined;
    folder: ArticleDto[] | undefined;
    tag: ArticleDto[] | undefined;
  },
): boolean {
  switch (selection.type) {
    case "feed":
      return (articles.feed?.length ?? 0) > 0;
    case "folder":
      return (articles.folder?.length ?? 0) > 0;
    case "tag":
      return (articles.tag?.length ?? 0) > 0;
    default:
      return false;
  }
}

function isSelectedSourceLoading(
  selection: ReaderQuerySelection,
  loading: {
    feed: boolean;
    folderArticles: ArticleDto[] | undefined;
    isLoadingFolderArticles: boolean;
    isLoadingFeeds: boolean;
    isLoadingFolders: boolean;
    tag: boolean;
  },
): boolean {
  switch (selection.type) {
    case "feed":
      return loading.feed;
    case "folder":
      return (
        loading.folderArticles === undefined ||
        loading.isLoadingFolderArticles ||
        loading.isLoadingFeeds ||
        loading.isLoadingFolders
      );
    case "tag":
      return loading.tag;
    default:
      return false;
  }
}

function buildSelectionAvailability(params: {
  folders: UseArticleListSourcesResult["searchScopeMetadata"]["folders"];
  latestFeeds: FeedDto[] | undefined;
  tags: UseArticleListSourcesResult["searchScopeMetadata"]["tags"];
}): ReaderSelectionAvailability {
  const { folders, latestFeeds, tags } = params;
  const folderIds =
    folders !== undefined
      ? new Set([
          ...folders.map((folder) => folder.id),
          ...(latestFeeds ?? []).flatMap((feed) => (feed.folder_id ? [feed.folder_id] : [])),
        ])
      : undefined;

  return {
    ...(latestFeeds !== undefined ? { feedIds: new Set(latestFeeds.map((feed) => feed.id)) } : {}),
    ...(folderIds !== undefined ? { folderIds } : {}),
    ...(tags !== undefined ? { tagIds: new Set(tags.map((tag) => tag.id)) } : {}),
  };
}

function useRecoverUnavailableSelectionEffect(params: {
  selection: ReaderQuerySelection;
  folders: UseArticleListSourcesResult["searchScopeMetadata"]["folders"];
  tags: UseArticleListSourcesResult["searchScopeMetadata"]["tags"];
  folderArticles: ArticleDto[] | undefined;
  latestFeeds: FeedDto[] | undefined;
  latestFeedArticles: ArticleDto[] | undefined;
  latestFolderArticles: ArticleDto[] | undefined;
  tagArticles: ArticleDto[] | undefined;
  isLoadingFeedArticles: boolean;
  isLoadingFeeds: boolean;
  isLoadingFolderArticles: boolean;
  isLoadingFolders: boolean;
  isLoadingTagArticles: boolean;
}) {
  const {
    selection,
    folders,
    tags,
    folderArticles,
    latestFeeds,
    latestFeedArticles,
    latestFolderArticles,
    tagArticles,
    isLoadingFeedArticles,
    isLoadingFeeds,
    isLoadingFolderArticles,
    isLoadingFolders,
    isLoadingTagArticles,
  } = params;

  useEffect(() => {
    const selectedSourceHasLoadedArticles = hasLoadedSelectedSource(selection, {
      feed: latestFeedArticles,
      folder: latestFolderArticles,
      tag: tagArticles,
    });
    const selectedSourceIsLoading = isSelectedSourceLoading(selection, {
      feed: isLoadingFeedArticles,
      folderArticles,
      isLoadingFolderArticles,
      isLoadingFeeds,
      isLoadingFolders,
      tag: isLoadingTagArticles,
    });
    if (selectedSourceIsLoading || selectedSourceHasLoadedArticles) {
      return;
    }

    const availability = buildSelectionAvailability({ folders, latestFeeds, tags });
    if (shouldRecoverUnavailableReaderSelection(selection, availability)) {
      recoverStaleReaderSelection(selection);
    }
  }, [
    folders,
    folderArticles,
    isLoadingFeedArticles,
    isLoadingFeeds,
    isLoadingFolderArticles,
    isLoadingFolders,
    isLoadingTagArticles,
    latestFeedArticles,
    latestFeeds,
    latestFolderArticles,
    selection,
    tagArticles,
    tags,
  ]);
}

function resolveProjectedRetainedSnapshot(params: {
  previous: RetainedArticlesSnapshot | null;
  contextKey: string;
  id: string;
  project: (article: ArticleDto) => ArticleDto;
  primarySourceArticles: ArticleDto[] | undefined;
  retainedArticleIds: Set<string>;
  viewMode: ViewMode;
}): RetainedArticlesSnapshot | null {
  const { previous, contextKey, id, project, primarySourceArticles, retainedArticleIds, viewMode } = params;
  const rows = previous?.contextKey === contextKey ? previous.articles : [];
  const existing = rows.find((row) => row.id === id) ?? primarySourceArticles?.find((row) => row.id === id);
  if (!existing) return previous;
  const confirmed = project(existing);
  const leavingStarred = viewMode === "starred" && existing.is_starred && !confirmed.is_starred;
  if (!retainedArticleIds.has(id) && !leavingStarred) return previous;
  return mergeRetainedArticlesSnapshot({
    previous,
    contextKey,
    retainedArticleIds: new Set([...retainedArticleIds, id]),
    currentRetainedArticles: [confirmed],
  });
}

function useRetainedArticlesSnapshot(params: {
  queryClient: ReturnType<typeof useQueryClient>;
  scope: FeedTaggedArticleScope | undefined;
  sourceKey: string;
  primarySourceArticles: ArticleDto[] | undefined;
  retainedArticleIds: Set<string>;
  viewMode: ViewMode;
  currentRetainedArticles: ArticleDto[];
}): RetainedArticlesSnapshot | null {
  const {
    queryClient,
    scope,
    sourceKey,
    primarySourceArticles,
    retainedArticleIds,
    viewMode,
    currentRetainedArticles,
  } = params;
  const [retainedArticlesSnapshot, setRetainedArticlesSnapshot] = useState<RetainedArticlesSnapshot | null>(null);

  useEffect(() => {
    if (!scope || viewMode === "all") return;
    return subscribeToArticleProjection(queryClient, (id, project) => {
      setRetainedArticlesSnapshot((previous) =>
        resolveProjectedRetainedSnapshot({
          previous,
          contextKey: sourceKey,
          id,
          project,
          primarySourceArticles,
          retainedArticleIds,
          viewMode,
        }),
      );
    });
  }, [queryClient, scope, sourceKey, primarySourceArticles, retainedArticleIds, viewMode]);

  useEffect(() => {
    if (retainedArticleIds.size === 0) {
      // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- false-positive (false positive: the consumer guards on the same condition), docs/react-doctor-warning-classification-249.md#use-article-list-sources-false-positive（use-article-list-sources.ts:311 は false-positive）
      setRetainedArticlesSnapshot(null);
      return;
    }

    setRetainedArticlesSnapshot((previous) => {
      return mergeRetainedArticlesSnapshot({
        previous,
        contextKey: sourceKey,
        retainedArticleIds,
        currentRetainedArticles,
      });
    });
  }, [currentRetainedArticles, retainedArticleIds, sourceKey]);

  return retainedArticlesSnapshot;
}

function collectCurrentRetainedArticles(params: {
  scope: FeedTaggedArticleScope | undefined;
  retainedArticleIds: Set<string>;
  primarySourceArticles: ArticleDto[] | undefined;
  latestAccountArticles: ArticleDto[] | undefined;
  latestFolderArticles: ArticleDto[] | undefined;
  latestAllFolderArticles: ArticleDto[] | undefined;
  latestRecentArticles: ArticleDto[] | undefined;
  latestFeedArticles: ArticleDto[] | undefined;
  latestAllFeedArticles: ArticleDto[] | undefined;
  latestAllAccountArticles: ArticleDto[] | undefined;
  tagArticles: ArticleDto[] | undefined;
}): ArticleDto[] {
  const {
    scope,
    retainedArticleIds,
    primarySourceArticles,
    latestAccountArticles,
    latestFolderArticles,
    latestAllFolderArticles,
    latestRecentArticles,
    latestFeedArticles,
    latestAllFeedArticles,
    latestAllAccountArticles,
    tagArticles,
  } = params;

  return collectRetainedArticlesFromSources({
    retainedArticleIds,
    sources: scope
      ? [primarySourceArticles, scope.kind === "account" ? latestAllAccountArticles : latestAllFolderArticles]
      : [
          primarySourceArticles,
          latestAccountArticles,
          latestFolderArticles,
          latestAllFolderArticles,
          latestRecentArticles,
          latestFeedArticles,
          latestAllFeedArticles,
          latestAllAccountArticles,
          tagArticles,
        ],
  });
}

function resolveRetainedArticlesWithResume(params: {
  merged: ArticleDto[] | undefined;
  resume: { articleId: string } | null;
  resumedArticle: ArticleDto | undefined;
  retainedArticleIds: Set<string>;
  sourcePlan: ReaderSourcePlan;
}): ArticleDto[] | undefined {
  const { merged, resume, resumedArticle, retainedArticleIds, sourcePlan } = params;
  if (!resume || !merged || !resumedArticle) return merged;
  const index = merged.findIndex((row) => row.id === resume.articleId);
  if (index >= 0) return merged.map((row) => (row.id === resume.articleId ? resumedArticle : row));
  if (
    !sourcePlan.preservesRecentOrder &&
    retainedArticleIds.has(resume.articleId) &&
    sourcePlan.query?.filter === "unread"
  ) {
    return [resumedArticle, ...merged];
  }
  return merged;
}

function resolveTaggedFeedIds(
  scope: FeedTaggedArticleScope | undefined,
  feedTags: FeedTagDto[] | undefined,
  latestFeeds: FeedDto[] | undefined,
): ReadonlySet<string> | undefined {
  if (!scope) return undefined;
  if (!feedTags) return new Set<string>();
  const requested = new Set(scope.tagIds);
  const selectedTags = feedTags.filter((tag) => tag.account_id === scope.accountId && requested.has(tag.id));
  if (selectedTags.length !== requested.size) return new Set<string>();
  const taggedFeeds = new Set(selectedTags.flatMap((tag) => tag.feed_ids));
  return new Set(
    latestFeeds
      ?.filter((feed) => taggedFeeds.has(feed.id) && (scope.kind === "account" || scope.folderId === feed.folder_id))
      .map((feed) => feed.id),
  );
}

function resolveScopedArticles(
  taggedFeedIds: ReadonlySet<string> | undefined,
  isPrimaryError: boolean,
  articles: ArticleDto[] | undefined,
): ArticleDto[] | undefined {
  if (!taggedFeedIds) return articles;
  if (isPrimaryError) return undefined;
  return articles?.filter((article) => taggedFeedIds.has(article.feed_id));
}

function resolveResumedArticle(
  resumed: ArticleDto | undefined,
  latestFeeds: FeedDto[] | undefined,
  folderId: string | null,
): ArticleDto | undefined {
  if (!resumed) return undefined;
  const matchesFeed = latestFeeds?.some(
    (feed) => feed.id === resumed.feed_id && (!folderId || feed.folder_id === folderId),
  );
  return matchesFeed ? resumed : undefined;
}

function resolveIsLoadingArticles(params: {
  sourcePlan: ReaderSourcePlan;
  isPrimarySourceLoading: boolean;
  scope: FeedTaggedArticleScope | undefined;
  feedTagsLoading: boolean;
  isLoadingFeeds: boolean;
}): boolean {
  const { sourcePlan, isPrimarySourceLoading, scope, feedTagsLoading, isLoadingFeeds } = params;
  return sourcePlan.query !== null && (isPrimarySourceLoading || (!!scope && (feedTagsLoading || isLoadingFeeds)));
}

function resolveSelectedTagMetadataPending(params: {
  sourceKind: ReaderSourceKind;
  articleTagsPending: boolean;
  scope: FeedTaggedArticleScope | undefined;
  feedTagsPending: boolean;
}): boolean {
  const { sourceKind, articleTagsPending, scope, feedTagsPending } = params;
  return sourceKind === "tag" ? articleTagsPending : !!scope && feedTagsPending;
}

export function useArticleListSources({
  selection,
  selectedAccountId,
  retainedArticleIds,
  viewMode,
}: UseArticleListSourcesParams): UseArticleListSourcesResult {
  const sourcePlan = useMemo(
    () => resolveReaderSourcePlan(selection, viewMode, selectedAccountId),
    [selection, viewMode, selectedAccountId],
  );
  const queries = useArticleListSourceQueries(sourcePlan, selectedAccountId);
  const scope = queries.scope;
  const {
    feedTags,
    folders,
    tags,
    articleTagsUnavailable,
    articleTagsPending,
    folderArticles,
    tagArticles,
    primaryArticleQuery,
  } = queries;
  const resolved = useResolvedSourceData(sourcePlan, selectedAccountId, queries);
  const {
    latestFeeds,
    latestFeedArticles,
    latestAllFeedArticles,
    latestAccountArticles,
    latestAllAccountArticles,
    latestRecentArticles,
    latestFolderArticles,
    latestAllFolderArticles,
  } = resolved;

  useRecoverUnavailableSelectionEffect({
    selection,
    folders,
    tags,
    folderArticles,
    latestFeeds,
    latestFeedArticles,
    latestFolderArticles,
    tagArticles,
    isLoadingFeedArticles: queries.isLoadingFeedArticles,
    isLoadingFeeds: queries.isLoadingFeeds,
    isLoadingFolderArticles: queries.isLoadingFolderArticles,
    isLoadingFolders: queries.isLoadingFolders,
    isLoadingTagArticles: queries.isLoadingTagArticles,
  });

  const accountSelectionArticles = sourcePlan.sourceKind === "recent" ? latestRecentArticles : latestAccountArticles;
  const primarySourceArticles = resolveReaderSourceArticles({
    sourceKind: sourcePlan.sourceKind,
    feedArticles: latestFeedArticles,
    folderArticles: latestFolderArticles,
    tagArticles,
    fallbackArticles: accountSelectionArticles,
  });
  const primarySourceLoading = resolveReaderSourceValue({
    sourceKind: sourcePlan.sourceKind,
    feedValue: queries.isLoadingFeedArticles,
    folderValue: queries.isLoadingFolderArticles,
    tagValue: queries.isLoadingTagArticles,
    recentValue: queries.isLoadingRecentArticles,
    fallbackValue: queries.isLoadingAccountArticles,
  });
  const primarySourceSnapshotCandidate = useMemo<ArticleListPrimarySourceSnapshot | null>(
    () =>
      primarySourceArticles === undefined || primarySourceLoading || primaryArticleQuery.isError
        ? null
        : {
            contextKey: sourcePlan.sourceKey,
            articles: primarySourceArticles,
          },
    [primarySourceArticles, primarySourceLoading, primaryArticleQuery.isError, sourcePlan.sourceKey],
  );
  const { snapshot: primarySourceSnapshot } = useScreenSnapshot(
    primarySourceSnapshotCandidate,
    primarySourceSnapshotCandidate !== null,
  );
  const adoptedPrimarySourceSnapshot = scope
    ? null
    : adoptSnapshotByKey(primarySourceSnapshot, "contextKey", sourcePlan.sourceKey);
  const queryClient = useQueryClient();
  const resume = useUiStore((state) => {
    const position = state.readingResume;
    return position &&
      position.articleId === state.selectedArticleId &&
      position.selection === selection &&
      position.accountId === selectedAccountId &&
      position.viewMode === viewMode
      ? position
      : null;
  });
  const resumed = useResumedArticle(resume?.articleId ?? null);
  const resumedArticle = resolveResumedArticle(resumed, latestFeeds, sourcePlan.folderId);
  const resolvedPrimarySourceArticles = resume
    ? primarySourceArticles
    : (adoptedPrimarySourceSnapshot?.articles ?? primarySourceArticles);
  const currentRetainedArticles = useMemo(
    () =>
      collectCurrentRetainedArticles({
        scope,
        retainedArticleIds,
        primarySourceArticles,
        latestAccountArticles,
        latestFolderArticles,
        latestAllFolderArticles,
        latestRecentArticles,
        latestFeedArticles,
        latestAllFeedArticles,
        latestAllAccountArticles,
        tagArticles,
      }),
    [
      scope,
      latestAccountArticles,
      latestFeedArticles,
      latestAllFeedArticles,
      latestAllAccountArticles,
      latestFolderArticles,
      latestAllFolderArticles,
      primarySourceArticles,
      latestRecentArticles,
      retainedArticleIds,
      tagArticles,
    ],
  );
  const retainedArticlesSnapshot = useRetainedArticlesSnapshot({
    queryClient,
    scope,
    sourceKey: sourcePlan.sourceKey,
    primarySourceArticles,
    retainedArticleIds,
    viewMode,
    currentRetainedArticles,
  });
  const resolvedPrimarySourceArticlesWithRetained = useMemo(() => {
    const merged = mergeResolvedArticlesWithRetained({
      resolvedPrimarySourceArticles,
      retainedArticlesSnapshot,
      retainedArticleIds,
      contextKey: sourcePlan.sourceKey,
    });
    return resolveRetainedArticlesWithResume({
      merged,
      resume,
      resumedArticle,
      retainedArticleIds,
      sourcePlan,
    });
  }, [resolvedPrimarySourceArticles, retainedArticleIds, retainedArticlesSnapshot, sourcePlan, resume, resumedArticle]);
  const taggedFeedIds = useMemo(
    () => resolveTaggedFeedIds(scope, feedTags.data, latestFeeds),
    [scope, feedTags.data, latestFeeds],
  );
  const scopedArticles = useMemo(
    () => resolveScopedArticles(taggedFeedIds, primaryArticleQuery.isError, resolvedPrimarySourceArticlesWithRetained),
    [taggedFeedIds, primaryArticleQuery.isError, resolvedPrimarySourceArticlesWithRetained],
  );
  const isPrimarySourceLoading = primarySourceLoading && adoptedPrimarySourceSnapshot === null;
  const isArticlesError = sourcePlan.query !== null && primaryArticleQuery.isError === true;

  return {
    sourcePlan,
    searchScopeMetadata: {
      folders,
      tags,
      articleTagsUnavailable,
      feedTags: feedTags.data,
      feedTagsUnavailable: feedTags.isError,
      selectedTagMetadataPending: resolveSelectedTagMetadataPending({
        sourceKind: sourcePlan.sourceKind,
        articleTagsPending,
        scope,
        feedTagsPending: feedTags.isPending,
      }),
    },
    feeds: resolved.resolvedFeeds,
    articles: scopedArticles,
    taggedFeedIds,
    isLoadingArticles: resolveIsLoadingArticles({
      sourcePlan,
      isPrimarySourceLoading,
      scope,
      feedTagsLoading: feedTags.isLoading,
      isLoadingFeeds: queries.isLoadingFeeds,
    }),
    isArticlesError,
    articlesError: isArticlesError ? parseAppErrorOrNull(primaryArticleQuery.error) : null,
    fetchNextPage: primaryArticleQuery.fetchNextPage ? () => primaryArticleQuery.fetchNextPage() : undefined,
    hasNextPage: primaryArticleQuery.hasNextPage ?? false,
    isFetchingNextPage: primaryArticleQuery.isFetchingNextPage ?? false,
  };
}
