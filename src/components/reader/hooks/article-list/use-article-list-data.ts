import { useMemo, useRef, useState } from "react";
import { shallow } from "zustand/shallow";
import {
  buildArticleListFeedNameMap,
  buildArticleListSourcePlanKey,
  collectArticleIdsRequiringRetention,
  groupArticles,
  resolveArticleListDateGrouping,
  resolveEffectiveRetainedArticleIds,
  selectVisibleArticles,
} from "@/lib/articles/article-list";
import type { UseArticleListDataParams, UseArticleListDataResult } from "./article-list-controller.types";

function buildArticleListScope({
  source: { sourcePlan, feeds, articles },
  searchResults,
  searchAllAccount,
  showSearch,
  trimmedDebouncedQuery,
}: Pick<
  UseArticleListDataParams,
  "source" | "searchResults" | "searchAllAccount" | "showSearch" | "trimmedDebouncedQuery"
>) {
  const isAccountSearch = searchAllAccount && showSearch && trimmedDebouncedQuery.length > 0;
  const { feedId, folderId } = sourcePlan;
  const folderFeedIds =
    showSearch && trimmedDebouncedQuery.length === 0 && folderId
      ? new Set((feeds ?? []).filter((feed) => feed.folder_id === folderId).map((feed) => feed.id))
      : null;
  const scopedArticles = folderFeedIds
    ? (articles ?? []).filter((article) => folderFeedIds.has(article.feed_id))
    : articles;

  return {
    articles: scopedArticles,
    searchResults,
    feedId: isAccountSearch ? null : feedId,
    viewMode: isAccountSearch ? ("all" as const) : sourcePlan.effectiveViewMode,
    sourceFilter: isAccountSearch ? ("all" as const) : (sourcePlan.query?.filter ?? null),
    preservesSourceOrder: sourcePlan.preservesRecentOrder,
    showSearch,
    searchQuery: trimmedDebouncedQuery,
  };
}

export function buildArticleListData(
  params: UseArticleListDataParams,
  dateGroupingDay?: number,
  timeZone?: string,
): UseArticleListDataResult {
  const {
    source: { feeds, sourcePlan },
    retainedArticleIds,
    selectedArticleId,
    sortUnread,
    groupBy,
  } = params;
  const scope = buildArticleListScope(params);
  const { feedId, effectiveViewMode } = sourcePlan;
  const { sourceFilter } = scope;
  const effectiveRetainedArticleIds = resolveEffectiveRetainedArticleIds({
    sourceFilter,
    effectiveViewMode: scope.viewMode,
    retainedArticleIds,
    selectedArticleId,
  });
  const feedNameMap = buildArticleListFeedNameMap(feeds);
  const filteredArticles = selectVisibleArticles({
    ...scope,
    sortUnread,
    retainedArticleIds: effectiveRetainedArticleIds,
  });
  const groupedArticles = groupArticles({
    articles: filteredArticles,
    groupBy,
    feedNameMap,
    dateGroupingDay,
    timeZone,
  });
  const selectedFeed = feeds?.find((feed) => feed.id === feedId);

  return {
    feedId,
    effectiveViewMode,
    feedNameMap,
    filteredArticles,
    groupedArticles,
    selectedFeed,
  };
}

export function useArticleListData(params: UseArticleListDataParams): UseArticleListDataResult {
  const {
    source: { sourcePlan, feeds, articles },
    selectedArticleId,
    retainedArticleIds,
    searchResults,
    searchAllAccount,
    showSearch,
    trimmedDebouncedQuery,
    sortUnread,
    groupBy,
  } = params;
  const sourcePlanRef = useRef(sourcePlan);
  if (buildArticleListSourcePlanKey(sourcePlanRef.current) !== buildArticleListSourcePlanKey(sourcePlan)) {
    sourcePlanRef.current = sourcePlan;
  }
  const stableSourcePlan = sourcePlanRef.current;
  const [previousArticles, setPreviousArticles] = useState(articles);
  const sameArticles =
    previousArticles === articles ||
    (previousArticles !== undefined &&
      articles !== undefined &&
      previousArticles.length === articles.length &&
      previousArticles.every((article, index) => article === articles[index]));
  const stableArticles = sameArticles ? previousArticles : articles;
  if (!sameArticles) {
    setPreviousArticles(articles);
  }
  const retentionCandidates = useMemo(
    () =>
      collectArticleIdsRequiringRetention(
        buildArticleListScope({
          source: { sourcePlan: stableSourcePlan, feeds, articles: stableArticles },
          searchResults,
          searchAllAccount,
          showSearch,
          trimmedDebouncedQuery,
        }),
      ),
    [stableSourcePlan, feeds, stableArticles, searchResults, searchAllAccount, showSearch, trimmedDebouncedQuery],
  );
  const [visibleRetainedIds, setVisibleRetainedIds] = useState(() => new Set<string>());
  const nextVisibleRetainedIds = new Set<string>();
  if (retentionCandidates.size > 0) {
    const effectiveRetainedIds = resolveEffectiveRetainedArticleIds({
      sourcePlan: stableSourcePlan,
      retainedArticleIds,
      selectedArticleId,
    });
    for (const id of effectiveRetainedIds) {
      if (retentionCandidates.has(id)) {
        nextVisibleRetainedIds.add(id);
      }
    }
  }
  const sameRetainedIds = shallow(visibleRetainedIds, nextVisibleRetainedIds);
  const retainedIdsForList = sameRetainedIds ? visibleRetainedIds : nextVisibleRetainedIds;
  if (!sameRetainedIds) {
    setVisibleRetainedIds(nextVisibleRetainedIds);
  }
  const { dateGroupingDay, timeZone } = resolveArticleListDateGrouping(groupBy);

  return useMemo(
    () =>
      buildArticleListData(
        {
          source: { sourcePlan: stableSourcePlan, feeds, articles: stableArticles },
          selectedArticleId: null,
          retainedArticleIds: retainedIdsForList,
          searchResults,
          searchAllAccount,
          showSearch,
          trimmedDebouncedQuery,
          sortUnread,
          groupBy,
        },
        dateGroupingDay,
        timeZone,
      ),
    [
      stableSourcePlan,
      retainedIdsForList,
      feeds,
      stableArticles,
      searchResults,
      searchAllAccount,
      showSearch,
      trimmedDebouncedQuery,
      sortUnread,
      groupBy,
      dateGroupingDay,
      timeZone,
    ],
  );
}
