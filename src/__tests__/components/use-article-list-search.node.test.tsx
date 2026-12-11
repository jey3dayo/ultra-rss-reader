import { act, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveArticleListSearchScope,
  useArticleListSearch,
} from "@/components/reader/hooks/article-list/use-article-list-search";
import { MAX_RETAINED_ARTICLE_IDS } from "@/constants/article";
import { ARTICLE_SEARCH_DEBOUNCE_MS } from "@/constants/reader";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";

setupBrowserTestDom();

const { useSearchArticlesMock } = vi.hoisted(() => ({
  useSearchArticlesMock: vi.fn(),
}));

vi.mock("@/hooks/use-articles", () => ({
  resolveArticleSearchQueryOwner: (
    accountId: string | null,
    query: string,
    scope?: { kind: string; id?: string; mode?: string } | null,
  ) => {
    const normalizedAccountId = accountId?.trim() || null;
    const normalizedQuery = query.normalize("NFKC").replace(/\s+/gu, " ").trim();
    return normalizedAccountId && normalizedQuery && scope !== null
      ? {
          accountId: normalizedAccountId,
          query: normalizedQuery,
          key: `${normalizedAccountId}\0${normalizedQuery}\0${scope === undefined ? "" : JSON.stringify([scope.kind, scope.id ?? null, scope.mode ?? "all"])}`,
        }
      : null;
  },
  useSearchArticles: (...args: unknown[]) => useSearchArticlesMock(...args),
}));

function stubWindowGlobal(key: "requestAnimationFrame", value: unknown): void {
  Object.defineProperty(window, key, {
    configurable: true,
    writable: true,
    value,
  });
  vi.stubGlobal(key, value);
}

function resolvePlanSearchScope(
  sourcePlan: ReturnType<typeof resolveReaderSourcePlan>,
  retainedArticleIds = new Set<string>(),
  selectedArticleId: string | null = null,
) {
  return resolveArticleListSearchScope({
    sourceKind: sourcePlan.sourceKind,
    feedId: sourcePlan.feedId,
    folderId: sourcePlan.folderId,
    tagId: sourcePlan.tagId,
    sourceFilter: sourcePlan.query?.filter ?? null,
    effectiveViewMode: sourcePlan.effectiveViewMode,
    retainedArticleIds,
    selectedArticleId,
  });
}

describe("useArticleListSearch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubWindowGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    useSearchArticlesMock.mockImplementation(
      (_accountId: string | null, query: string, scope?: { kind: string; id?: string; mode?: string } | null) => ({
        data: query ? [{ id: "search-result" }] : undefined,
        isFetching: false,
        isPlaceholderData: false,
        searchOwner:
          _accountId && query && scope !== null
            ? {
                accountId: _accountId,
                query,
                key: `${_accountId}\0${query}\0${scope === undefined ? "" : JSON.stringify([scope.kind, scope.id ?? null, scope.mode ?? "all"])}`,
              }
            : null,
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("resolves scoped search modes from the reader source plan and caps retained ids for IPC", () => {
    const starredUnreadPlan = resolveReaderSourcePlan({ type: "smart", kind: "starred" }, "unread", "acc-1");
    expect(resolvePlanSearchScope(starredUnreadPlan)).toEqual({ kind: "account", mode: "unreadStarred" });

    const folderPlan = resolveReaderSourcePlan({ type: "folder", folderId: "folder-1" }, "unread", "acc-1");
    const retainedArticleIds = new Set(
      Array.from({ length: MAX_RETAINED_ARTICLE_IDS + 2 }, (_, index) => `retained-${index}`),
    );
    const folderScope = resolvePlanSearchScope(folderPlan, retainedArticleIds);

    expect(folderScope).toMatchObject({ kind: "folder", id: "folder-1", mode: "unread" });
    expect(folderScope?.retainedArticleIds).toHaveLength(MAX_RETAINED_ARTICLE_IDS);
    expect(folderScope?.retainedArticleIds?.[0]).toBe("retained-2");
    expect(folderScope?.retainedArticleIds?.at(-1)).toBe(`retained-${MAX_RETAINED_ARTICLE_IDS + 1}`);
  });

  it("keeps recent search account-wide with its filter mode and disables invalid source plans", () => {
    const recentPlan = resolveReaderSourcePlan({ type: "smart", kind: "recent" }, "starred", "acc-1");
    expect(resolvePlanSearchScope(recentPlan)).toEqual({ kind: "account", mode: "starred" });

    const invalidPlan = resolveReaderSourcePlan({ type: "feed", feedId: "feed-1" }, "all", null);
    expect(resolvePlanSearchScope(invalidPlan)).toBeNull();
  });

  it("resets open search state and debounced query when the selected account changes", () => {
    const { result, rerender } = renderHook(
      ({ selectedAccountId }: { selectedAccountId: string | null }) => useArticleListSearch({ selectedAccountId }),
      {
        initialProps: { selectedAccountId: "acc-1" },
      },
    );

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("  urgent  ");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.showSearch).toBe(true);
    expect(result.current.searchQuery).toBe("  urgent  ");
    expect(result.current.trimmedDebouncedQuery).toBe("urgent");
    expect(result.current.searchResults).toEqual([{ id: "search-result" }]);

    rerender({ selectedAccountId: "acc-2" });

    expect(result.current.showSearch).toBe(false);
    expect(result.current.searchQuery).toBe("");
    expect(result.current.trimmedDebouncedQuery).toBe("");
    expect(result.current.searchResults).toBeUndefined();
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-2", "", undefined);
  });

  it("opens search without changing the debounced query until the debounce delay", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("  urgent  ");
    });

    expect(result.current.showSearch).toBe(true);
    expect(result.current.searchQuery).toBe("  urgent  ");
    expect(result.current.trimmedDebouncedQuery).toBe("");
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-1", "", undefined);

    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS - 1);
    });

    expect(result.current.trimmedDebouncedQuery).toBe("");

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(result.current.trimmedDebouncedQuery).toBe("urgent");
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-1", "urgent", undefined);
  });

  it("toggles search open and keeps it open on repeated toggle", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.handleToggleSearch();
    });

    expect(result.current.showSearch).toBe(true);

    act(() => {
      result.current.handleToggleSearch();
    });

    expect(result.current.showSearch).toBe(true);
  });

  it("opens search when retry focus runtime APIs are unavailable", () => {
    stubWindowGlobal("requestAnimationFrame", undefined);
    vi.spyOn(window, "setTimeout").mockImplementation(undefined as never);
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    expect(() => {
      act(() => {
        result.current.openSearch();
      });
    }).not.toThrow();

    expect(result.current.showSearch).toBe(true);
  });

  it("keeps search open when requestAnimationFrame throws during focus retry scheduling", () => {
    const requestError = new Error("frame unavailable");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    stubWindowGlobal("requestAnimationFrame", () => {
      throw requestError;
    });
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    expect(() => {
      act(() => {
        result.current.openSearch();
      });
    }).not.toThrow();

    expect(warn).toHaveBeenCalledWith("Failed to schedule reader focus frame.", requestError);
    expect(result.current.showSearch).toBe(true);
  });

  it("keeps search open when a stale search input focus throws", () => {
    const focus = vi.fn(() => {
      throw new Error("focus failed");
    });
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));
    const input = document.createElement("input");
    input.focus = focus;
    result.current.searchInputRef.current = input;

    expect(() => {
      act(() => {
        result.current.openSearch();
        vi.advanceTimersByTime(0);
      });
    }).not.toThrow();

    expect(result.current.showSearch).toBe(true);
  });

  it("does not throw when search opens before the input is mounted", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    expect(result.current.searchInputRef.current).toBeNull();
    expect(() => {
      act(() => {
        result.current.openSearch();
      });
    }).not.toThrow();

    expect(result.current.showSearch).toBe(true);
  });

  it("cancels stale focus retries after rapid close and unmount", () => {
    const focus = vi.fn();
    const callbacks: FrameRequestCallback[] = [];
    stubWindowGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const { result, unmount } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));
    const input = document.createElement("input");
    input.focus = focus;
    result.current.searchInputRef.current = input;

    act(() => {
      result.current.openSearch();
      result.current.handleCloseSearch();
    });
    unmount();
    act(() => {
      callbacks.forEach((callback) => {
        callback(0);
      });
      vi.advanceTimersByTime(0);
    });

    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("closes search and clears the debounced query immediately", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("  urgent  ");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.showSearch).toBe(true);
    expect(result.current.searchQuery).toBe("  urgent  ");
    expect(result.current.trimmedDebouncedQuery).toBe("urgent");

    act(() => {
      result.current.handleCloseSearch();
    });

    expect(result.current.showSearch).toBe(false);
    expect(result.current.searchQuery).toBe("");
    expect(result.current.trimmedDebouncedQuery).toBe("");
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-1", "", undefined);
  });

  it("does not pass stale debounced query to search while the search UI is closed", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("  urgent  ");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-1", "urgent", undefined);

    act(() => {
      result.current.handleCloseSearch();
    });
    act(() => {
      result.current.setSearchQuery("stale");
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.showSearch).toBe(false);
    expect(result.current.trimmedDebouncedQuery).toBe("");
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-1", "", undefined);
  });

  it("does not retain a query set while closed when search is reopened", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.setSearchQuery("stale");
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.showSearch).toBe(false);
    expect(result.current.searchQuery).toBe("");
    expect(result.current.trimmedDebouncedQuery).toBe("");

    act(() => {
      result.current.openSearch();
    });

    expect(result.current.showSearch).toBe(true);
    expect(result.current.searchQuery).toBe("");
    expect(result.current.trimmedDebouncedQuery).toBe("");
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-1", "", undefined);
  });

  it("does not revive a stale query when search is reopened before the old debounce timer flushes", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("  urgent  ");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS - 1);
    });

    expect(result.current.trimmedDebouncedQuery).toBe("");

    act(() => {
      result.current.handleCloseSearch();
      result.current.openSearch();
      vi.advanceTimersByTime(1);
    });

    expect(result.current.showSearch).toBe(true);
    expect(result.current.searchQuery).toBe("");
    expect(result.current.trimmedDebouncedQuery).toBe("");
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith("acc-1", "", undefined);
  });

  it("does not expose stale placeholder results as current search results while the next owner is fetching", () => {
    useSearchArticlesMock.mockImplementation(
      (_accountId: string | null, query: string, scope?: { kind: string; id?: string; mode?: string } | null) => ({
        data: query === "query b" ? [{ id: "query-a-result" }] : [{ id: "query-a-result" }],
        isFetching: query === "query b",
        isPlaceholderData: query === "query b",
        searchOwner:
          _accountId && query && scope !== null
            ? {
                accountId: _accountId,
                query,
                key: `${_accountId}\0${query}\0${scope === undefined ? "" : JSON.stringify([scope.kind, scope.id ?? null, scope.mode ?? "all"])}`,
              }
            : null,
      }),
    );
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("query a");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.trimmedDebouncedQuery).toBe("query a");
    expect(result.current.searchResults).toEqual([{ id: "query-a-result" }]);

    act(() => {
      result.current.setSearchQuery("query b");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.trimmedDebouncedQuery).toBe("query b");
    expect(result.current.searchResults).toBeUndefined();
    expect(result.current.isSearching).toBe(true);
  });

  it("does not expose stale owner results as current search results after the query changes", () => {
    const error = { type: "Retryable", message: "Network offline" };
    useSearchArticlesMock.mockImplementation(
      (_accountId: string | null, query: string, scope?: { kind: string; id?: string; mode?: string } | null) => ({
        data: [{ id: "query-a-result" }],
        isFetching: query === "query b",
        isPlaceholderData: false,
        isError: true,
        error,
        searchOwner:
          _accountId && query && scope !== null
            ? {
                accountId: _accountId,
                query: "query a",
                key: `${_accountId}\0query a\0${scope === undefined ? "" : JSON.stringify([scope.kind, scope.id ?? null, scope.mode ?? "all"])}`,
              }
            : null,
      }),
    );
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("query a");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.searchResults).toEqual([{ id: "query-a-result" }]);
    expect(result.current.isSearchError).toBe(true);
    expect(result.current.searchError).toEqual(error);

    act(() => {
      result.current.setSearchQuery("query b");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.trimmedDebouncedQuery).toBe("query b");
    expect(result.current.searchResults).toBeUndefined();
    expect(result.current.isSearching).toBe(false);
    expect(result.current.isSearchError).toBe(false);
    expect(result.current.searchError).toBeNull();
  });

  it("does not report searching while the same query background-refetches with results still displayable", () => {
    useSearchArticlesMock.mockImplementation(
      (_accountId: string | null, query: string, scope?: { kind: string; id?: string; mode?: string } | null) => ({
        data: query ? [{ id: "search-result" }] : undefined,
        isFetching: true,
        isPlaceholderData: false,
        searchOwner:
          _accountId && query && scope !== null
            ? {
                accountId: _accountId,
                query,
                key: `${_accountId}\0${query}\0${scope === undefined ? "" : JSON.stringify([scope.kind, scope.id ?? null, scope.mode ?? "all"])}`,
              }
            : null,
      }),
    );
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery("urgent");
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.trimmedDebouncedQuery).toBe("urgent");
    expect(result.current.searchResults).toEqual([{ id: "search-result" }]);
    expect(result.current.isSearching).toBe(false);
  });

  it("keeps operator-like syntax as literal search text before the backend search boundary", () => {
    const { result } = renderHook(() => useArticleListSearch({ selectedAccountId: "acc-1" }));

    act(() => {
      result.current.openSearch();
      result.current.setSearchQuery('  "quoted"   OR   NEAR(search)   prefix*  ');
    });
    act(() => {
      vi.advanceTimersByTime(ARTICLE_SEARCH_DEBOUNCE_MS);
    });

    expect(result.current.trimmedDebouncedQuery).toBe('"quoted"   OR   NEAR(search)   prefix*');
    expect(useSearchArticlesMock).toHaveBeenLastCalledWith(
      "acc-1",
      '"quoted"   OR   NEAR(search)   prefix*',
      undefined,
    );
  });
});
