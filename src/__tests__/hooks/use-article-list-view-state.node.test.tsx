import { cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { sampleArticles } from "@tests/helpers/fixtures";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { UseArticleListViewStateParams } from "@/components/reader/hooks/article-list/article-list-controller.types";
import { useArticleListViewState } from "@/components/reader/hooks/article-list/use-article-list-view-state";

setupBrowserTestDom();

afterEach(() => {
  cleanup();
});

describe("useArticleListViewState", () => {
  it("keeps every footer button visible and locked for the unread smart view", () => {
    const { result } = renderHook(() =>
      useArticleListViewState(
        createParams({
          selection: { type: "smart", kind: "unread" },
        }),
      ),
    );

    expect(result.current.footerModes).toEqual(["unread", "all", "starred"]);
    expect(result.current.footerDisabledModes).toEqual(["unread", "all", "starred"]);
  });

  it("keeps every footer button visible and locked for the starred smart view", () => {
    const { result } = renderHook(() =>
      useArticleListViewState(
        createParams({
          selection: { type: "smart", kind: "starred" },
        }),
      ),
    );

    expect(result.current.footerModes).toEqual(["unread", "all", "starred"]);
    expect(result.current.footerDisabledModes).toEqual(["unread", "all", "starred"]);
  });

  it.each([true, false])("keeps first-run choices while a search term is present (fetching %s)", (isSearching) => {
    const { result } = renderHook(() =>
      useArticleListViewState(
        createParams({
          showSearch: true,
          trimmedDebouncedQuery: "rss",
          isSearching,
          isFirstRun: true,
        }),
      ),
    );

    expect(result.current.isSearchLoading).toBe(false);
    expect(result.current.isSearchEmptyState).toBe(false);
    expect(result.current.setupEmptyState).toBe("no-accounts");
  });

  it("shows the feed setup when an account has no feeds outside search", () => {
    const { result } = renderHook(() =>
      useArticleListViewState(createParams({ selectedAccountId: "acc-1", feedCount: 0 })),
    );

    expect(result.current.setupEmptyState).toBe("no-feeds");
  });

  it.each([
    { query: "", isArticlesError: true, isSearchError: true, expected: "network" },
    { query: "rss", isArticlesError: true, isSearchError: true, expected: "unknown" },
    { query: "", isArticlesError: false, isSearchError: true, expected: "none" },
    { query: "rss", isArticlesError: true, isSearchError: false, expected: "none" },
  ])(
    "uses only the active error for query '$query' (articles=$isArticlesError, search=$isSearchError)",
    ({ query, isArticlesError, isSearchError, expected }) => {
      const { result } = renderHook(() =>
        useArticleListViewState(
          createParams({
            showSearch: true,
            trimmedDebouncedQuery: query,
            isArticlesError,
            articlesError: isArticlesError ? { type: "Retryable", message: "Offline" } : null,
            isSearchError,
            searchError: isSearchError ? { type: "UserVisible", kind: "database_corrupt", message: "Corrupt" } : null,
          }),
        ),
      );

      expect(result.current.setupEmptyState).toBe(expected);
    },
  );

  it("shows an empty search when an account exists without feeds", () => {
    const { result } = renderHook(() =>
      useArticleListViewState(
        createParams({
          selectedAccountId: "acc-1",
          showSearch: true,
          trimmedDebouncedQuery: "rss",
          feedCount: 0,
        }),
      ),
    );

    expect(result.current.isSearchEmptyState).toBe(true);
    expect(result.current.setupEmptyState).toBe("none");
  });

  it("treats current search fetching as loading even when stale results are still present", () => {
    const { result } = renderHook(() =>
      useArticleListViewState(
        createParams({
          showSearch: true,
          trimmedDebouncedQuery: "query b",
          isSearching: true,
          content: { filteredArticles: sampleArticles, groupedArticles: {}, isLoadingArticles: false },
        }),
      ),
    );

    expect(result.current.isSearchLoading).toBe(true);
    expect(result.current.isSearchEmptyState).toBe(false);
    expect(result.current.setupEmptyState).toBe("none");
    expect(result.current.displayState.phase).toBe("search-loading");
  });

  it("exposes primary loading over an empty list through the display state", () => {
    const { result } = renderHook(() =>
      useArticleListViewState(
        createParams({
          content: { filteredArticles: [], groupedArticles: {}, isLoadingArticles: true },
        }),
      ),
    );

    expect(result.current.displayState.phase).toBe("loading");
    expect(result.current.setupEmptyState).toBe("none");
  });
});

function createParams(overrides: Partial<UseArticleListViewStateParams> = {}): UseArticleListViewStateParams {
  return {
    selection: { type: "smart", kind: "recent" },
    selectedAccountId: null,
    isFirstRun: false,
    feedCount: 1,
    showSearch: false,
    trimmedDebouncedQuery: "",
    isSearching: false,
    isArticlesError: false,
    articlesError: null,
    isSearchError: false,
    searchError: null,
    content: { filteredArticles: [], groupedArticles: {}, isLoadingArticles: false },
    ...overrides,
  };
}
