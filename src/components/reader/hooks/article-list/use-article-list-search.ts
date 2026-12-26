import { useCallback, useEffect, useReducer, useRef } from "react";
import type { ArticleSearchMode } from "@/api/schemas";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import { MAX_RETAINED_ARTICLE_IDS } from "@/constants/article";
import { ARTICLE_SEARCH_DEBOUNCE_MS } from "@/constants/reader";
import { type ReaderSearchScope, resolveArticleSearchQueryOwner, useSearchArticles } from "@/hooks/use-articles";
import { resolveEffectiveRetainedArticleIds } from "@/lib/articles/article-list";
import type { ReaderSourcePlan } from "@/lib/reader/reader-query";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import { scheduleReaderFocusFrame } from "@/lib/reader-focus";
import type { UseArticleListSearchParams, UseArticleListSearchResult } from "./article-list-controller.types";

type ArticleListSearchState = {
  accountId: string | null;
  showSearch: boolean;
  searchQuery: string;
  debouncedQuery: string;
};

type ArticleListSearchAction =
  | { type: "open-search" }
  | { type: "close-search" }
  | { type: "reset-search"; accountId: string | null }
  | { type: "set-search-query"; value: string; clearDebouncedQuery: boolean }
  | { type: "set-debounced-query"; value: string };

const initialArticleListSearchState: ArticleListSearchState = {
  accountId: null,
  showSearch: false,
  searchQuery: "",
  debouncedQuery: "",
};

type ResolveArticleListSearchScopeParams = {
  sourceKind: ReaderSourcePlan["sourceKind"];
  feedId: string | null;
  folderId: string | null;
  tagId: string | null;
  feedTagScope?: ReaderSourcePlan["feedTagScope"];
  sourceFilter: ViewMode | null;
  effectiveViewMode: ViewMode;
  retainedArticleIds: ReadonlySet<string>;
  selectedArticleId: string | null;
};

function resolveSearchMode(sourceFilter: ViewMode, effectiveViewMode: ViewMode): ArticleSearchMode {
  if (sourceFilter === "all") {
    return effectiveViewMode;
  }

  return effectiveViewMode === "all" || effectiveViewMode === sourceFilter ? sourceFilter : "unreadStarred";
}

function resolveRetainedSearchFields(
  mode: ArticleSearchMode,
  { sourceFilter, effectiveViewMode, retainedArticleIds, selectedArticleId }: ResolveArticleListSearchScopeParams,
): { retainedArticleIds?: string[] } {
  if (mode === "all") {
    return {};
  }

  const retainedIds = [
    ...resolveEffectiveRetainedArticleIds({
      sourceFilter,
      effectiveViewMode,
      retainedArticleIds,
      selectedArticleId,
    }),
  ].slice(-MAX_RETAINED_ARTICLE_IDS);

  return retainedIds.length > 0 ? { retainedArticleIds: retainedIds } : {};
}

function resolveSourceScopedSearch({
  sourceKind,
  feedId,
  folderId,
  tagId,
  mode,
  retainedFields,
}: Pick<ResolveArticleListSearchScopeParams, "sourceKind" | "feedId" | "folderId" | "tagId"> & {
  mode: ArticleSearchMode;
  retainedFields: { retainedArticleIds?: string[] };
}): ReaderSearchScope | null | undefined {
  const modeFields = mode === "all" ? {} : { mode };

  switch (sourceKind) {
    case "account":
    case "recent":
      return mode === "all" ? undefined : { kind: "account", mode, ...retainedFields };
    case "feed":
      return feedId === null ? null : { kind: "feed", id: feedId, ...modeFields, ...retainedFields };
    case "folder":
      return folderId === null ? null : { kind: "folder", id: folderId, ...modeFields, ...retainedFields };
    case "tag":
      return tagId === null ? null : { kind: "tag", id: tagId, ...modeFields, ...retainedFields };
    case "none":
      return null;
  }
}

export function resolveArticleListSearchScope(
  params: ResolveArticleListSearchScopeParams,
): ReaderSearchScope | null | undefined {
  const { sourceFilter, effectiveViewMode, feedTagScope } = params;
  if (sourceFilter === null) {
    return null;
  }

  const mode = resolveSearchMode(sourceFilter, effectiveViewMode);
  const retainedFields = resolveRetainedSearchFields(mode, params);
  if (feedTagScope) {
    return { kind: "feedTagged", scope: feedTagScope, mode, ...retainedFields };
  }

  const { sourceKind, feedId, folderId, tagId } = params;
  return resolveSourceScopedSearch({ sourceKind, feedId, folderId, tagId, mode, retainedFields });
}

function scheduleSearchFocusRetry(focus: () => void): () => void {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const cleanupFrame = scheduleReaderFocusFrame(focus);

  const scheduleTimeout =
    typeof window !== "undefined" && typeof window.setTimeout === "function"
      ? window.setTimeout.bind(window)
      : typeof setTimeout === "function"
        ? setTimeout
        : null;
  timeoutId = scheduleTimeout?.(focus, 0) ?? null;

  return () => {
    cleanupFrame();
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  };
}

function articleListSearchReducer(
  state: ArticleListSearchState,
  action: ArticleListSearchAction,
): ArticleListSearchState {
  switch (action.type) {
    case "open-search":
      return { ...state, showSearch: true };
    case "close-search":
      return {
        ...state,
        showSearch: false,
        searchQuery: "",
        debouncedQuery: "",
      };
    case "reset-search":
      return { ...initialArticleListSearchState, accountId: action.accountId };
    case "set-search-query":
      if (!state.showSearch) {
        return state;
      }

      return action.clearDebouncedQuery
        ? { ...state, searchQuery: action.value, debouncedQuery: "" }
        : { ...state, searchQuery: action.value };
    case "set-debounced-query":
      if (!state.showSearch) {
        return state;
      }

      return { ...state, debouncedQuery: action.value };
    default:
      return state;
  }
}

type ResolveSearchResultsParams = {
  selectedAccountId: string | null;
  trimmedDebouncedQuery: string;
  searchQuery: string;
  scope?: ReaderSearchScope | null;
  queryResult: ReturnType<typeof useSearchArticles>;
};

function resolveSearchResults({
  selectedAccountId,
  trimmedDebouncedQuery,
  searchQuery,
  scope,
  queryResult,
}: ResolveSearchResultsParams) {
  const currentSearchOwner = resolveArticleSearchQueryOwner(selectedAccountId, trimmedDebouncedQuery, scope);
  const {
    data: ownedSearchResults,
    isFetching: isSearchQueryFetching,
    isPlaceholderData: isPlaceholderSearchData,
    isError,
    isSuccess,
    error,
    searchOwner,
  } = queryResult;
  const isCurrentSearchOwner =
    currentSearchOwner !== null && searchOwner !== null && currentSearchOwner.key === searchOwner.key;
  const searchResults = isCurrentSearchOwner && !isPlaceholderSearchData ? ownedSearchResults : undefined;
  // Only show the loading state when there is nothing displayable yet. A background
  // refetch of the same search key (e.g. triggered by mark-read invalidation) keeps
  // `isFetching: true` while `searchResults` is still populated; treating that as
  // "searching" would blank the article list on every read-state mutation.
  const isSearching = isCurrentSearchOwner && isSearchQueryFetching && searchResults === undefined;
  const isSearchError = isCurrentSearchOwner && !isPlaceholderSearchData && isError === true;
  const hasSettledEmptySearch =
    currentSearchOwner !== null &&
    isSuccess &&
    searchResults?.length === 0 &&
    currentSearchOwner.key === resolveArticleSearchQueryOwner(selectedAccountId, searchQuery, scope)?.key;

  return {
    searchResults,
    hasSettledEmptySearch,
    isSearching,
    isSearchError,
    searchError: isSearchError ? parseAppErrorOrNull(error) : null,
  };
}

export function useArticleListSearch({
  selectedAccountId,
  scope,
}: UseArticleListSearchParams): UseArticleListSearchResult {
  const [state, dispatch] = useReducer(articleListSearchReducer, {
    ...initialArticleListSearchState,
    accountId: selectedAccountId,
  });
  const currentAccount = state.accountId === selectedAccountId;
  const { showSearch, searchQuery, debouncedQuery } = currentAccount ? state : initialArticleListSearchState;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const debounceGenerationRef = useRef(0);
  const focusRetryCleanupRef = useRef<(() => void) | null>(null);
  const focusGenerationRef = useRef(0);

  const cancelSearchFocusRetry = useCallback(() => {
    focusGenerationRef.current += 1;
    focusRetryCleanupRef.current?.();
    focusRetryCleanupRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cancelSearchFocusRetry();
    };
  }, [cancelSearchFocusRetry]);

  useEffect(() => {
    if (currentAccount) {
      return;
    }

    debounceGenerationRef.current += 1;
    cancelSearchFocusRetry();
    dispatch({ type: "reset-search", accountId: selectedAccountId });
  }, [cancelSearchFocusRetry, currentAccount, selectedAccountId]);

  useEffect(() => {
    const generation = debounceGenerationRef.current;
    const timer = setTimeout(() => {
      if (generation !== debounceGenerationRef.current) {
        return;
      }

      dispatch({ type: "set-debounced-query", value: searchQuery });
    }, ARTICLE_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const trimmedDebouncedQuery = showSearch ? debouncedQuery.trim() : "";
  const queryResult = useSearchArticles(selectedAccountId, trimmedDebouncedQuery, scope);
  const searchResults = resolveSearchResults({
    selectedAccountId,
    trimmedDebouncedQuery,
    searchQuery,
    scope,
    queryResult,
  });

  const focusSearchInput = useCallback(() => {
    cancelSearchFocusRetry();
    const generation = focusGenerationRef.current;
    const focus = () => {
      if (generation !== focusGenerationRef.current) {
        return;
      }

      try {
        searchInputRef.current?.focus({ preventScroll: true });
      } catch {
        // A stale or detached focus target should not block opening or closing search.
      }
    };
    focus();
    focusRetryCleanupRef.current = scheduleSearchFocusRetry(focus);
  }, [cancelSearchFocusRetry]);

  const openSearch = useCallback(() => {
    dispatch({ type: "open-search" });
    focusSearchInput();
  }, [focusSearchInput]);

  const handleToggleSearch = useCallback(() => {
    if (!showSearch) {
      openSearch();
    } else {
      focusSearchInput();
    }
  }, [focusSearchInput, openSearch, showSearch]);

  const handleCloseSearch = useCallback(() => {
    debounceGenerationRef.current += 1;
    cancelSearchFocusRetry();
    dispatch({ type: "close-search" });
  }, [cancelSearchFocusRetry]);

  const setSearchQuery = useCallback((value: string, clearDebouncedQuery = false) => {
    debounceGenerationRef.current += 1;
    dispatch({ type: "set-search-query", value, clearDebouncedQuery });
  }, []);

  return {
    showSearch,
    searchQuery,
    searchInputRef,
    trimmedDebouncedQuery,
    ...searchResults,
    openSearch,
    handleToggleSearch,
    handleCloseSearch,
    setSearchQuery,
  };
}
