import type { AppError } from "@/api/schemas/error";
import { classifyAppRecoveryCategory } from "@/lib/ui-errors";

type ArticleListFailureState = "permission" | "auth" | "network" | "schema" | "unknown";
export type ArticleListSetupState = "none" | "no-accounts" | "no-feeds" | ArticleListFailureState;
export type ArticleListEmptyStateKind = "search" | ArticleListSetupState;

type ArticleListNonFirstRunSetupState = Exclude<ArticleListSetupState, "no-accounts">;

export type ArticleListDisplayState =
  | {
      phase: "first-run";
      isLoadingArticles: false;
      isSearchLoading: false;
      isSearchEmptyState: false;
      setupEmptyState: "no-accounts";
      emptyStateKind: "no-accounts";
    }
  | {
      phase: "search-loading";
      isLoadingArticles: boolean;
      isSearchLoading: true;
      isSearchEmptyState: false;
      setupEmptyState: ArticleListNonFirstRunSetupState;
      emptyStateKind: ArticleListNonFirstRunSetupState;
    }
  | {
      phase: "loading";
      isLoadingArticles: true;
      isSearchLoading: false;
      isSearchEmptyState: false;
      setupEmptyState: ArticleListNonFirstRunSetupState;
      emptyStateKind: ArticleListNonFirstRunSetupState;
    }
  | {
      phase: "search-empty";
      isLoadingArticles: false;
      isSearchLoading: false;
      isSearchEmptyState: true;
      setupEmptyState: "none";
      emptyStateKind: "search";
    }
  | {
      phase: "error";
      isLoadingArticles: false;
      isSearchLoading: false;
      isSearchEmptyState: false;
      setupEmptyState: ArticleListFailureState;
      emptyStateKind: ArticleListFailureState;
    }
  | {
      phase: "empty";
      isLoadingArticles: false;
      isSearchLoading: false;
      isSearchEmptyState: false;
      setupEmptyState: "none" | "no-feeds";
      emptyStateKind: "none" | "no-feeds";
    }
  | {
      phase: "content";
      isLoadingArticles: false;
      isSearchLoading: false;
      isSearchEmptyState: false;
      setupEmptyState: "none";
      emptyStateKind: "none";
    };

export type ResolveArticleListDisplayStateParams = {
  isFirstRun: boolean;
  selectedAccountId: string | null;
  feedCount: number | undefined;
  showSearch: boolean;
  trimmedDebouncedQuery: string;
  isSearching: boolean;
  isLoadingArticles: boolean;
  isBroadenedSearch?: boolean;
  filteredArticleCount: number;
  isArticlesError: boolean;
  articlesError: AppError | null;
  isSearchError: boolean;
  searchError: AppError | null;
};

function resolveSetupEmptyState({
  isSearchEmptyState,
  filteredArticleCount,
  failureState,
  selectedAccountId,
  feedCount,
}: Pick<ResolveArticleListDisplayStateParams, "selectedAccountId" | "feedCount"> & {
  filteredArticleCount: number;
  isSearchEmptyState: boolean;
  failureState: ArticleListFailureState | null;
}): ArticleListNonFirstRunSetupState {
  if (isSearchEmptyState || filteredArticleCount > 0) return "none";
  if (failureState) return failureState;
  if (selectedAccountId !== null && feedCount === 0) return "no-feeds";
  return "none";
}

export function resolveArticleListDisplayState({
  isFirstRun,
  selectedAccountId,
  feedCount,
  showSearch,
  trimmedDebouncedQuery,
  isSearching,
  isLoadingArticles: rawIsLoadingArticles,
  isBroadenedSearch = false,
  filteredArticleCount,
  isArticlesError,
  articlesError,
  isSearchError,
  searchError,
}: ResolveArticleListDisplayStateParams): ArticleListDisplayState {
  if (isFirstRun) {
    return {
      phase: "first-run",
      isLoadingArticles: false,
      isSearchLoading: false,
      isSearchEmptyState: false,
      setupEmptyState: "no-accounts",
      emptyStateKind: "no-accounts",
    };
  }

  const isActiveSearch = showSearch && trimmedDebouncedQuery.length > 0;
  const isActiveQueryError = isActiveSearch ? isSearchError : isArticlesError;
  const activeQueryError = isActiveSearch ? searchError : articlesError;
  const recoveryCategory = activeQueryError ? classifyAppRecoveryCategory(activeQueryError) : "unknown";
  const failureState: ArticleListFailureState = recoveryCategory === "storage" ? "unknown" : recoveryCategory;
  const isSearchLoading = isActiveSearch && isSearching;
  const isSearchEmptyState = isActiveSearch && !isSearchLoading && !isActiveQueryError && filteredArticleCount === 0;
  const setupEmptyState = resolveSetupEmptyState({
    isSearchEmptyState,
    filteredArticleCount,
    failureState: isActiveQueryError ? failureState : null,
    selectedAccountId,
    feedCount,
  });
  const isLoadingArticles = rawIsLoadingArticles && !(isBroadenedSearch && trimmedDebouncedQuery.length > 0);

  // Display precedence: first-run, search loading, primary loading, search empty, error, empty, content.
  if (isSearchLoading) {
    return {
      phase: "search-loading",
      isLoadingArticles,
      isSearchLoading: true,
      isSearchEmptyState: false,
      setupEmptyState,
      emptyStateKind: setupEmptyState,
    };
  }
  if (isLoadingArticles) {
    return {
      phase: "loading",
      isLoadingArticles: true,
      isSearchLoading: false,
      isSearchEmptyState: false,
      setupEmptyState,
      emptyStateKind: setupEmptyState,
    };
  }
  if (isSearchEmptyState) {
    return {
      phase: "search-empty",
      isLoadingArticles: false,
      isSearchLoading: false,
      isSearchEmptyState: true,
      setupEmptyState: "none",
      emptyStateKind: "search",
    };
  }
  if (filteredArticleCount > 0) {
    return {
      phase: "content",
      isLoadingArticles: false,
      isSearchLoading: false,
      isSearchEmptyState: false,
      setupEmptyState: "none",
      emptyStateKind: "none",
    };
  }
  if (setupEmptyState === "no-feeds" || setupEmptyState === "none") {
    return {
      phase: "empty",
      isLoadingArticles: false,
      isSearchLoading: false,
      isSearchEmptyState: false,
      setupEmptyState,
      emptyStateKind: setupEmptyState,
    };
  }
  return {
    phase: "error",
    isLoadingArticles: false,
    isSearchLoading: false,
    isSearchEmptyState: false,
    setupEmptyState,
    emptyStateKind: setupEmptyState,
  };
}
