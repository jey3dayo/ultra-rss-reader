import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import "@testing-library/react/dont-cleanup-after-each";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { ArticleSearchScope } from "@/api/schemas";
import { MAX_IPC_PAGINATION_OFFSET } from "@/api/schemas/commands/shared";
import { QUERY_CACHE_KEY_VERSION } from "@/api/schemas/runtime-contracts";
import type { AppError } from "@/api/tauri-commands";
import * as tauriCommands from "@/api/tauri-commands";
import * as readStateDiagnostics from "@/components/reader/hooks/article/read-state-diagnostics";
import { READ_STATE_PENDING_SLOW_THRESHOLD_MS } from "@/components/reader/hooks/article/read-state-diagnostics";
import { createInfiniteArticleQueryData } from "@/hooks/article-cache-projection";
import {
  flattenArticleQueryData,
  getNextArticlePageParam,
  normalizeArticleSearchQuery,
  READER_ARTICLE_PAGE_SIZE,
  READER_RECENT_PAGE_SIZE,
  resolveArticleSearchQueryOwner,
  useAccountArticles,
  useAccountStarredCount,
  useArticles,
  useClearArticleViewHistory,
  useFolderArticles,
  useMarkAccountRead,
  useMarkAccountStarredRead,
  useMarkFeedRead,
  useMarkFeedTagRead,
  useMarkFolderRead,
  useMarkOldUnreadRead,
  useRecentArticles,
  useRecordArticleView,
  useSearchArticles,
  useSetRead,
  useToggleStar,
  useUnstarAccountArticles,
} from "@/hooks/use-articles";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

afterEach(async () => {
  cleanup();
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
});

const sampleFeedsForAccountOne = sampleFeeds.map((feed) => ({
  ...feed,
  account_id: "acc-1",
}));

describe("feed tag filters", () => {
  const scope = { kind: "account" as const, accountId: "acc-1", tagIds: ["work"] };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks bulk read and unstar commands before IPC when a filter becomes active", async () => {
    const invoke = vi.fn();
    setupTauriMocks(invoke);
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => ({
        account: useMarkAccountRead(),
        starred: useMarkAccountStarredRead(),
        feed: useMarkFeedRead(),
        folder: useMarkFolderRead(),
        old: useMarkOldUnreadRead(),
        unstar: useUnstarAccountArticles(),
      }),
      { wrapper },
    );

    const { selection } = useUiStore.getState();
    try {
      useUiStore.setState({ selection: { type: "all", feedTagIds: ["work"] } });
      const { account, starred, feed, folder, old, unstar } = result.current;
      await expect(account.mutateAsync("acc-1")).rejects.toMatchObject({ type: "UserVisible" });
      await expect(starred.mutateAsync("acc-1")).rejects.toMatchObject({ type: "UserVisible" });
      await expect(feed.mutateAsync("feed-1")).rejects.toMatchObject({ type: "UserVisible" });
      await expect(folder.mutateAsync("folder-1")).rejects.toMatchObject({ type: "UserVisible" });
      await expect(
        old.mutateAsync({ scopeKind: "folder", targetId: "folder-1", olderThanDays: 30 }),
      ).rejects.toMatchObject({ type: "UserVisible" });
      await expect(unstar.mutateAsync("acc-1")).rejects.toMatchObject({ type: "UserVisible" });
      expect(invoke).not.toHaveBeenCalled();
    } finally {
      useUiStore.setState({ selection });
    }
  });

  it("keeps tagged lists and searches disabled for mismatched accounts or folders", () => {
    const invoke = vi.fn();
    setupTauriMocks(invoke);
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => ({
        account: useAccountArticles("acc-2", { feedTagScope: scope }),
        folder: useFolderArticles("folder-2", {
          feedTagScope: { ...scope, kind: "folder", folderId: "folder-1" },
        }),
        search: useSearchArticles("acc-2", "news", { kind: "feedTagged", scope, mode: "all" }),
      }),
      { wrapper },
    );

    expect(result.current.account.isEnabled).toBe(false);
    expect(result.current.folder.isEnabled).toBe(false);
    expect(result.current.search.isEnabled).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("hides cached tagged search results when the refresh fails", async () => {
    vi.spyOn(tauriCommands, "searchFeedTaggedArticles").mockResolvedValue(
      Result.fail({ type: "Retryable", message: "refresh failed" }),
    );
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(queryKeys.feedTagged.search(scope, "news", "all"), sampleArticles);
    const { result } = renderHook(
      () => useSearchArticles("acc-1", "news", { kind: "feedTagged", scope, mode: "all" }),
      { wrapper },
    );

    expect(result.current.data).toEqual(sampleArticles);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

// The IPC pagination request schema (`src/api/schemas/commands/shared.ts`) rejects any offset
// beyond `MAX_IPC_PAGINATION_OFFSET`. A source with more matching articles than that limit must
// stop paginating rather than send an offset the backend schema will refuse.
describe("getNextArticlePageParam", () => {
  const pageSize = READER_ARTICLE_PAGE_SIZE;
  const fullPage = Array.from({ length: pageSize }, () => sampleArticles[0]);

  it("stops paginating instead of exceeding the IPC pagination offset limit", () => {
    const pagesAtLimit = Math.ceil(MAX_IPC_PAGINATION_OFFSET / pageSize);
    const allPages = Array.from({ length: pagesAtLimit + 1 }, () => fullPage);

    const nextOffset = getNextArticlePageParam(fullPage, allPages, pageSize);

    expect(nextOffset).toBeUndefined();
  });

  it("still returns the next offset while it remains within the limit", () => {
    const allPages = [fullPage, fullPage];

    expect(getNextArticlePageParam(fullPage, allPages, pageSize)).toBe(allPages.length * pageSize);
  });

  it("stops paginating when the last page is a partial page", () => {
    const partialPage = fullPage.slice(0, pageSize - 1);

    expect(getNextArticlePageParam(partialPage, [fullPage, partialPage], pageSize)).toBeUndefined();
  });
});

describe("reader article pagination", () => {
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    wrapper = createQueryWrapper().wrapper;
    vi.restoreAllMocks();
  });

  it("requests the first feed and recent pages with their Rust-matched limits", async () => {
    const listArticlesSpy = vi.spyOn(tauriCommands, "listArticles").mockResolvedValue(Result.succeed([]));
    const listRecentArticlesSpy = vi.spyOn(tauriCommands, "listRecentArticles").mockResolvedValue(Result.succeed([]));

    renderHook(() => useArticles("feed-1"), { wrapper });
    renderHook(() => useRecentArticles("acc-1"), { wrapper });

    await waitFor(() => {
      expect(listArticlesSpy).toHaveBeenCalledWith("feed-1", false, 0, READER_ARTICLE_PAGE_SIZE);
      expect(listRecentArticlesSpy).toHaveBeenCalledWith("acc-1", 0, READER_RECENT_PAGE_SIZE, "all");
    });
  });

  it("uses the accumulated page length as the next offset", async () => {
    const firstPage = Array.from({ length: READER_ARTICLE_PAGE_SIZE }, (_, index) => ({
      ...sampleArticles[0],
      id: `page-one-${index}`,
    }));
    const listArticlesSpy = vi
      .spyOn(tauriCommands, "listArticles")
      .mockResolvedValueOnce(Result.succeed(firstPage))
      .mockResolvedValueOnce(Result.succeed([sampleArticles[1]]));

    const { result } = renderHook(() => useArticles("feed-1"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(READER_ARTICLE_PAGE_SIZE));

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => {
      expect(listArticlesSpy).toHaveBeenNthCalledWith(
        2,
        "feed-1",
        false,
        READER_ARTICLE_PAGE_SIZE,
        READER_ARTICLE_PAGE_SIZE,
      );
      expect(result.current.data).toHaveLength(READER_ARTICLE_PAGE_SIZE + 1);
    });
  });

  it("does not expose another page after a short page", async () => {
    const listArticlesSpy = vi
      .spyOn(tauriCommands, "listArticles")
      .mockResolvedValue(Result.succeed([sampleArticles[0]]));

    const { result } = renderHook(() => useArticles("feed-1"), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([sampleArticles[0]]));

    expect(result.current.hasNextPage).toBe(false);
    await act(async () => {
      await result.current.fetchNextPage();
    });
    expect(listArticlesSpy).toHaveBeenCalledTimes(1);
  });

  it("flattens array and infinite-query article data while rejecting unknown shapes", () => {
    expect(flattenArticleQueryData(sampleArticles)).toEqual(sampleArticles);
    expect(
      flattenArticleQueryData({
        pages: [[sampleArticles[0]], [sampleArticles[1]]],
        pageParams: [0, READER_ARTICLE_PAGE_SIZE],
      }),
    ).toEqual([sampleArticles[0], sampleArticles[1]]);
    expect(flattenArticleQueryData({ pages: "not-pages" })).toEqual([]);
    expect(flattenArticleQueryData({ pageParams: [0] })).toEqual([]);
    expect(flattenArticleQueryData(null)).toEqual([]);
  });
});

describe("useToggleStar", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          mutations: { retry: false },
        },
      },
    });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
  });

  it("keeps nullable article queries disabled until their ids are present", async () => {
    const listArticlesSpy = vi.spyOn(tauriCommands, "listArticles").mockResolvedValue(Result.succeed(sampleArticles));
    const listAccountArticlesSpy = vi
      .spyOn(tauriCommands, "listAccountArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const countAccountStarredArticlesSpy = vi
      .spyOn(tauriCommands, "countAccountStarredArticles")
      .mockResolvedValue(Result.succeed(1));
    const searchArticlesSpy = vi
      .spyOn(tauriCommands, "searchArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const initialArticlesProps: { feedId: string | null } = { feedId: null };
    const initialAccountProps: { accountId: string | null } = {
      accountId: null,
    };
    const initialSearchProps: { accountId: string | null; query: string } = {
      accountId: null,
      query: "fresh",
    };

    const articles = renderHook(({ feedId }: { feedId: string | null }) => useArticles(feedId), {
      initialProps: initialArticlesProps,
      wrapper,
    });
    const accountArticles = renderHook(({ accountId }: { accountId: string | null }) => useAccountArticles(accountId), {
      initialProps: initialAccountProps,
      wrapper,
    });
    const starredCount = renderHook(
      ({ accountId }: { accountId: string | null }) => useAccountStarredCount(accountId),
      {
        initialProps: initialAccountProps,
        wrapper,
      },
    );
    const search = renderHook(
      ({ accountId, query }: { accountId: string | null; query: string }) => useSearchArticles(accountId, query),
      {
        initialProps: initialSearchProps,
        wrapper,
      },
    );

    expect(listArticlesSpy).not.toHaveBeenCalled();
    expect(listAccountArticlesSpy).not.toHaveBeenCalled();
    expect(countAccountStarredArticlesSpy).not.toHaveBeenCalled();
    expect(searchArticlesSpy).not.toHaveBeenCalled();

    articles.rerender({ feedId: "feed-1" });
    accountArticles.rerender({ accountId: "acc-1" });
    starredCount.rerender({ accountId: "acc-1" });
    search.rerender({ accountId: "acc-1", query: "fresh" });

    await waitFor(() => {
      expect(listArticlesSpy).toHaveBeenCalledWith("feed-1", false, 0, READER_ARTICLE_PAGE_SIZE);
      expect(listAccountArticlesSpy).toHaveBeenCalledWith("acc-1", false, 0, READER_ARTICLE_PAGE_SIZE);
      expect(countAccountStarredArticlesSpy).toHaveBeenCalledWith("acc-1");
      expect(searchArticlesSpy).toHaveBeenCalledWith("acc-1", "fresh");
    });
  });

  it("patches a starred article stored on a later infinite-query page", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), {
      pages: [[sampleArticles[1]], [sampleArticles[0]]],
      pageParams: [0, READER_ARTICLE_PAGE_SIZE],
    });

    const { result } = renderHook(() => useToggleStar(), { wrapper });
    await result.current.mutateAsync({ id: "art-1", starred: true });

    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual({
      pages: [[sampleArticles[1]], [{ ...sampleArticles[0], is_starred: true }]],
      pageParams: [0, READER_ARTICLE_PAGE_SIZE],
    });
  });

  it("keeps article search disabled for whitespace-only queries", () => {
    const searchArticlesSpy = vi
      .spyOn(tauriCommands, "searchArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));

    renderHook(() => useSearchArticles("acc-1", "   \n\t  "), { wrapper });

    expect(searchArticlesSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(queryKeys.search.byAccountAndQuery("acc-1", ""))).toBeDefined();
    expect(queryClient.getQueryState(queryKeys.search.byAccountAndQuery("acc-1", "   \n\t  "))).toBeUndefined();
  });

  it("normalizes search account ids before enabling and caching search queries", async () => {
    const searchArticlesSpy = vi
      .spyOn(tauriCommands, "searchArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const initialProps: { accountId: string | null; query: string } = {
      accountId: " \n\t ",
      query: " fresh ",
    };

    const { rerender } = renderHook(
      ({ accountId, query }: { accountId: string | null; query: string }) => useSearchArticles(accountId, query),
      {
        initialProps,
        wrapper,
      },
    );

    expect(searchArticlesSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(queryKeys.search.byAccountAndQuery(null, "fresh"))).toBeDefined();
    expect(queryClient.getQueryState(["search", " \n\t ", "fresh"])).toBeUndefined();

    rerender({ accountId: " acc-1 ", query: " fresh " });

    await waitFor(() => {
      expect(searchArticlesSpy).toHaveBeenCalledWith("acc-1", "fresh");
    });
    expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh"))).toEqual(sampleArticles);
    expect(queryClient.getQueryState(["search", " acc-1 ", "fresh"])).toBeUndefined();
  });

  it("normalizes article search query unicode, whitespace, and length without FTS escaping", async () => {
    const searchArticlesSpy = vi
      .spyOn(tauriCommands, "searchArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const longSuffix = "長".repeat(150);
    const query = `　ＦＴＳ "quoted" OR emoji😀  が\n${longSuffix}`;
    const normalizedQuery = normalizeArticleSearchQuery(query);

    expect(Array.from(normalizedQuery)).toHaveLength(128);
    expect(normalizedQuery).toMatch(/^FTS "quoted" OR emoji😀 が 長+/u);
    expect(normalizedQuery).not.toContain("　");
    expect(normalizedQuery).not.toContain("\n");
    expect(normalizedQuery).not.toContain("が");

    renderHook(() => useSearchArticles("acc-1", query), { wrapper });

    await waitFor(() => {
      expect(searchArticlesSpy).toHaveBeenCalledWith("acc-1", normalizedQuery);
    });
    expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", normalizedQuery))).toEqual(
      sampleArticles,
    );
    expect(queryClient.getQueryState(queryKeys.search.byAccountAndQuery("acc-1", query))).toBeUndefined();
  });

  it("resolves article search query owners from the same normalized account and query used by the query key", () => {
    expect(resolveArticleSearchQueryOwner(" acc-1 ", "　ＦＴＳ\nquery  ")).toEqual({
      accountId: "acc-1",
      query: "FTS query",
      key: JSON.stringify(queryKeys.search.byAccountAndQuery("acc-1", "FTS query")),
    });
    const feedScope = { kind: "feed", id: "feed-1", mode: "unread" } satisfies ArticleSearchScope;
    expect(resolveArticleSearchQueryOwner("acc-1", "fresh", feedScope)?.key).toBe(
      JSON.stringify(queryKeys.search.byAccountAndQuery("acc-1", "fresh", feedScope)),
    );
    expect(resolveArticleSearchQueryOwner(null, "query")).toBeNull();
    expect(resolveArticleSearchQueryOwner("acc-1", "   ")).toBeNull();
    expect(resolveArticleSearchQueryOwner("acc-1", "query", null)).toBeNull();
  });

  it("isolates search query data and requests by scope and mode without showing cross-scope results", async () => {
    const folderSearch = createDeferred<Awaited<ReturnType<typeof tauriCommands.searchArticles>>>();
    const searchArticlesSpy = vi
      .spyOn(tauriCommands, "searchArticles")
      .mockResolvedValueOnce(Result.succeed(sampleArticles))
      .mockReturnValueOnce(folderSearch.promise);
    const feedScope = { kind: "feed", id: "feed-1", mode: "unread" } satisfies ArticleSearchScope;
    const folderScope = { kind: "folder", id: "folder-1", mode: "unread" } satisfies ArticleSearchScope;
    const initialProps: { scope: ArticleSearchScope } = { scope: feedScope };

    const { result, rerender } = renderHook(
      ({ scope }: { scope: ArticleSearchScope }) => useSearchArticles("acc-1", "fresh", scope),
      { initialProps, wrapper },
    );

    await waitFor(() => expect(result.current.data).toEqual(sampleArticles));
    expect(searchArticlesSpy).toHaveBeenNthCalledWith(1, "acc-1", "fresh", undefined, undefined, feedScope);

    rerender({ scope: folderScope });

    expect(result.current.data).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh", feedScope))).toEqual(
      sampleArticles,
    );
    expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh", folderScope))).toBeUndefined();
    await waitFor(() =>
      expect(searchArticlesSpy).toHaveBeenNthCalledWith(2, "acc-1", "fresh", undefined, undefined, folderScope),
    );
    folderSearch.resolve(Result.succeed([sampleArticles[1]]));
    await waitFor(() => expect(result.current.data).toEqual([sampleArticles[1]]));
  });

  it("restarts an in-flight same-scope search when retained ids change", async () => {
    const initialSearch = createDeferred<Awaited<ReturnType<typeof tauriCommands.searchArticles>>>();
    const retainedSearch = createDeferred<Awaited<ReturnType<typeof tauriCommands.searchArticles>>>();
    const searchArticlesSpy = vi
      .spyOn(tauriCommands, "searchArticles")
      .mockReturnValueOnce(initialSearch.promise)
      .mockReturnValueOnce(retainedSearch.promise);
    const initialScope = {
      kind: "account",
      mode: "unread",
      retainedArticleIds: [],
    } satisfies ArticleSearchScope;
    const retainedScope = {
      kind: "account",
      mode: "unread",
      retainedArticleIds: ["retained-read"],
    } satisfies ArticleSearchScope;
    const initialProps: { scope: ArticleSearchScope } = { scope: initialScope };

    const { result, rerender } = renderHook(
      ({ scope }: { scope: ArticleSearchScope }) => useSearchArticles("acc-1", "fresh", scope),
      { initialProps, wrapper },
    );

    await waitFor(() => expect(searchArticlesSpy).toHaveBeenCalledTimes(1));
    rerender({ scope: retainedScope });

    await waitFor(() => {
      expect(searchArticlesSpy).toHaveBeenNthCalledWith(2, "acc-1", "fresh", undefined, undefined, retainedScope);
    });
    retainedSearch.resolve(Result.succeed([sampleArticles[0]]));
    await waitFor(() => expect(result.current.data).toEqual([sampleArticles[0]]));
    initialSearch.resolve(Result.succeed([]));
  });

  it("hides placeholder search data while the next search owner is fetching", async () => {
    const firstSearch = createDeferred<Awaited<ReturnType<typeof tauriCommands.searchArticles>>>();
    const secondSearch = createDeferred<Awaited<ReturnType<typeof tauriCommands.searchArticles>>>();
    vi.spyOn(tauriCommands, "searchArticles")
      .mockReturnValueOnce(firstSearch.promise)
      .mockReturnValueOnce(secondSearch.promise);
    const queryWrapper = createQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          queries: {
            placeholderData: (previousData: unknown) => previousData,
          },
        },
      },
    });

    const { result, rerender } = renderHook(({ query }: { query: string }) => useSearchArticles("acc-1", query), {
      initialProps: { query: "query a" },
      wrapper: queryWrapper.wrapper,
    });

    await act(async () => {
      firstSearch.resolve(Result.succeed(sampleArticles));
      await waitFor(() => {
        expect(result.current.data).toEqual(sampleArticles);
      });
    });

    rerender({ query: "query b" });

    expect(result.current.searchOwner).toEqual({
      accountId: "acc-1",
      query: "query b",
      key: JSON.stringify(queryKeys.search.byAccountAndQuery("acc-1", "query b")),
    });
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPlaceholderData).toBe(false);

    await act(async () => {
      secondSearch.resolve(Result.succeed([sampleArticles[1]]));
      await waitFor(() => {
        expect(result.current.data).toEqual([sampleArticles[1]]);
      });
    });
  });

  it("treats whitespace-only manual article query ids as null-equivalent disabled ids", () => {
    const listArticlesSpy = vi.spyOn(tauriCommands, "listArticles").mockResolvedValue(Result.succeed(sampleArticles));
    const listAccountArticlesSpy = vi
      .spyOn(tauriCommands, "listAccountArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const listFolderArticlesSpy = vi
      .spyOn(tauriCommands, "listFolderArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const listRecentArticlesSpy = vi
      .spyOn(tauriCommands, "listRecentArticles")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const countAccountStarredArticlesSpy = vi
      .spyOn(tauriCommands, "countAccountStarredArticles")
      .mockResolvedValue(Result.succeed(1));

    renderHook(() => useArticles("   "), { wrapper });
    renderHook(() => useAccountArticles("\n\t"), { wrapper });
    renderHook(() => useFolderArticles("   "), { wrapper });
    renderHook(() => useRecentArticles("\n"), { wrapper });
    renderHook(() => useAccountStarredCount("   "), { wrapper });

    expect(listArticlesSpy).not.toHaveBeenCalled();
    expect(listAccountArticlesSpy).not.toHaveBeenCalled();
    expect(listFolderArticlesSpy).not.toHaveBeenCalled();
    expect(listRecentArticlesSpy).not.toHaveBeenCalled();
    expect(countAccountStarredArticlesSpy).not.toHaveBeenCalled();

    expect(queryClient.getQueryState(queryKeys.articles.byFeed(null, "all"))).toBeDefined();
    expect(queryClient.getQueryState(queryKeys.accountArticles.byAccount(null, "all"))).toBeDefined();
    expect(queryClient.getQueryState(queryKeys.folderArticles.byFolder(null, "all"))).toBeDefined();
    expect(queryClient.getQueryState(queryKeys.recentArticles.byAccount(null, "all"))).toBeDefined();
    expect(queryClient.getQueryState(queryKeys.accountStarredCount.byAccount(null))).toBeDefined();

    expect(queryClient.getQueryState([QUERY_CACHE_KEY_VERSION, "articles", "   ", { mode: "all" }])).toBeUndefined();
    expect(
      queryClient.getQueryState([QUERY_CACHE_KEY_VERSION, "accountArticles", "\n\t", { mode: "all" }]),
    ).toBeUndefined();
    expect(
      queryClient.getQueryState([QUERY_CACHE_KEY_VERSION, "folderArticles", "   ", { mode: "all" }]),
    ).toBeUndefined();
    expect(
      queryClient.getQueryState([QUERY_CACHE_KEY_VERSION, "recentArticles", "\n", { mode: "all" }]),
    ).toBeUndefined();
    expect(queryClient.getQueryState([QUERY_CACHE_KEY_VERSION, "accountStarredCount", "   "])).toBeUndefined();
  });

  it("patches cached account and starred article data immediately when starring an article", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(
      queryKeys.starredArticles.byAccount("acc-1"),
      sampleArticles.filter((article) => article.is_starred),
    );

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: true })]),
      );
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: true })]),
      );
    });
  });

  it("patches cached account data and removes the article from starred caches when unstarring", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(
      queryKeys.starredArticles.byAccount("acc-1"),
      sampleArticles.filter((article) => article.is_starred),
    );

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-2", starred: false });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-2", is_starred: false })]),
      );
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual([]);
    });
  });

  it("leaves cached star state unchanged when a star mutation fails", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockRejectedValue(new Error("star failed"));

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(
      queryKeys.starredArticles.byAccount("acc-1"),
      sampleArticles.filter((article) => article.is_starred),
    );

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await expect(result.current.mutateAsync({ id: "art-1", starred: true })).rejects.toThrow("star failed");

    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(sampleArticles);
    expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual(
      sampleArticles.filter((article) => article.is_starred),
    );
  });

  it("injects the updated article into account caches when unstarring a starred-only selection", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(
      queryKeys.accountArticles.byAccount("acc-1", "all"),
      sampleArticles.filter((article) => article.id !== "art-2"),
    );
    queryClient.setQueryData(
      queryKeys.accountArticles.byAccount("acc-1", "unread"),
      sampleArticles.filter((article) => !article.is_read),
    );
    queryClient.setQueryData(
      queryKeys.accountArticles.byAccount("acc-1", "starred"),
      sampleArticles.filter((article) => article.is_starred && article.id !== "art-2"),
    );
    queryClient.setQueryData(
      queryKeys.starredArticles.byAccount("acc-1"),
      sampleArticles.filter((article) => article.id === "art-2"),
    );

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-2", starred: false });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-2", is_starred: false })]),
      );
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"))).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-2" })]),
      );
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "starred"))).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-2" })]),
      );
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual([]);
    });
  });

  it("creates the matching account cache when unstarring from a starred-only selection", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-1"), sampleFeedsForAccountOne);
    queryClient.setQueryData(queryKeys.starredArticles.byAccount("acc-1"), [sampleArticles[1]]);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-2", starred: false });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        createInfiniteArticleQueryData([expect.objectContaining({ id: "art-2", is_starred: false })]),
      );
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual([]);
    });
  });

  it("creates the matching starred cache when starring from an account-only selection", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: true })]),
      );
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual(
        createInfiniteArticleQueryData([expect.objectContaining({ id: "art-1", is_starred: true })]),
      );
    });
  });

  it("patches mode-aware account article caches without creating an unscoped cache key", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-1"), sampleFeedsForAccountOne);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(
      queryKeys.accountArticles.byAccount("acc-1", "unread"),
      sampleArticles.filter((article) => !article.is_read),
    );

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: true })]),
      );
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: true })]),
      );
    });
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccountPrefix("acc-1"))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual(
      createInfiniteArticleQueryData([expect.objectContaining({ id: "art-1", is_starred: true })]),
    );
  });

  it("patches tag article caches without changing their article order", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-1"), sampleFeedsForAccountOne);
    queryClient.setQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", null, "all"), [
      sampleArticles[1],
      sampleArticles[0],
    ]);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", null, "all"))).toEqual([
        expect.objectContaining({ id: "art-2" }),
        expect.objectContaining({ id: "art-1", is_starred: true }),
      ]);
    });
  });

  it("associates a cached article with its feed account before invalidating article caches", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    const feedTwoArticle = {
      ...sampleArticles[0],
      id: "art-feed-2",
      feed_id: "feed-2",
      is_starred: false,
    };
    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-1"), sampleFeedsForAccountOne);
    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-2"), [
      {
        ...sampleFeeds[1],
        account_id: "acc-2",
      },
    ]);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-2", "all"), [feedTwoArticle]);
    queryClient.setQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-2", "all"), [
      feedTwoArticle,
      sampleArticles[1],
    ]);
    queryClient.setQueryData(queryKeys.tagArticleCounts.byAccount("acc-2"), { "tag-1": 1 });

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-feed-2", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-2", "all"))).toEqual([
        expect.objectContaining({ id: "art-feed-2", is_starred: true }),
      ]);
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-2"))).toEqual(
        createInfiniteArticleQueryData([expect.objectContaining({ id: "art-feed-2", is_starred: true })]),
      );
    });
    expect(
      queryClient.getQueryState(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-2", "all"))?.isInvalidated,
    ).toBe(true);
    // Star toggles cannot change tag counts (count_articles_per_tag ignores star state),
    // so the star axis intentionally leaves tagArticleCounts untouched.
    expect(queryClient.getQueryState(queryKeys.tagArticleCounts.byAccount("acc-2"))?.isInvalidated).toBe(false);
  });

  it("does not insert a starred article into another account when feed cache is missing", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), [sampleArticles[0]]);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-2", "all"), [
      {
        ...sampleArticles[1],
        id: "acc-2-article",
      },
    ]);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual([
        expect.objectContaining({ id: "art-1", is_starred: true }),
      ]);
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual(
        createInfiniteArticleQueryData([expect.objectContaining({ id: "art-1", is_starred: true })]),
      );
    });
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-2", "all"))).toEqual([
      expect.objectContaining({ id: "acc-2-article" }),
    ]);
    expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-2"))).toBeUndefined();
  });

  it("does not synthesize scoped account caches when a cached article account cannot be inferred", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.articles.byFeed("feed-1", "all"), [sampleArticles[0]]);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-2", "all"), [
      {
        ...sampleArticles[1],
        id: "acc-2-article",
      },
    ]);
    queryClient.setQueryData(queryKeys.starredArticles.byAccount("acc-2"), []);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.articles.byFeed("feed-1", "all"))).toEqual([
        expect.objectContaining({ id: "art-1", is_starred: true }),
      ]);
    });
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-2", "all"))).toEqual([
      expect.objectContaining({ id: "acc-2-article" }),
    ]);
    expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-2"))).toEqual([]);
  });

  it("inserts missing account articles only into matching mode caches when the account is known", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-1"), sampleFeedsForAccountOne);
    queryClient.setQueryData(queryKeys.articles.byFeed("feed-1", "all"), [sampleArticles[0]]);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), []);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"), []);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "starred"), []);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", starred: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual([
        expect.objectContaining({ id: "art-1", is_starred: true }),
      ]);
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"))).toEqual([
        expect.objectContaining({ id: "art-1", is_starred: true }),
      ]);
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "starred"))).toEqual([
        expect.objectContaining({ id: "art-1", is_starred: true }),
      ]);
    });
  });

  it("removes unstarred articles from mode-filtered article caches", async () => {
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "starred"), [sampleArticles[1]]);
    queryClient.setQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-2", "acc-1", "starred"), [sampleArticles[1]]);
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("acc-1", "starred"), [sampleArticles[1]]);
    queryClient.setQueryData(queryKeys.search.byAccountAndQuery("acc-1", "Second"), [sampleArticles[1]]);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    await result.current.mutateAsync({ id: "art-2", starred: false });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "starred"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-2", "acc-1", "starred"))).toEqual(
        [],
      );
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "starred"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", "Second"))).toEqual([
        expect.objectContaining({ id: "art-2", is_starred: false }),
      ]);
    });
  });

  it("does not let an older star mutation success overwrite the latest cache patch", async () => {
    const firstToggle = createDeferred<Awaited<ReturnType<typeof tauriCommands.toggleArticleStar>>>();
    const secondToggle = createDeferred<Awaited<ReturnType<typeof tauriCommands.toggleArticleStar>>>();
    vi.spyOn(tauriCommands, "toggleArticleStar")
      .mockReturnValueOnce(firstToggle.promise)
      .mockReturnValueOnce(secondToggle.promise);

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.starredArticles.byAccount("acc-1"), []);

    const { result } = renderHook(() => useToggleStar(), { wrapper });

    const firstPromise = result.current.mutateAsync({
      id: "art-1",
      starred: true,
    });
    const secondPromise = result.current.mutateAsync({
      id: "art-1",
      starred: false,
    });

    await act(async () => {
      secondToggle.resolve(Result.succeed(null));
      await secondPromise;
    });
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: false })]),
      );
      expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual([]);
    });

    await act(async () => {
      firstToggle.resolve(Result.succeed(null));
      await firstPromise;
    });

    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: false })]),
    );
    expect(queryClient.getQueryData(queryKeys.starredArticles.byAccount("acc-1"))).toEqual([]);
  });

  it("keeps the latest star intent across hook instances and skips stale invalidation", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const firstToggle = createDeferred<Awaited<ReturnType<typeof tauriCommands.toggleArticleStar>>>();
    const secondToggle = createDeferred<Awaited<ReturnType<typeof tauriCommands.toggleArticleStar>>>();
    vi.spyOn(tauriCommands, "toggleArticleStar")
      .mockReturnValueOnce(firstToggle.promise)
      .mockReturnValueOnce(secondToggle.promise);

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.starredArticles.byAccount("acc-1"), []);

    const firstHook = renderHook(() => useToggleStar(), { wrapper });
    const secondHook = renderHook(() => useToggleStar(), { wrapper });
    const firstPromise = firstHook.result.current.mutateAsync({ id: "art-1", starred: true });
    const secondPromise = secondHook.result.current.mutateAsync({ id: "art-1", starred: false });

    await act(async () => {
      secondToggle.resolve(Result.succeed(null));
      await secondPromise;
    });
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: false })]),
      );
    });
    const invalidationsAfterLatest = invalidateQueriesSpy.mock.calls.length;
    expect(invalidationsAfterLatest).toBeGreaterThan(0);

    await act(async () => {
      firstToggle.resolve(Result.succeed(null));
      await firstPromise;
    });

    expect(invalidateQueriesSpy.mock.calls.length).toBe(invalidationsAfterLatest);
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: false })]),
    );
  });

  it("applies an older star success when the newer same-id mutation fails", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const firstToggle = createDeferred<Awaited<ReturnType<typeof tauriCommands.toggleArticleStar>>>();
    const secondToggle = createDeferred<Awaited<ReturnType<typeof tauriCommands.toggleArticleStar>>>();
    vi.spyOn(tauriCommands, "toggleArticleStar")
      .mockReturnValueOnce(firstToggle.promise)
      .mockReturnValueOnce(secondToggle.promise);

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.starredArticles.byAccount("acc-1"), []);

    const firstHook = renderHook(() => useToggleStar(), { wrapper });
    const secondHook = renderHook(() => useToggleStar(), { wrapper });
    const firstPromise = firstHook.result.current.mutateAsync({ id: "art-1", starred: true });
    const secondPromise = secondHook.result.current.mutateAsync({ id: "art-1", starred: false }).catch(() => undefined);

    await act(async () => {
      secondToggle.resolve(Result.fail({ type: "UserVisible", message: "latest star failed" }));
      await secondPromise;
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalled();

    await act(async () => {
      firstToggle.resolve(Result.succeed(null));
      await firstPromise;
    });

    expect(invalidateQueriesSpy.mock.calls.length).toBeGreaterThan(0);
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_starred: true })]),
    );
  });
});

describe("useSetRead", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          mutations: { retry: false },
        },
      },
    });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
  });

  it("removes read articles from unread mode caches while preserving unfiltered search membership", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(
      queryKeys.accountArticles.byAccount("acc-1", "unread"),
      sampleArticles.filter((article) => !article.is_read),
    );
    queryClient.setQueryData(
      queryKeys.folderArticles.byFolder("folder-1", "unread"),
      sampleArticles.filter((article) => !article.is_read),
    );
    queryClient.setQueryData(
      queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread"),
      sampleArticles.filter((article) => !article.is_read),
    );
    queryClient.setQueryData(
      queryKeys.recentArticles.byAccount("acc-1", "unread"),
      sampleArticles.filter((article) => !article.is_read),
    );
    queryClient.setQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh"), [
      sampleArticles[0],
      sampleArticles[1],
    ]);

    const { result } = renderHook(() => useSetRead(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", read: true });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.folderArticles.byFolder("folder-1", "unread"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "unread"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh"))).toEqual([
        expect.objectContaining({ id: "art-1", is_read: true }),
        expect.objectContaining({ id: "art-2", is_read: true }),
      ]);
    });
  });

  it("patches a read-state change stored on a later infinite-query page", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), {
      pages: [[sampleArticles[1]], [sampleArticles[0]]],
      pageParams: [0, READER_ARTICLE_PAGE_SIZE],
    });

    const { result } = renderHook(() => useSetRead(), { wrapper });
    await result.current.mutateAsync({ id: "art-1", read: true });

    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual({
      pages: [[sampleArticles[1]], [{ ...sampleArticles[0], is_read: true }]],
      pageParams: [0, READER_ARTICLE_PAGE_SIZE],
    });
  });

  it("inserts missing read-state patches only into matching account mode caches when the account is known", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-1"), sampleFeedsForAccountOne);
    queryClient.setQueryData(queryKeys.articles.byFeed("feed-1", "all"), [sampleArticles[1]]);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), []);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"), []);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "starred"), []);

    const { result } = renderHook(() => useSetRead(), { wrapper });

    await result.current.mutateAsync({ id: "art-2", read: false });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual([
        expect.objectContaining({ id: "art-2", is_read: false }),
      ]);
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "unread"))).toEqual([
        expect.objectContaining({ id: "art-2", is_read: false }),
      ]);
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "starred"))).toEqual([
        expect.objectContaining({ id: "art-2", is_read: false, is_starred: true }),
      ]);
    });
  });

  it("marks tag article counts stale after changing article read state", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.tagArticleCounts.byAccount("acc-1"), { "tag-1": 1 });

    const { result } = renderHook(() => useSetRead(), { wrapper });

    await result.current.mutateAsync({ id: "art-1", read: true });

    expect(
      queryClient.getQueryState(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "all"))?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryState(queryKeys.tagArticleCounts.byAccount("acc-1"))?.isInvalidated).toBe(true);
  });

  it("leaves cached read state unchanged when a read mutation fails", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockRejectedValue(new Error("read failed"));

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh"), sampleArticles);

    const { result } = renderHook(() => useSetRead(), { wrapper });

    await expect(result.current.mutateAsync({ id: "art-1", read: true })).rejects.toThrow("read failed");

    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(sampleArticles);
    expect(queryClient.getQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh"))).toEqual(sampleArticles);
  });

  it("marks visible article, search, tag count, and unread count caches stale after old-unread mutations", async () => {
    vi.spyOn(tauriCommands, "markOldUnreadRead").mockResolvedValue(Result.succeed(null));

    queryClient.setQueryData(queryKeys.folderArticles.byFolder("folder-1", "unread"), sampleArticles);
    queryClient.setQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread"), sampleArticles);
    queryClient.setQueryData(queryKeys.search.byAccountAndQuery("acc-1", "fresh"), sampleArticles);
    queryClient.setQueryData(queryKeys.accountUnreadCount.byAccount("acc-1"), 2);
    queryClient.setQueryData(queryKeys.tagArticleCounts.byAccount("acc-1"), { "tag-1": 2 });

    const { result } = renderHook(() => useMarkOldUnreadRead(), { wrapper });

    await result.current.mutateAsync({
      scopeKind: "folder",
      targetId: "folder-1",
      olderThanDays: 30,
    });

    expect(queryClient.getQueryState(queryKeys.folderArticles.byFolder("folder-1", "unread"))?.isInvalidated).toBe(
      true,
    );
    expect(
      queryClient.getQueryState(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread"))?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryState(queryKeys.search.byAccountAndQuery("acc-1", "fresh"))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(queryKeys.accountUnreadCount.byAccount("acc-1"))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(queryKeys.tagArticleCounts.byAccount("acc-1"))?.isInvalidated).toBe(true);
  });

  it("does not let an older read mutation success overwrite the latest cache patch", async () => {
    const firstRead = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
    const secondRead = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
    vi.spyOn(tauriCommands, "markArticleRead")
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(secondRead.promise);

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);

    const { result } = renderHook(() => useSetRead(), { wrapper });

    const firstPromise = result.current.mutateAsync({
      id: "art-1",
      read: true,
    });
    const secondPromise = result.current.mutateAsync({
      id: "art-1",
      read: false,
    });

    await act(async () => {
      secondRead.resolve(Result.succeed(null));
      await secondPromise;
    });
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_read: false })]),
      );
    });

    await act(async () => {
      firstRead.resolve(Result.succeed(null));
      await firstPromise;
    });

    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_read: false })]),
    );
  });

  it("keeps the latest read intent across hook instances and skips stale invalidation", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const firstRead = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
    const secondRead = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
    vi.spyOn(tauriCommands, "markArticleRead")
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(secondRead.promise);

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);

    const firstHook = renderHook(() => useSetRead(), { wrapper });
    const secondHook = renderHook(() => useSetRead(), { wrapper });
    const firstPromise = firstHook.result.current.mutateAsync({ id: "art-1", read: true });
    const secondPromise = secondHook.result.current.mutateAsync({ id: "art-1", read: false });

    await act(async () => {
      secondRead.resolve(Result.succeed(null));
      await secondPromise;
    });
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "art-1", is_read: false })]),
      );
    });
    const invalidationsAfterLatest = invalidateQueriesSpy.mock.calls.length;
    expect(invalidationsAfterLatest).toBeGreaterThan(0);

    await act(async () => {
      firstRead.resolve(Result.succeed(null));
      await firstPromise;
    });

    expect(invalidateQueriesSpy.mock.calls.length).toBe(invalidationsAfterLatest);
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_read: false })]),
    );
  });

  it("applies an older read success when the newer same-id mutation fails", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const firstRead = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
    const secondRead = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
    vi.spyOn(tauriCommands, "markArticleRead")
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(secondRead.promise);

    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);

    const firstHook = renderHook(() => useSetRead(), { wrapper });
    const secondHook = renderHook(() => useSetRead(), { wrapper });
    const firstPromise = firstHook.result.current.mutateAsync({ id: "art-1", read: true });
    const secondPromise = secondHook.result.current.mutateAsync({ id: "art-1", read: false }).catch(() => undefined);

    await act(async () => {
      secondRead.resolve(Result.fail({ type: "UserVisible", message: "latest read failed" }));
      await secondPromise;
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalled();

    await act(async () => {
      firstRead.resolve(Result.succeed(null));
      await firstPromise;
    });

    expect(invalidateQueriesSpy.mock.calls.length).toBeGreaterThan(0);
    expect(queryClient.getQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_read: true })]),
    );
  });
});

describe("useSetRead read-state diagnostics", () => {
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          mutations: { retry: false },
        },
      },
    });
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not record any diagnostics for a manual mark-read without a diagnostics field", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));
    const settledSpy = vi.spyOn(readStateDiagnostics, "recordAutoMarkSettled");
    const pendingSlowSpy = vi.spyOn(readStateDiagnostics, "recordAutoMarkPendingSlow");

    const { result } = renderHook(() => useSetRead(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ id: "art-1", read: true });
    });

    expect(settledSpy).not.toHaveBeenCalled();
    expect(pendingSlowSpy).not.toHaveBeenCalled();
    expect(tauriCommands.markArticleRead).toHaveBeenCalledWith("art-1", true);
  });

  it("records a successful settled event with the caller's request id, generation, and stale-owner flag", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));
    const settledSpy = vi.spyOn(readStateDiagnostics, "recordAutoMarkSettled");

    const { result } = renderHook(() => useSetRead(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        id: "art-1",
        read: true,
        diagnostics: { requestId: "req-success", generation: 3, isStaleOwner: () => false },
      });
    });

    expect(settledSpy).toHaveBeenCalledWith("req-success", 3, "success", expect.any(Number), undefined, false);
    expect(tauriCommands.markArticleRead).toHaveBeenCalledWith("art-1", true, {
      requestId: "req-success",
      source: "auto",
    });
  });

  it("records a failed settled event classified from the AppError type, with stale_owner true when superseded", async () => {
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(
      Result.fail({ type: "Retryable", message: "network blip" }),
    );
    const settledSpy = vi.spyOn(readStateDiagnostics, "recordAutoMarkSettled");

    const { result } = renderHook(() => useSetRead(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({
          id: "art-1",
          read: true,
          diagnostics: { requestId: "req-failure", generation: 5, isStaleOwner: () => true },
        })
        .catch(() => undefined);
    });

    expect(settledSpy).toHaveBeenCalledWith("req-failure", 5, "failure", expect.any(Number), "retryable", true);
  });

  it("records exactly one pending_slow event when the mutation is unanswered past the threshold, then clears it on settle", async () => {
    const deferred = createDeferred<ReturnType<typeof Result.succeed<null>>>();
    vi.spyOn(tauriCommands, "markArticleRead").mockReturnValue(deferred.promise);
    const pendingSlowSpy = vi.spyOn(readStateDiagnostics, "recordAutoMarkPendingSlow");
    const settledSpy = vi.spyOn(readStateDiagnostics, "recordAutoMarkSettled");

    const { result } = renderHook(() => useSetRead(), { wrapper });
    const pending = result.current.mutateAsync({
      id: "art-1",
      read: true,
      diagnostics: { requestId: "req-slow", generation: 1, isStaleOwner: () => false },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(READ_STATE_PENDING_SLOW_THRESHOLD_MS);
    });
    expect(pendingSlowSpy).toHaveBeenCalledTimes(1);
    expect(pendingSlowSpy).toHaveBeenCalledWith("req-slow", 1, expect.any(Number));

    await act(async () => {
      deferred.resolve(Result.succeed(null));
      await pending;
    });
    expect(settledSpy).toHaveBeenCalledTimes(1);

    // No further pending_slow events fire after settling.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(READ_STATE_PENDING_SLOW_THRESHOLD_MS);
    });
    expect(pendingSlowSpy).toHaveBeenCalledTimes(1);
  });
});

describe("useMarkFolderRead / useMarkFeedRead", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          mutations: { retry: false },
        },
      },
    });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
  });

  it("patches cached article read state synchronously from returned folder article ids", async () => {
    setupTauriMocks((cmd) => (cmd === "mark_folder_read" ? ["art-1"] : undefined));

    queryClient.setQueryData(queryKeys.folderArticles.byFolder("folder-1", "all"), sampleArticles);
    queryClient.setQueryData(
      queryKeys.folderArticles.byFolder("folder-1", "unread"),
      sampleArticles.filter((article) => !article.is_read),
    );

    const { result } = renderHook(() => useMarkFolderRead(), { wrapper });

    await result.current.mutateAsync("folder-1");

    expect(queryClient.getQueryData(queryKeys.folderArticles.byFolder("folder-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_read: true })]),
    );
    expect(queryClient.getQueryData(queryKeys.folderArticles.byFolder("folder-1", "unread"))).toEqual([]);
  });

  it("patches cached article read state synchronously from returned feed article ids", async () => {
    setupTauriMocks((cmd) => (cmd === "mark_feed_read" ? ["art-1"] : undefined));

    queryClient.setQueryData(queryKeys.articles.byFeed("feed-1", "all"), sampleArticles);

    const { result } = renderHook(() => useMarkFeedRead(), { wrapper });

    await result.current.mutateAsync("feed-1");

    expect(queryClient.getQueryData(queryKeys.articles.byFeed("feed-1", "all"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "art-1", is_read: true })]),
    );
  });

  it("retains bulk-marked articles in the unread view so rows stay visible with cleared dots", async () => {
    setupTauriMocks((cmd) => (cmd === "mark_folder_read" ? ["art-1"] : undefined));
    useUiStore.setState({ ...useUiStore.getInitialState(), viewMode: "unread" });

    const { result } = renderHook(() => useMarkFolderRead(), { wrapper });

    await result.current.mutateAsync("folder-1");

    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("does not retain bulk-marked articles outside the unread view", async () => {
    setupTauriMocks((cmd) => (cmd === "mark_folder_read" ? ["art-1"] : undefined));
    useUiStore.setState({ ...useUiStore.getInitialState(), viewMode: "all" });

    const { result } = renderHook(() => useMarkFolderRead(), { wrapper });

    await result.current.mutateAsync("folder-1");

    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set());
  });

  it("leaves cached read state unchanged when the folder mutation fails", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "mark_folder_read") {
        throw new Error("mark folder read failed");
      }
      return undefined;
    });

    queryClient.setQueryData(queryKeys.folderArticles.byFolder("folder-1", "all"), sampleArticles);

    const { result } = renderHook(() => useMarkFolderRead(), { wrapper });

    await expect(result.current.mutateAsync("folder-1")).rejects.toThrow("mark folder read failed");

    expect(queryClient.getQueryData(queryKeys.folderArticles.byFolder("folder-1", "all"))).toEqual(sampleArticles);
  });
});

describe("useMarkFeedTagRead", () => {
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          mutations: { retry: false },
        },
      },
    });
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("retains bulk-marked articles in the unread view even when the selection has a feed-tag filter", async () => {
    setupTauriMocks((cmd) => (cmd === "mark_feed_tag_read" ? ["art-1"] : undefined));
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selection: { type: "all", feedTagIds: ["work"] },
      viewMode: "unread",
    });

    const { result } = renderHook(() => useMarkFeedTagRead(), { wrapper });

    await result.current.mutateAsync({ accountId: "acc-1", tagId: "work" });

    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("does not retain bulk-marked articles outside the unread view", async () => {
    setupTauriMocks((cmd) => (cmd === "mark_feed_tag_read" ? ["art-1"] : undefined));
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selection: { type: "all", feedTagIds: ["work"] },
      viewMode: "all",
    });

    const { result } = renderHook(() => useMarkFeedTagRead(), { wrapper });

    await result.current.mutateAsync({ accountId: "acc-1", tagId: "work" });

    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set());
  });

  it("shows a localized error toast when marking a feed tag as read fails", async () => {
    const showToastMock = vi.fn();
    useUiStore.setState({ showToast: showToastMock });
    setupTauriMocks((cmd) => {
      if (cmd === "mark_feed_tag_read") {
        throw new Error("mark feed tag read failed");
      }
      return undefined;
    });

    const { result } = renderHook(() => useMarkFeedTagRead(), { wrapper });

    await expect(result.current.mutateAsync({ accountId: "acc-1", tagId: "work" })).rejects.toThrow(
      "mark feed tag read failed",
    );

    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("mark feed tag read failed"),
        severity: "error",
        persistent: true,
      }),
    );
  });
});

describe("recent article history mutations", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          mutations: { retry: false },
        },
      },
    });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
    setupTauriMocks();
  });

  afterEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("invalidates recent articles only after recording an article view", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useRecordArticleView(), { wrapper });

    await result.current.mutateAsync({
      accountId: "acc-1",
      articleId: "art-1",
    });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.articles.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.accountArticles.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.accountUnreadCount.root,
    });
  });

  it("invalidates recent articles when the recorded article is absent from a partial account cache", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

    queryClient.setQueryData(queryKeys.accounts.root, [{ id: "acc-1" }]);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), [sampleArticles[1]]);

    const { result } = renderHook(() => useRecordArticleView(), { wrapper });

    await result.current.mutateAsync({
      accountId: "acc-1",
      articleId: sampleArticles[0].id,
    });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.root,
    });
  });

  it("treats blank article view ids as no-op success without invalidating recent articles", async () => {
    const recordArticleViewSpy = vi.spyOn(tauriCommands, "recordArticleView");
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useRecordArticleView(), { wrapper });

    await expect(
      result.current.mutateAsync({
        accountId: "   ",
        articleId: "art-1",
      }),
    ).resolves.toBeNull();
    await expect(
      result.current.mutateAsync({
        accountId: "acc-1",
        articleId: "\n\t",
      }),
    ).resolves.toBeNull();

    expect(recordArticleViewSpy).not.toHaveBeenCalled();
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.root,
    });
  });

  it("invalidates recent articles only after clearing article view history", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useClearArticleViewHistory(), {
      wrapper,
    });

    await result.current.mutateAsync("acc-1");

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.byAccount("acc-1", "all"),
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.byAccount("acc-1", "unread"),
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.byAccount("acc-1", "starred"),
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.articles.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.accountArticles.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.accountUnreadCount.root,
    });
  });

  it("does not invalidate recent articles when record resolves after the account is deleted", async () => {
    const recordDeferred = createDeferred<Awaited<ReturnType<typeof tauriCommands.recordArticleView>>>();
    vi.spyOn(tauriCommands, "recordArticleView").mockReturnValue(recordDeferred.promise);
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const article = sampleArticles[0];

    queryClient.setQueryData(queryKeys.accounts.root, [{ id: "acc-1" }]);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), [article]);

    const { result } = renderHook(() => useRecordArticleView(), { wrapper });
    const mutationPromise = result.current.mutateAsync({
      accountId: "acc-1",
      articleId: article.id,
    });

    queryClient.setQueryData(queryKeys.accounts.root, []);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), []);
    recordDeferred.resolve(Result.succeed(null));

    await mutationPromise;

    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.recentArticles.root,
    });
  });

  it("clears cached recent articles only for the requested account", async () => {
    const otherAccountArticles = [sampleArticles[1]];
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("acc-1", "all"), [sampleArticles[0]]);
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("acc-2", "all"), otherAccountArticles);

    const { result } = renderHook(() => useClearArticleViewHistory(), {
      wrapper,
    });

    await result.current.mutateAsync("acc-1");

    expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "all"))).toEqual([]);
    expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-2", "all"))).toEqual(otherAccountArticles);
  });

  it("restores cached recent articles and shows a toast when clearing history fails", async () => {
    const showToastMock = vi.fn();
    useUiStore.setState({ showToast: showToastMock });

    const previousRecentArticles = {
      all: [sampleArticles[0]],
      unread: [sampleArticles[1]],
      starred: [sampleArticles[2]],
    };
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("acc-1", "all"), previousRecentArticles.all);
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("acc-1", "unread"), previousRecentArticles.unread);
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("acc-1", "starred"), previousRecentArticles.starred);

    const clearHistoryDeferred = createDeferred<Awaited<ReturnType<typeof tauriCommands.clearArticleViewHistory>>>();
    vi.spyOn(tauriCommands, "clearArticleViewHistory").mockReturnValue(clearHistoryDeferred.promise);
    const clearHistoryError: AppError = { type: "UserVisible", message: "clear failed" };

    const { result } = renderHook(() => useClearArticleViewHistory(), {
      wrapper,
    });
    let mutationPromise: Promise<unknown> | undefined;

    act(() => {
      mutationPromise = result.current.mutateAsync("acc-1").catch(() => undefined);
    });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "all"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "unread"))).toEqual([]);
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "starred"))).toEqual([]);
    });

    await act(async () => {
      clearHistoryDeferred.resolve(Result.fail(clearHistoryError));
      await mutationPromise;
    });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "all"))).toEqual(
        previousRecentArticles.all,
      );
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "unread"))).toEqual(
        previousRecentArticles.unread,
      );
      expect(queryClient.getQueryData(queryKeys.recentArticles.byAccount("acc-1", "starred"))).toEqual(
        previousRecentArticles.starred,
      );
      expect(showToastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Failed to clear recently viewed history: clear failed",
          severity: "error",
        }),
      );
    });
  });

  it("does not restore an older snapshot over a newer recent article cache update", async () => {
    const queryKey = queryKeys.recentArticles.byAccount("acc-1", "all");
    const previousRecentArticles = [sampleArticles[0]];
    const newerRecentArticles = [sampleArticles[1]];
    queryClient.setQueryData(queryKey, previousRecentArticles);

    const clearHistoryDeferred = createDeferred<Awaited<ReturnType<typeof tauriCommands.clearArticleViewHistory>>>();
    vi.spyOn(tauriCommands, "clearArticleViewHistory").mockReturnValue(clearHistoryDeferred.promise);

    const { result } = renderHook(() => useClearArticleViewHistory(), {
      wrapper,
    });
    let mutationPromise: Promise<unknown> | undefined;

    act(() => {
      mutationPromise = result.current.mutateAsync("acc-1").catch(() => undefined);
    });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKey)).toEqual([]);
    });
    queryClient.setQueryData(queryKey, newerRecentArticles);

    await act(async () => {
      clearHistoryDeferred.resolve(Result.fail({ type: "UserVisible", message: "clear failed" }));
      await mutationPromise;
    });

    expect(queryClient.getQueryData(queryKey)).toEqual(newerRecentArticles);
  });

  it("does not let an overlapping clear rollback erase a newer failed-clear rollback", async () => {
    const queryKey = queryKeys.recentArticles.byAccount("acc-1", "all");
    const previousRecentArticles = [sampleArticles[0]];
    queryClient.setQueryData(queryKey, previousRecentArticles);

    const firstClearHistoryDeferred =
      createDeferred<Awaited<ReturnType<typeof tauriCommands.clearArticleViewHistory>>>();
    const secondClearHistoryDeferred =
      createDeferred<Awaited<ReturnType<typeof tauriCommands.clearArticleViewHistory>>>();
    vi.spyOn(tauriCommands, "clearArticleViewHistory")
      .mockReturnValueOnce(firstClearHistoryDeferred.promise)
      .mockReturnValueOnce(secondClearHistoryDeferred.promise);

    const { result } = renderHook(() => useClearArticleViewHistory(), {
      wrapper,
    });
    let firstMutationPromise: Promise<unknown> | undefined;
    let secondMutationPromise: Promise<unknown> | undefined;

    act(() => {
      firstMutationPromise = result.current.mutateAsync("acc-1").catch(() => undefined);
    });
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKey)).toEqual([]);
    });

    act(() => {
      secondMutationPromise = result.current.mutateAsync("acc-1").catch(() => undefined);
    });
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKey)).toEqual([]);
    });

    await act(async () => {
      firstClearHistoryDeferred.resolve(Result.fail({ type: "UserVisible", message: "first clear failed" }));
      await firstMutationPromise;
      secondClearHistoryDeferred.resolve(Result.fail({ type: "UserVisible", message: "second clear failed" }));
      await secondMutationPromise;
    });

    expect(queryClient.getQueryData(queryKey)).toEqual(previousRecentArticles);
  });

  it("keeps clear history successful when recent article invalidation rejects", async () => {
    vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(new Error("invalidation failed"));

    const { result } = renderHook(() => useClearArticleViewHistory(), {
      wrapper,
    });

    await expect(result.current.mutateAsync("acc-1")).resolves.toBe(1);
  });
});
