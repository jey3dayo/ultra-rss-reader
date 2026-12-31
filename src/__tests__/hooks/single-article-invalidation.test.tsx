import { Result } from "@praha/byethrow";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleArticles } from "@tests/helpers/fixtures";
import { expect, it, vi } from "vite-plus/test";
import * as tauriCommands from "@/api/tauri-commands";
import { useArticleCommands } from "@/components/reader/hooks/article/use-article-commands";
import { useAccountUnreadCount } from "@/hooks/use-account-unread-count";
import {
  flattenArticleQueryData,
  READER_ARTICLE_PAGE_SIZE,
  useAccountStarredCount,
  useArticle,
  useArticles,
  useSetRead,
  useToggleStar,
} from "@/hooks/use-articles";
import {
  collectRetainedArticlesFromSources,
  mergeResolvedArticlesWithRetained,
} from "@/lib/articles/article-list-filtering";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

const article = { ...sampleArticles[0], is_read: false, is_starred: true };
const detail = { ...article, content_sanitized: "<p>Full article body</p>" };
const listItem = { ...article, content_sanitized: "" };

it.each(["unread", "starred"] as const)(
  "updates cached detail and replenishes the %s page and count after a single change",
  async (mode) => {
    const page = [
      listItem,
      ...Array.from({ length: READER_ARTICLE_PAGE_SIZE - 1 }, (_, i) => ({
        ...listItem,
        id: `article-${i}`,
      })),
    ];
    const replacement = { ...listItem, id: "next-page-article" };
    const updated = mode === "unread" ? { ...detail, is_read: true } : { ...detail, is_starred: false };
    const list = vi
      .spyOn(tauriCommands, mode === "unread" ? "listArticles" : "listFeedStarredArticles")
      .mockResolvedValueOnce(Result.succeed(page))
      .mockResolvedValue(Result.succeed([...page.slice(1), replacement]));
    const count = vi
      .spyOn(tauriCommands, mode === "unread" ? "countAccountUnreadArticles" : "countAccountStarredArticles")
      .mockResolvedValueOnce(Result.succeed(51))
      .mockResolvedValue(Result.succeed(50));
    const getArticle = vi
      .spyOn(tauriCommands, "getArticle")
      .mockResolvedValueOnce(Result.succeed(detail))
      .mockResolvedValue(Result.succeed(updated));
    vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));
    vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));

    const { queryClient, wrapper } = createQueryWrapper();
    const previousUi = useUiStore.getState();
    useUiStore.setState({ viewMode: mode, retainedArticleIds: new Set() });

    try {
      const { result } = renderHook(
        () => {
          const detailQuery = useArticle(article.id);
          const pageQuery = useArticles(article.feed_id, { mode });
          const unreadCount = useAccountUnreadCount("account", mode === "unread");
          const starredCount = useAccountStarredCount(mode === "starred" ? "account" : null);
          const commands = useArticleCommands(detailQuery.data ?? null);
          return { detailQuery, pageQuery, count: mode === "unread" ? unreadCount : starredCount, commands };
        },
        { wrapper },
      );
      const allFeedKey = queryKeys.articles.byFeed(article.feed_id, "all");
      const otherDetailKey = queryKeys.articles.byId(replacement.id);
      const otherDetail = { ...replacement, content_sanitized: "<p>Cached article body</p>" };
      const inactiveLists = [
        allFeedKey,
        queryKeys.accountArticles.byAccount("account", mode),
        queryKeys.folderArticles.byFolder("folder", mode),
        queryKeys.starredArticles.byAccount("account"),
        queryKeys.articlesByTag.byTagAndAccount("tag", "account", mode),
        queryKeys.recentArticles.byAccount("account", mode),
        queryKeys.search.byAccountAndQuery("account", "article"),
      ];
      for (const key of inactiveLists) {
        queryClient.setQueryData(key, [listItem]);
      }
      queryClient.setQueryData(otherDetailKey, otherDetail);
      const detailError = new Error("Detail refresh failed");
      await queryClient.invalidateQueries({ queryKey: otherDetailKey, refetchType: "none" });
      await expect(
        queryClient.fetchQuery({ queryKey: otherDetailKey, queryFn: () => Promise.reject(detailError) }),
      ).rejects.toBe(detailError);
      const summariesKey = queryKeys.feedArticleSummaries.byAccount("account");
      const feedsKey = queryKeys.feeds.byAccount("account");
      const tagCountsKey = queryKeys.tagArticleCounts.byAccount("account");
      queryClient.setQueryData(summariesKey, []);
      queryClient.setQueryData(feedsKey, []);
      queryClient.setQueryData(tagCountsKey, { tag: 1 });

      await waitFor(() => {
        expect(result.current.detailQuery.data).toEqual(detail);
        expect(result.current.pageQuery.data).toEqual(page);
        expect(result.current.count.data).toBe(51);
      });

      act(() => {
        if (mode === "unread") {
          result.current.commands.setRead(true);
        } else {
          result.current.commands.setStarred(false);
        }
      });

      await waitFor(() => {
        expect(result.current.pageQuery.data).toContainEqual(replacement);
        expect(result.current.count.data).toBe(50);
        expect(useUiStore.getState().retainedArticleIds.has(article.id)).toBe(true);
      });
      expect(result.current.detailQuery.data).toEqual(updated);
      expect(result.current.pageQuery.hasNextPage).toBe(true);
      const { retainedArticleIds } = useUiStore.getState();
      const retainedArticles = collectRetainedArticlesFromSources({
        retainedArticleIds,
        sources: [flattenArticleQueryData(queryClient.getQueryData(allFeedKey))],
      });
      expect(
        mergeResolvedArticlesWithRetained({
          resolvedPrimarySourceArticles: result.current.pageQuery.data,
          retainedArticlesSnapshot: { contextKey: mode, articles: retainedArticles },
          retainedArticleIds,
          contextKey: mode,
        }),
      ).toContainEqual({ ...updated, content_sanitized: "" });
      for (const key of [...inactiveLists, summariesKey]) {
        expect(queryClient.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
      }
      expect(queryClient.getQueryState(feedsKey)?.isInvalidated).toBe(mode === "unread");
      expect(queryClient.getQueryState(tagCountsKey)?.isInvalidated).toBe(mode === "unread");
      expect(queryClient.getQueryState(otherDetailKey)).toMatchObject({
        data: otherDetail,
        status: "error",
        error: detailError,
        isInvalidated: true,
      });
      expect(list).toHaveBeenCalledTimes(2);
      expect(count).toHaveBeenCalledTimes(2);
      expect(getArticle).toHaveBeenCalledTimes(1);
    } finally {
      useUiStore.setState(previousUi);
    }
  },
);

it("leaves an uncached detail for the first full article fetch", async () => {
  vi.spyOn(tauriCommands, "markArticleRead").mockResolvedValue(Result.succeed(null));
  const { queryClient, wrapper } = createQueryWrapper();
  const detailKey = queryKeys.articles.byId(article.id);
  queryClient.setQueryData(queryKeys.articles.byFeed(article.feed_id, "all"), [listItem]);
  const { result } = renderHook(() => useSetRead(), { wrapper });

  await act(() => result.current.mutateAsync({ id: article.id, read: true }));

  expect(queryClient.getQueryData(detailKey)).toBeUndefined();
});

it.each(["initial", "background"])("restarts the %s detail fetch that began before starring", async (phase) => {
  const staleFetch = createDeferred<Awaited<ReturnType<typeof tauriCommands.getArticle>>>();
  const beforeStar = { ...detail, is_starred: false };
  const getArticle = vi.spyOn(tauriCommands, "getArticle").mockResolvedValue(Result.succeed(detail));
  if (phase === "background") {
    getArticle.mockResolvedValueOnce(Result.succeed(beforeStar));
  }
  getArticle.mockReturnValueOnce(staleFetch.promise);
  vi.spyOn(tauriCommands, "toggleArticleStar").mockResolvedValue(Result.succeed(null));
  const { wrapper } = createQueryWrapper();
  const { result } = renderHook(() => ({ article: useArticle(article.id), star: useToggleStar() }), { wrapper });
  if (phase === "background") {
    await waitFor(() => expect(result.current.article.data).toEqual(beforeStar));
    act(() => {
      void result.current.article.refetch();
    });
  }
  await waitFor(() => expect(getArticle).toHaveBeenCalledTimes(phase === "background" ? 2 : 1));

  await act(async () => {
    await result.current.star.mutateAsync({ id: article.id, starred: true });
    staleFetch.resolve(Result.succeed(beforeStar));
  });

  await waitFor(() => expect(result.current.article.data).toEqual(detail));
  expect(getArticle).toHaveBeenCalledTimes(phase === "background" ? 3 : 2);
});

it("reconciles detail after the latest read request fails and an earlier success is applied", async () => {
  const first = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
  const second = createDeferred<Awaited<ReturnType<typeof tauriCommands.markArticleRead>>>();
  const markRead = vi
    .spyOn(tauriCommands, "markArticleRead")
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const readDetail = { ...detail, is_read: true };
  const getArticle = vi
    .spyOn(tauriCommands, "getArticle")
    .mockResolvedValueOnce(Result.succeed(detail))
    .mockResolvedValue(Result.succeed(readDetail));
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.articles.byFeed(article.feed_id, "all"), [listItem]);
  const { result } = renderHook(() => ({ article: useArticle(article.id), read: useSetRead() }), { wrapper });
  await waitFor(() => expect(result.current.article.data).toEqual(detail));

  await act(async () => {
    const pendingRead = result.current.read.mutateAsync({ id: article.id, read: true });
    const pendingUnread = result.current.read.mutateAsync({ id: article.id, read: false });
    const rejectedUnread = expect(pendingUnread).rejects.toMatchObject({ message: "unread failed" });

    await vi.waitFor(() => expect(markRead).toHaveBeenCalledTimes(2));
    first.resolve(Result.succeed(null));
    await pendingRead;
    expect(queryClient.getQueryData(queryKeys.articles.byId(article.id))).toEqual(detail);
    second.resolve(Result.fail({ type: "UserVisible", message: "unread failed" }));
    await rejectedUnread;
  });

  await waitFor(() => expect(result.current.article.data).toEqual(readDetail));
  expect(getArticle).toHaveBeenCalledTimes(2);
});
