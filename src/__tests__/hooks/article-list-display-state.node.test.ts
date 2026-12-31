import { describe, expect, it } from "vite-plus/test";
import {
  type ArticleListDisplayState,
  type ResolveArticleListDisplayStateParams,
  resolveArticleListDisplayState,
} from "@/components/reader/hooks/article-list/article-list-display-state";

const networkError = { type: "Retryable", message: "Offline" } as const;
const corruptError = { type: "UserVisible", kind: "database_corrupt", message: "Corrupt" } as const;

function createParams(
  overrides: Partial<ResolveArticleListDisplayStateParams> = {},
): ResolveArticleListDisplayStateParams {
  return {
    isFirstRun: false,
    selectedAccountId: "acc-1",
    feedCount: 1,
    showSearch: false,
    trimmedDebouncedQuery: "",
    isSearching: false,
    isLoadingArticles: false,
    isBroadenedSearch: false,
    filteredArticleCount: 0,
    isArticlesError: false,
    articlesError: null,
    isSearchError: false,
    searchError: null,
    ...overrides,
  };
}

function expectDisplayInvariants(state: ArticleListDisplayState) {
  expect(state.isSearchLoading).toBe(state.phase === "search-loading");
  expect(state.isSearchEmptyState).toBe(state.phase === "search-empty");

  switch (state.phase) {
    case "first-run":
      expect(state.isLoadingArticles).toBe(false);
      expect(state.setupEmptyState).toBe("no-accounts");
      expect(state.emptyStateKind).toBe("no-accounts");
      break;
    case "search-loading":
      expect(state.isSearchLoading).toBe(true);
      expect(state.isSearchEmptyState).toBe(false);
      expect(state.emptyStateKind).toBe(state.setupEmptyState);
      expect(state.setupEmptyState).not.toBe("no-accounts");
      break;
    case "loading":
      expect(state.isLoadingArticles).toBe(true);
      expect(state.isSearchLoading).toBe(false);
      expect(state.isSearchEmptyState).toBe(false);
      expect(state.emptyStateKind).toBe(state.setupEmptyState);
      expect(state.setupEmptyState).not.toBe("no-accounts");
      break;
    case "search-empty":
      expect(state.isLoadingArticles).toBe(false);
      expect(state.isSearchLoading).toBe(false);
      expect(state.isSearchEmptyState).toBe(true);
      expect(state.setupEmptyState).toBe("none");
      expect(state.emptyStateKind).toBe("search");
      break;
    case "error":
      expect(state.isLoadingArticles).toBe(false);
      expect(state.isSearchLoading).toBe(false);
      expect(state.isSearchEmptyState).toBe(false);
      expect(state.emptyStateKind).toBe(state.setupEmptyState);
      expect(["permission", "auth", "network", "schema", "unknown"]).toContain(state.setupEmptyState);
      break;
    case "empty":
      expect(state.isLoadingArticles).toBe(false);
      expect(state.isSearchLoading).toBe(false);
      expect(state.isSearchEmptyState).toBe(false);
      expect(state.emptyStateKind).toBe(state.setupEmptyState);
      expect(["none", "no-feeds"]).toContain(state.setupEmptyState);
      break;
    case "content":
      expect(state.isLoadingArticles).toBe(false);
      expect(state.isSearchLoading).toBe(false);
      expect(state.isSearchEmptyState).toBe(false);
      expect(state.setupEmptyState).toBe("none");
      expect(state.emptyStateKind).toBe("none");
      break;
  }
}

describe("resolveArticleListDisplayState", () => {
  it("keeps first-run ahead of search loading, errors, and primary loading", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        isFirstRun: true,
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isSearching: true,
        isLoadingArticles: true,
        isArticlesError: true,
        articlesError: networkError,
        isSearchError: true,
        searchError: networkError,
      }),
    );

    expect(state).toEqual({
      phase: "first-run",
      isLoadingArticles: false,
      isSearchLoading: false,
      isSearchEmptyState: false,
      setupEmptyState: "no-accounts",
      emptyStateKind: "no-accounts",
    });
  });

  it("lets active search loading win over a search error", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isSearching: true,
        isSearchError: true,
        searchError: networkError,
      }),
    );

    expect(state.phase).toBe("search-loading");
    expect(state.isSearchLoading).toBe(true);
    expect(state.isSearchEmptyState).toBe(false);
    expect(state.setupEmptyState).toBe("network");
    expectDisplayInvariants(state);
  });

  it("lets active search loading win over stale search results", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isSearching: true,
        filteredArticleCount: 3,
      }),
    );

    expect(state.phase).toBe("search-loading");
    expect(state.isSearchLoading).toBe(true);
    expectDisplayInvariants(state);
  });

  it("lets primary loading win over an empty list", () => {
    const state = resolveArticleListDisplayState(createParams({ isLoadingArticles: true }));

    expect(state.phase).toBe("loading");
    expect(state.isLoadingArticles).toBe(true);
    expect(state.setupEmptyState).toBe("none");
    expectDisplayInvariants(state);
  });

  it("lets primary loading win over an active query error", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        isLoadingArticles: true,
        isArticlesError: true,
        articlesError: networkError,
      }),
    );

    expect(state.phase).toBe("loading");
    expect(state.setupEmptyState).toBe("network");
    expectDisplayInvariants(state);
  });

  it("lets primary loading win over a settled empty search", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isLoadingArticles: true,
      }),
    );

    expect(state.phase).toBe("loading");
    expect(state.isSearchEmptyState).toBe(false);
    expect(state.setupEmptyState).toBe("none");
    expect(state.emptyStateKind).toBe("none");
    expectDisplayInvariants(state);
  });

  it("lets primary loading win over feed setup empty state", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        isLoadingArticles: true,
        feedCount: 0,
      }),
    );

    expect(state.phase).toBe("loading");
    expect(state.setupEmptyState).toBe("no-feeds");
    expectDisplayInvariants(state);
  });

  it("suppresses primary loading during an active broadened account search", () => {
    const loadingEmpty = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isLoadingArticles: true,
        isBroadenedSearch: true,
      }),
    );
    const loadingContent = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isLoadingArticles: true,
        isBroadenedSearch: true,
        filteredArticleCount: 2,
      }),
    );

    expect(loadingEmpty.phase).toBe("search-empty");
    expect(loadingContent.phase).toBe("content");
    expectDisplayInvariants(loadingEmpty);
    expectDisplayInvariants(loadingContent);
  });

  it("reports a settled empty search with search empty state copy", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        feedCount: 0,
      }),
    );

    expect(state.phase).toBe("search-empty");
    expect(state.isSearchEmptyState).toBe(true);
    expect(state.setupEmptyState).toBe("none");
    expect(state.emptyStateKind).toBe("search");
    expectDisplayInvariants(state);
  });

  it("keeps a query error ahead of feed setup empty state", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        feedCount: 0,
        isArticlesError: true,
        articlesError: networkError,
      }),
    );

    expect(state.phase).toBe("error");
    expect(state.setupEmptyState).toBe("network");
    expect(state.emptyStateKind).toBe("network");
    expectDisplayInvariants(state);
  });

  it("maps storage errors to the unknown failure state", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isSearchError: true,
        searchError: corruptError,
      }),
    );

    expect(state.phase).toBe("error");
    expect(state.setupEmptyState).toBe("unknown");
    expectDisplayInvariants(state);
  });

  it("ignores errors from the inactive query", () => {
    const inactiveSearchError = resolveArticleListDisplayState(
      createParams({
        isSearchError: true,
        searchError: networkError,
      }),
    );
    const inactiveArticleError = resolveArticleListDisplayState(
      createParams({
        showSearch: true,
        trimmedDebouncedQuery: "rss",
        isArticlesError: true,
        articlesError: networkError,
      }),
    );

    expect(inactiveSearchError.phase).toBe("empty");
    expect(inactiveArticleError.phase).toBe("search-empty");
    expectDisplayInvariants(inactiveSearchError);
    expectDisplayInvariants(inactiveArticleError);
  });

  it("keeps articles visible when a query error is active", () => {
    const state = resolveArticleListDisplayState(
      createParams({
        isArticlesError: true,
        articlesError: networkError,
        filteredArticleCount: 1,
      }),
    );

    expect(state.phase).toBe("content");
    expect(state.setupEmptyState).toBe("none");
    expectDisplayInvariants(state);
  });

  it("distinguishes feed setup, no articles, and content states", () => {
    const noFeeds = resolveArticleListDisplayState(createParams({ feedCount: 0 }));
    const noArticles = resolveArticleListDisplayState(createParams());
    const content = resolveArticleListDisplayState(createParams({ filteredArticleCount: 2 }));

    expect(noFeeds.phase).toBe("empty");
    expect(noFeeds.setupEmptyState).toBe("no-feeds");
    expect(noArticles.phase).toBe("empty");
    expect(noArticles.setupEmptyState).toBe("none");
    expect(content.phase).toBe("content");
    expectDisplayInvariants(noFeeds);
    expectDisplayInvariants(noArticles);
    expectDisplayInvariants(content);
  });

  it("keeps phase flags consistent for every input combination", () => {
    for (const isFirstRun of [false, true]) {
      for (const showSearch of [false, true]) {
        for (const query of ["", "rss"]) {
          for (const isSearching of [false, true]) {
            for (const isLoadingArticles of [false, true]) {
              for (const isBroadenedSearch of [false, true]) {
                for (const filteredArticleCount of [0, 2]) {
                  for (const errorKind of ["none", "articles", "search"] as const) {
                    for (const feedCount of [0, 1]) {
                      const state = resolveArticleListDisplayState(
                        createParams({
                          isFirstRun,
                          showSearch,
                          trimmedDebouncedQuery: query,
                          isSearching,
                          isLoadingArticles,
                          isBroadenedSearch,
                          filteredArticleCount,
                          isArticlesError: errorKind === "articles",
                          articlesError: errorKind === "articles" ? networkError : null,
                          isSearchError: errorKind === "search",
                          searchError: errorKind === "search" ? networkError : null,
                          feedCount,
                        }),
                      );
                      expectDisplayInvariants(state);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  });
});
