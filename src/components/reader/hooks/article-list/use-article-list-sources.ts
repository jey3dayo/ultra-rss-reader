import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import type { ArticleDto, FeedDto } from "@/api/tauri-commands";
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
import {
  hasFeedTagFilter,
  type ReaderSelectionAvailability,
  type ReaderSourceKind,
  resolveReaderSourcePlan,
  shouldRecoverUnavailableReaderSelection,
} from "@/lib/reader/reader-query";
import { resolveReaderSourceArticles, resolveReaderSourceValue } from "@/lib/reader/reader-source-articles";
import { useUiStore } from "@/stores/ui-store";
import type { UseArticleListSourcesParams, UseArticleListSourcesResult } from "./article-list-controller.types";

type ArticleListPrimarySourceSnapshot = {
  contextKey: string;
  articles: ArticleDto[] | undefined;
};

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
  const scope = sourcePlan.feedTagScope;
  const accountOptions = scope?.kind === "account" ? { feedTagScope: scope } : {};
  const folderOptions = scope?.kind === "folder" ? { feedTagScope: scope } : {};
  const feedTags = useFeedTags(scope?.accountId ?? null);
  const { data: feeds, isLoading: isLoadingFeeds } = useFeeds(selectedAccountId);
  const { data: folders, isLoading: isLoadingFolders } = useFolders(selectedAccountId);
  const { data: tags, isError: articleTagsUnavailable, isPending: articleTagsPending } = useTags();
  const allFeedArticlesQuery = useArticles(sourcePlan.feedId, {
    mode: "all",
  });
  const feedArticlesQuery = useArticles(sourcePlan.feedId, {
    mode: sourcePlan.feedMode,
  });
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
  const tagArticlesQuery = useArticlesByTag(sourcePlan.tagId, selectedAccountId, {
    mode: sourcePlan.tagMode,
  });
  const { data: allFeedArticles } = allFeedArticlesQuery;
  const { data: articles, isLoading: isLoadingFeedArticles } = feedArticlesQuery;
  const { data: allAccountArticles } = allAccountArticlesQuery;
  const { data: accountArticles, isLoading: isLoadingAccountArticles } = accountArticlesQuery;
  const { data: folderArticles, isLoading: isLoadingFolderArticles } = folderArticlesQuery;
  const { data: allFolderArticles } = allFolderArticlesQuery;
  const { data: recentArticles, isLoading: isLoadingRecentArticles } = recentArticlesQuery;
  const { data: tagArticles, isLoading: isLoadingTagArticles } = tagArticlesQuery;
  const primaryArticleQuery =
    sourcePlan.sourceKind === "feed"
      ? feedArticlesQuery
      : sourcePlan.sourceKind === "folder"
        ? folderArticlesQuery
        : sourcePlan.sourceKind === "tag"
          ? tagArticlesQuery
          : sourcePlan.sourceKind === "recent"
            ? recentArticlesQuery
            : accountArticlesQuery;
  const primaryFetchNextPage = primaryArticleQuery.fetchNextPage;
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
  const resolvedFeeds = adoptedFeedsSnapshot?.feeds ?? latestFeeds;

  useEffect(() => {
    const selectedSourceHasLoadedArticles =
      (selection.type === "feed" && latestFeedArticles !== undefined && latestFeedArticles.length > 0) ||
      (selection.type === "folder" && latestFolderArticles !== undefined && latestFolderArticles.length > 0) ||
      (selection.type === "tag" && tagArticles !== undefined && tagArticles.length > 0);
    const selectedSourceIsLoading =
      (selection.type === "feed" && isLoadingFeedArticles) ||
      (selection.type === "folder" &&
        (folderArticles === undefined || isLoadingFolderArticles || isLoadingFeeds || isLoadingFolders)) ||
      (selection.type === "tag" && isLoadingTagArticles);
    if (selectedSourceIsLoading || selectedSourceHasLoadedArticles) {
      return;
    }

    const folderIds =
      folders !== undefined
        ? new Set([
            ...folders.map((folder) => folder.id),
            ...(latestFeeds ?? []).flatMap((feed) => (feed.folder_id ? [feed.folder_id] : [])),
          ])
        : undefined;
    const availability: ReaderSelectionAvailability = {
      ...(latestFeeds !== undefined ? { feedIds: new Set(latestFeeds.map((feed) => feed.id)) } : {}),
      ...(folderIds !== undefined ? { folderIds } : {}),
      ...(tags !== undefined ? { tagIds: new Set(tags.map((tag) => tag.id)) } : {}),
    };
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
    feedValue: isLoadingFeedArticles,
    folderValue: isLoadingFolderArticles,
    tagValue: isLoadingTagArticles,
    recentValue: isLoadingRecentArticles,
    fallbackValue: isLoadingAccountArticles,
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
  const resume = useUiStore((state) => state.readingResume);
  const resumedArticle = useMemo(() => {
    if (
      !resume ||
      resume.selection !== selection ||
      resume.accountId !== selectedAccountId ||
      resume.viewMode !== viewMode
    )
      return undefined;
    const item = queryClient.getQueryData<ArticleDto>(queryKeys.articles.byId(resume.articleId));
    if (
      !item ||
      !latestFeeds?.some(
        (feed) => feed.id === item.feed_id && (!sourcePlan.folderId || feed.folder_id === sourcePlan.folderId),
      )
    )
      return undefined;
    return item;
  }, [resume, selection, selectedAccountId, viewMode, queryClient, latestFeeds, sourcePlan.folderId]);
  const resolvedPrimarySourceArticles = resumedArticle
    ? primarySourceArticles
    : (adoptedPrimarySourceSnapshot?.articles ?? primarySourceArticles);
  const currentRetainedArticles = useMemo(() => {
    const candidates = collectRetainedArticlesFromSources({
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
    if (
      resumedArticle &&
      retainedArticleIds.has(resumedArticle.id) &&
      !candidates.some((row) => row.id === resumedArticle.id)
    ) {
      candidates.push(resumedArticle);
    }
    return candidates;
  }, [
    resumedArticle,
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
  ]);
  const [retainedArticlesSnapshot, setRetainedArticlesSnapshot] = useState<RetainedArticlesSnapshot | null>(null);

  useEffect(() => {
    if (!scope || viewMode === "all") return;
    return subscribeToArticleProjection(queryClient, (id, project) => {
      setRetainedArticlesSnapshot((previous) => {
        const contextKey = sourcePlan.sourceKey;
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
      });
    });
  }, [queryClient, scope, sourcePlan.sourceKey, primarySourceArticles, retainedArticleIds, viewMode]);

  useEffect(() => {
    if (retainedArticleIds.size === 0) {
      // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- false-positive (false positive: the consumer guards on the same condition), docs/react-doctor-warning-classification-249.md#use-article-list-sources-false-positive（use-article-list-sources.ts:311 は false-positive）
      setRetainedArticlesSnapshot(null);
      return;
    }

    setRetainedArticlesSnapshot((previous) => {
      return mergeRetainedArticlesSnapshot({
        previous,
        contextKey: sourcePlan.sourceKey,
        retainedArticleIds,
        currentRetainedArticles,
      });
    });
  }, [currentRetainedArticles, retainedArticleIds, sourcePlan.sourceKey]);
  const resolvedPrimarySourceArticlesWithRetained = useMemo(() => {
    return mergeResolvedArticlesWithRetained({
      resolvedPrimarySourceArticles,
      retainedArticlesSnapshot: resumedArticle
        ? mergeRetainedArticlesSnapshot({
            previous: retainedArticlesSnapshot,
            contextKey: sourcePlan.sourceKey,
            retainedArticleIds,
            currentRetainedArticles,
          })
        : retainedArticlesSnapshot,
      retainedArticleIds,
      contextKey: sourcePlan.sourceKey,
    });
  }, [
    resolvedPrimarySourceArticles,
    retainedArticleIds,
    retainedArticlesSnapshot,
    sourcePlan.sourceKey,
    resumedArticle,
    currentRetainedArticles,
  ]);
  const taggedFeedIds = useMemo(() => {
    if (!scope) return undefined;
    if (!feedTags.data) return new Set<string>();
    const requested = new Set(scope.tagIds);
    const selectedTags = feedTags.data.filter((tag) => tag.account_id === scope.accountId && requested.has(tag.id));
    if (selectedTags.length !== requested.size) return new Set<string>();
    const taggedFeeds = new Set(selectedTags.flatMap((tag) => tag.feed_ids));
    return new Set(
      latestFeeds
        ?.filter((feed) => taggedFeeds.has(feed.id) && (scope.kind === "account" || scope.folderId === feed.folder_id))
        .map((feed) => feed.id),
    );
  }, [scope, feedTags.data, latestFeeds]);
  const scopedArticles = useMemo(() => {
    if (!taggedFeedIds) return resolvedPrimarySourceArticlesWithRetained;
    if (primaryArticleQuery.isError) return undefined;
    return resolvedPrimarySourceArticlesWithRetained?.filter((article) => taggedFeedIds.has(article.feed_id));
  }, [taggedFeedIds, primaryArticleQuery.isError, resolvedPrimarySourceArticlesWithRetained]);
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
      selectedTagMetadataPending: sourcePlan.sourceKind === "tag" ? articleTagsPending : !!scope && feedTags.isPending,
    },
    feeds: resolvedFeeds,
    articles: scopedArticles,
    taggedFeedIds,
    isLoadingArticles:
      sourcePlan.query !== null && (isPrimarySourceLoading || (!!scope && (feedTags.isLoading || isLoadingFeeds))),
    isArticlesError,
    articlesError: isArticlesError ? parseAppErrorOrNull(primaryArticleQuery.error) : null,
    fetchNextPage: primaryFetchNextPage ? () => primaryFetchNextPage() : undefined,
    hasNextPage: primaryArticleQuery.hasNextPage ?? false,
    isFetchingNextPage: primaryArticleQuery.isFetchingNextPage ?? false,
  };
}
