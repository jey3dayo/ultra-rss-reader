import { useMemo } from "react";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import type { UseArticleListViewStateParams, UseArticleListViewStateResult } from "./article-list-controller.types";
import { resolveArticleListDisplayState } from "./article-list-display-state";

export function useArticleListViewState({
  selection,
  selectedAccountId,
  isFirstRun,
  feedCount,
  showSearch,
  trimmedDebouncedQuery,
  isSearching,
  isBroadenedSearch,
  content,
  isArticlesError,
  articlesError,
  isSearchError,
  searchError,
}: UseArticleListViewStateParams): UseArticleListViewStateResult {
  const footerModes = useMemo<ReadonlyArray<ViewMode>>(() => {
    return ["unread", "all", "starred"];
  }, []);

  const footerDisabledModes = useMemo<ReadonlyArray<ViewMode>>(() => {
    if (selection.type === "smart" && selection.kind === "unread") {
      return ["unread", "all", "starred"];
    }

    if (selection.type === "smart" && selection.kind === "starred") {
      return ["unread", "all", "starred"];
    }

    return [];
  }, [selection]);

  const displayState = resolveArticleListDisplayState({
    isFirstRun,
    selectedAccountId,
    feedCount,
    showSearch,
    trimmedDebouncedQuery,
    isSearching,
    isLoadingArticles: content.isLoadingArticles,
    isBroadenedSearch,
    filteredArticleCount: content.filteredArticles.length,
    isArticlesError,
    articlesError,
    isSearchError,
    searchError,
  });

  return {
    content:
      displayState.phase === "first-run"
        ? { filteredArticles: [], groupedArticles: {}, isLoadingArticles: false }
        : content,
    footerModes,
    footerDisabledModes,
    displayState,
    isSearchLoading: displayState.isSearchLoading,
    isSearchEmptyState: displayState.isSearchEmptyState,
    setupEmptyState: displayState.setupEmptyState,
  };
}
