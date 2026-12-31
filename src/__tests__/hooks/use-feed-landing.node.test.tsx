import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppError } from "@/api/tauri-commands";
import * as tauriCommands from "@/api/tauri-commands";
import { createInfiniteArticleQueryData } from "@/hooks/article-cache-projection";
import { useArticles } from "@/hooks/use-articles";
import { useFeedLanding } from "@/hooks/use-feed-landing";
import { queryKeys } from "@/lib/query/query-invalidation";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

function listAccountFeedsWithLandingMode(accountId: string | undefined) {
  const feeds: (typeof sampleFeeds)[number][] = [];

  for (const feed of sampleFeeds) {
    if (feed.account_id !== accountId) {
      continue;
    }

    feeds.push(feed.id === "feed-1" ? { ...feed, reader_mode: "on", web_preview_mode: "on" } : feed);
  }

  return feeds;
}

function listFeedArticlesWithFirstArticleUrl(feedId: string | undefined, url: string | null) {
  const articles: (typeof sampleArticles)[number][] = [];

  for (const article of sampleArticles) {
    if (article.feed_id !== feedId) {
      continue;
    }

    articles.push(article.id === "art-1" ? { ...article, url } : article);
  }

  return articles;
}

function listSampleFeedsByAccountId(accountId: string | undefined) {
  return sampleFeeds.filter((feed) => feed.account_id === accountId);
}

function listSampleArticlesByFeedId(feedId: string | undefined) {
  return sampleArticles.filter((article) => article.feed_id === feedId);
}

function listSampleArticlesByFeedIdAndStarred({
  feedId,
  starredOnly,
}: {
  feedId: string | undefined;
  starredOnly: boolean | undefined;
}) {
  const articles: (typeof sampleArticles)[number][] = [];

  for (const article of sampleArticles) {
    if (article.feed_id !== feedId || (starredOnly && !article.is_starred)) {
      continue;
    }

    articles.push(article);
  }

  return articles;
}

function listReadFeedArticles(feedId: string | undefined) {
  const articles: (typeof sampleArticles)[number][] = [];

  for (const article of sampleArticles) {
    if (article.feed_id === feedId) {
      articles.push({ ...article, is_read: true });
    }
  }

  return articles;
}

describe("useFeedLanding", () => {
  beforeEach(() => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
    });
    usePreferencesStore.setState({
      prefs: {
        reader_mode_default: "true",
        web_preview_mode_default: "false",
        reading_sort: "newest_first",
      },
      loaded: true,
    });
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        default:
          return undefined;
      }
    });
  });

  it("lands on the first visible article in reader mode for normal feeds", async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useFeedLanding(), { wrapper });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-1",
      });
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });
    expect(queryClient.getQueryData(queryKeys.articles.byFeed("feed-1", "all"))).toEqual(
      createInfiniteArticleQueryData(listSampleArticlesByFeedId("feed-1")),
    );
  });

  it("keeps the feed selected when an in-flight article list returns only read articles", async () => {
    const page = createDeferred<typeof sampleArticles>();
    setupTauriMocks((cmd, args) => {
      if (cmd === "list_articles") {
        return page.promise;
      }
      return cmd === "list_feeds" ? listSampleFeedsByAccountId(args.accountId) : undefined;
    });
    const { queryClient, wrapper } = createQueryWrapper();
    queryClient.setQueryData(queryKeys.feeds.byAccount("acc-1"), listSampleFeedsByAccountId("acc-1"));
    const { result } = renderHook(
      () => {
        useArticles("feed-1");
        return useFeedLanding();
      },
      { wrapper },
    );

    await act(async () => {
      const landing = result.current("feed-1");
      page.resolve(listReadFeedArticles("feed-1"));
      expect(await landing).toEqual(Result.succeed({ type: "feed_selected", feedId: "feed-1", articleId: null }));
    });

    expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: "feed-1" });
  });

  it("returns a failure result when no account is selected", async () => {
    useUiStore.setState({ selectedAccountId: null });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    let landingResult: Awaited<ReturnType<(typeof result)["current"]>> | undefined;
    await act(async () => {
      landingResult = await result.current("feed-1");
    });

    expect(landingResult).toSatisfy(Result.isFailure);
    expect(Result.unwrapError(landingResult as NonNullable<typeof landingResult>)).toEqual({
      type: "missing_account",
    });
    expect(useUiStore.getState().selection).toEqual({ type: "all" });
  });

  it("returns a failure result when the selected feed is not available", async () => {
    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    let landingResult: Awaited<ReturnType<(typeof result)["current"]>> | undefined;
    await act(async () => {
      landingResult = await result.current("missing-feed");
    });

    expect(landingResult).toSatisfy(Result.isFailure);
    expect(Result.unwrapError(landingResult as NonNullable<typeof landingResult>)).toEqual({
      type: "feed_not_found",
      feedId: "missing-feed",
    });
    expect(useUiStore.getState().selection).toEqual({ type: "all" });
  });

  it("returns a failure result when landing cannot fetch feeds", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_feeds":
          throw new Error("temporary feed list failure");
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    let landingResult: Awaited<ReturnType<(typeof result)["current"]>> | undefined;
    await act(async () => {
      landingResult = await result.current("feed-1");
    });

    expect(landingResult).toSatisfy(Result.isFailure);
    expect(Result.unwrapError(landingResult as NonNullable<typeof landingResult>)).toEqual({
      type: "landing_fetch_failed",
      feedId: "feed-1",
      message: "[feeds:acc-1] temporary feed list failure",
    });
    expect(useUiStore.getState().selection).toEqual({ type: "all" });
  });

  it("opens browser mode for preview-enabled feeds with a landing URL", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listAccountFeedsWithLandingMode(args.accountId);
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().articleEngagement).toBe("preview");
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });
  });

  it("keeps a user-opened Web Preview session when landing on a standard feed", async () => {
    useUiStore.setState({ webPreviewSessionMode: "forced-on" });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
      expect(useUiStore.getState().webPreviewSessionMode).toBe("forced-on");
    });
  });

  it("keeps a user-closed Web Preview session in reader mode for preview-enabled feeds", async () => {
    useUiStore.setState({ webPreviewSessionMode: "forced-off" });
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listAccountFeedsWithLandingMode(args.accountId);
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(useUiStore.getState().webPreviewSessionMode).toBe("forced-off");
    });
  });

  it("keeps reader mode for preview-enabled feeds when the landing article has no URL", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listAccountFeedsWithLandingMode(args.accountId);
        case "list_articles":
          return listFeedArticlesWithFirstArticleUrl(args.feedId, null);
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });
  });

  it("stops at feed selection when the landing list is empty", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          return listReadFeedArticles(args.feedId);
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-1",
      });
      expect(useUiStore.getState().selectedArticleId).toBeNull();
      expect(useUiStore.getState().contentMode).toBe("empty");
    });
  });

  it("preserves starred context and lands on a starred feed article", async () => {
    useUiStore.setState({
      selection: { type: "smart", kind: "starred" },
      viewMode: "all",
    });
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          return listSampleArticlesByFeedIdAndStarred({
            feedId: args.feedId,
            starredOnly: args.starredOnly,
          });
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-1",
      });
      expect(useUiStore.getState().viewMode).toBe("starred");
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
    });
  });

  it.each([
    { shape: "array", data: listSampleArticlesByFeedId("feed-1") },
    { shape: "infinite", data: createInfiniteArticleQueryData(listSampleArticlesByFeedId("feed-1")) },
  ])("falls back to the $shape cache when landing fetch fails", async ({ data }) => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          throw new Error("temporary list failure");
        default:
          return undefined;
      }
    });

    const { queryClient, wrapper } = createQueryWrapper();
    queryClient.setQueryData(queryKeys.articles.byFeed("feed-1", "all"), data);

    const { result } = renderHook(() => useFeedLanding(), { wrapper });

    await act(async () => {
      await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-1",
      });
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });
  });

  it("rolls back the previous selection and browser state when landing fetch fails without cached articles", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          throw new Error("temporary list failure");
        default:
          return undefined;
      }
    });
    useUiStore.setState({
      selection: { type: "smart", kind: "unread" },
      selectedArticleId: "art-previous",
      browserUrl: "https://example.com/open",
      contentMode: "browser",
      focusedPane: "content",
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    let landingResult: Awaited<ReturnType<(typeof result)["current"]>> | undefined;
    await act(async () => {
      landingResult = await result.current("feed-1");
    });

    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "smart",
        kind: "unread",
      });
      expect(useUiStore.getState().selectedArticleId).toBe("art-previous");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/open");
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().focusedPane).toBe("content");
    });
    expect(landingResult).toSatisfy(Result.isFailure);
    expect(Result.unwrapError(landingResult as NonNullable<typeof landingResult>)).toEqual({
      type: "landing_fetch_failed",
      feedId: "feed-1",
      message: "temporary list failure",
    });
  });

  it("does not let an older failed landing restore over the latest feed landing", async () => {
    const firstArticles = createDeferred<typeof sampleArticles>();
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            ...listSampleFeedsByAccountId(args.accountId),
            { ...sampleFeeds[0], id: "feed-next", title: "Next Feed" },
          ];
        case "list_articles":
          if (args.feedId === "feed-1") {
            return firstArticles.promise;
          }
          return [{ ...sampleArticles[0], id: "art-next", feed_id: "feed-next" }];
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    let firstResult: Awaited<ReturnType<(typeof result)["current"]>> | undefined;
    const firstPromise = result.current("feed-1").then((value) => {
      firstResult = value;
    });
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-1",
      });
    });

    await act(async () => {
      await result.current("feed-next");
    });
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-next",
      });
      expect(useUiStore.getState().selectedArticleId).toBe("art-next");
    });

    firstArticles.reject(new Error("stale list failure"));
    await firstPromise;

    expect(firstResult).toSatisfy(Result.isFailure);
    expect(useUiStore.getState().selection).toEqual({
      type: "feed",
      feedId: "feed-next",
    });
    expect(useUiStore.getState().selectedArticleId).toBe("art-next");
  });

  it("does not let an older successful landing select or open browser over the latest feed landing", async () => {
    const firstArticles = createDeferred<typeof sampleArticles>();
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            { ...sampleFeeds[0], reader_mode: "on", web_preview_mode: "on" },
            { ...sampleFeeds[0], id: "feed-next", title: "Next Feed", reader_mode: "on", web_preview_mode: "off" },
          ];
        case "list_articles":
          if (args.feedId === "feed-1") {
            return firstArticles.promise;
          }
          return [{ ...sampleArticles[0], id: "art-next", feed_id: "feed-next", url: "https://example.com/next" }];
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    const firstPromise = result.current("feed-1");
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-1",
      });
    });

    await act(async () => {
      await result.current("feed-next");
    });
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-next",
      });
      expect(useUiStore.getState().selectedArticleId).toBe("art-next");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });

    await act(async () => {
      firstArticles.resolve([{ ...sampleArticles[0], url: "https://example.com/stale" }]);
      await firstPromise;
    });

    expect(useUiStore.getState().selection).toEqual({
      type: "feed",
      feedId: "feed-next",
    });
    expect(useUiStore.getState().selectedArticleId).toBe("art-next");
    expect(useUiStore.getState().browserUrl).toBeNull();
  });

  it("does not let an older feed list response select over the latest feed landing", async () => {
    const firstFeeds = createDeferred<typeof sampleFeeds>();
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          if (args.accountId === "acc-1") {
            return firstFeeds.promise;
          }
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          return [{ ...sampleArticles[0], id: "art-next", feed_id: args.feedId }];
        default:
          return undefined;
      }
    });

    const { result, rerender } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    const firstPromise = result.current("feed-1");
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({ type: "all" });
    });

    useUiStore.setState({ selectedAccountId: "acc-2" });
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            {
              ...sampleFeeds[0],
              account_id: args.accountId,
              id: "feed-next",
              title: "Next Feed",
            },
          ];
        case "list_articles":
          return [{ ...sampleArticles[0], id: "art-next", feed_id: args.feedId }];
        default:
          return undefined;
      }
    });
    rerender();

    await act(async () => {
      await result.current("feed-next");
    });
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-next",
      });
      expect(useUiStore.getState().selectedArticleId).toBe("art-next");
    });

    await act(async () => {
      firstFeeds.resolve(listSampleFeedsByAccountId("acc-1"));
      await firstPromise;
    });

    expect(useUiStore.getState().selection).toEqual({
      type: "feed",
      feedId: "feed-next",
    });
    expect(useUiStore.getState().selectedArticleId).toBe("art-next");
  });

  it("returns a fallback failure message when the fetch error message getter throws", async () => {
    const unsafeError = {
      type: "UserVisible",
      get message(): string {
        throw new Error("message getter failed");
      },
    } satisfies AppError;
    const listArticlesSpy = vi.spyOn(tauriCommands, "listArticles").mockResolvedValueOnce(Result.fail(unsafeError));
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    let landingResult: Awaited<ReturnType<(typeof result)["current"]>> | undefined;
    await act(async () => {
      landingResult = await result.current("feed-1");
    });

    expect(landingResult).toSatisfy(Result.isFailure);
    expect(Result.unwrapError(landingResult as NonNullable<typeof landingResult>)).toEqual({
      type: "landing_fetch_failed",
      feedId: "feed-1",
      message: "Unknown error",
    });
    listArticlesSpy.mockRestore();
  });

  it("returns a fallback failure message when the fetch error message is not a string", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          throw { message: Symbol("landing failed") };
        default:
          return undefined;
      }
    });

    const { result } = renderHook(() => useFeedLanding(), {
      wrapper: createWrapper(),
    });

    let landingResult: Awaited<ReturnType<(typeof result)["current"]>> | undefined;
    await act(async () => {
      landingResult = await result.current("feed-1");
    });

    expect(landingResult).toSatisfy(Result.isFailure);
    expect(Result.unwrapError(landingResult as NonNullable<typeof landingResult>)).toEqual({
      type: "landing_fetch_failed",
      feedId: "feed-1",
      message: "Unknown error",
    });
  });
});
