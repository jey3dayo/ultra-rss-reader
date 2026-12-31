import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleArticles, sampleTags } from "@tests/helpers/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { QUERY_CACHE_KEY_VERSION } from "@/api/schemas/runtime-contracts";
import * as tauriCommands from "@/api/tauri-commands";
import { READER_ARTICLE_PAGE_SIZE } from "@/hooks/use-articles";
import {
  resolveTagMutationInvalidationQueryKeys,
  tagQueryKeys,
  useArticlesByTag,
  useCreateTag,
  useDeleteTag,
  useRenameTag,
  useTagArticle,
  useTagArticleCounts,
  useTags,
  useUntagArticle,
} from "@/hooks/use-tags";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

const queryClients = new Set<QueryClient>();

function createTrackedQueryWrapper(options?: Parameters<typeof createQueryWrapper>[0]) {
  const queryWrapper = createQueryWrapper(options);
  queryClients.add(queryWrapper.queryClient);
  return queryWrapper;
}

afterEach(async () => {
  await Promise.all([...queryClients].map((queryClient) => queryClient.cancelQueries()));
  for (const queryClient of queryClients) {
    queryClient.clear();
  }
  queryClients.clear();
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("tag query keys", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createTrackedQueryWrapper();
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
  });

  it("keeps mutation invalidation roots aligned with hook query roots", async () => {
    vi.spyOn(tauriCommands, "listTags").mockResolvedValue(Result.succeed([]));
    vi.spyOn(tauriCommands, "getTagArticleCounts").mockResolvedValue(Result.succeed({}));
    vi.spyOn(tauriCommands, "listArticlesByTag").mockResolvedValue(Result.succeed([]));

    renderHook(() => useTags(), { wrapper });
    renderHook(() => useTagArticleCounts("acc-1"), { wrapper });
    renderHook(() => useArticlesByTag("tag-1", "acc-1"), { wrapper });

    await waitFor(() => {
      expect(queryClient.getQueryState(tagQueryKeys.tags.root)).toBeDefined();
      expect(queryClient.getQueryState(tagQueryKeys.tagArticleCounts.byAccount("acc-1"))).toBeDefined();
      expect(
        queryClient.getQueryState(tagQueryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "all")),
      ).toBeDefined();
    });

    expect(resolveTagMutationInvalidationQueryKeys("create")).toEqual([tagQueryKeys.tags.root]);
    expect(resolveTagMutationInvalidationQueryKeys("articleAssignment")).toEqual([
      tagQueryKeys.articleTags.root,
      tagQueryKeys.articlesByTag.root,
      tagQueryKeys.tagArticleCounts.root,
    ]);
    expect(resolveTagMutationInvalidationQueryKeys("metadata")).toEqual([
      tagQueryKeys.tags.root,
      tagQueryKeys.articleTags.root,
      tagQueryKeys.articlesByTag.root,
      tagQueryKeys.tagArticleCounts.root,
    ]);
  });
});

describe("useArticlesByTag", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createTrackedQueryWrapper();
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
  });

  it("keeps null tag queries disabled and calls the API when a tag id is available", async () => {
    const listArticlesByTagSpy = vi
      .spyOn(tauriCommands, "listArticlesByTag")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const initialProps: { tagId: string | null; accountId: string | null } = {
      tagId: null,
      accountId: "acc-1",
    };

    const { rerender } = renderHook(
      ({ tagId, accountId }: { tagId: string | null; accountId: string | null }) => useArticlesByTag(tagId, accountId),
      {
        initialProps,
        wrapper,
      },
    );

    expect(listArticlesByTagSpy).not.toHaveBeenCalled();

    rerender({ tagId: "tag-1", accountId: "acc-1" });

    await waitFor(() => {
      expect(listArticlesByTagSpy).toHaveBeenCalledWith("tag-1", 0, READER_ARTICLE_PAGE_SIZE, "acc-1", "all");
    });
  });

  it("keeps whitespace-only tag queries disabled", () => {
    const listArticlesByTagSpy = vi
      .spyOn(tauriCommands, "listArticlesByTag")
      .mockResolvedValue(Result.succeed(sampleArticles));

    renderHook(() => useArticlesByTag("   ", "acc-1"), { wrapper });

    expect(listArticlesByTagSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(queryKeys.articlesByTag.byTagAndAccount(null, "acc-1", "all"))?.fetchStatus).toBe(
      "idle",
    );
  });

  it("trims valid tag ids for the query key and fetches with account and mode", async () => {
    const listArticlesByTagSpy = vi
      .spyOn(tauriCommands, "listArticlesByTag")
      .mockResolvedValue(Result.succeed(sampleArticles));

    renderHook(() => useArticlesByTag(" tag-1 ", "acc-1", { mode: "unread" }), {
      wrapper,
    });

    await waitFor(() => {
      expect(listArticlesByTagSpy).toHaveBeenCalledWith("tag-1", 0, READER_ARTICLE_PAGE_SIZE, "acc-1", "unread");
    });
    expect(queryClient.getQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread"))).toEqual({
      pages: [sampleArticles],
      pageParams: [0],
    });
  });

  it("normalizes blank and whitespace account ids to the all-account article tag key", async () => {
    const listArticlesByTagSpy = vi
      .spyOn(tauriCommands, "listArticlesByTag")
      .mockResolvedValue(Result.succeed(sampleArticles));
    const initialProps: { accountId: string | null | undefined } = {
      accountId: undefined,
    };

    const { rerender } = renderHook(
      ({ accountId }: { accountId: string | null | undefined }) => useArticlesByTag("tag-1", accountId),
      {
        initialProps,
        wrapper,
      },
    );

    await waitFor(() => {
      expect(listArticlesByTagSpy).toHaveBeenCalledWith("tag-1", 0, READER_ARTICLE_PAGE_SIZE, undefined, "all");
    });

    rerender({ accountId: null });
    rerender({ accountId: " \n\t " });

    expect(queryClient.getQueryData(tagQueryKeys.articlesByTag.byTagAndAccount("tag-1", null, "all"))).toEqual({
      pages: [sampleArticles],
      pageParams: [0],
    });
    expect(
      queryClient.getQueryState([QUERY_CACHE_KEY_VERSION, "articlesByTag", "tag-1", " \n\t ", { mode: "all" }]),
    ).toBeUndefined();
    expect(listArticlesByTagSpy).toHaveBeenCalledTimes(1);
  });

  it("shows legacy cached tag articles and keeps their tag/account/mode scope", () => {
    const listArticlesByTagSpy = vi.spyOn(tauriCommands, "listArticlesByTag").mockResolvedValue(Result.succeed([]));
    const key = tagQueryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "unread");
    queryClient.setQueryDefaults(key, { staleTime: Infinity });
    queryClient.setQueryData(key, sampleArticles);

    const { result } = renderHook(() => useArticlesByTag("tag-1", "acc-1", { mode: "unread" }), { wrapper });

    expect(result.current.data).toEqual(sampleArticles);
    expect(queryClient.getQueryData(key)).toEqual({ pages: [sampleArticles], pageParams: [0] });
    expect(listArticlesByTagSpy).not.toHaveBeenCalled();
  });

  it("loads a second tag page from the accumulated article offset", async () => {
    const firstPage = Array.from({ length: READER_ARTICLE_PAGE_SIZE }, (_, index) => ({
      ...sampleArticles[0],
      id: `tag-page-one-${index}`,
    }));
    const listArticlesByTagSpy = vi
      .spyOn(tauriCommands, "listArticlesByTag")
      .mockResolvedValueOnce(Result.succeed(firstPage))
      .mockResolvedValueOnce(Result.succeed([sampleArticles[1]]));

    const { result } = renderHook(() => useArticlesByTag("tag-1", "acc-1"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(READER_ARTICLE_PAGE_SIZE));

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => {
      expect(listArticlesByTagSpy).toHaveBeenNthCalledWith(
        2,
        "tag-1",
        READER_ARTICLE_PAGE_SIZE,
        READER_ARTICLE_PAGE_SIZE,
        "acc-1",
        "all",
      );
      expect(result.current.data).toHaveLength(READER_ARTICLE_PAGE_SIZE + 1);
    });
  });
});

describe("useTagArticleCounts", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createTrackedQueryWrapper();
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
  });

  it("normalizes null and undefined to one all-account key separated from selected accounts", async () => {
    const getTagArticleCountsSpy = vi
      .spyOn(tauriCommands, "getTagArticleCounts")
      .mockResolvedValueOnce(Result.succeed({ "tag-all": 2 }))
      .mockResolvedValueOnce(Result.succeed({ "tag-acc-1": 1 }));
    const initialProps: { accountId: string | null | undefined } = {
      accountId: undefined,
    };

    const { rerender } = renderHook(
      ({ accountId }: { accountId: string | null | undefined }) => useTagArticleCounts(accountId),
      {
        initialProps,
        wrapper,
      },
    );

    await waitFor(() => {
      expect(getTagArticleCountsSpy).toHaveBeenCalledWith(undefined);
    });

    rerender({ accountId: null });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.tagArticleCounts.byAccount(null))).toEqual({
        "tag-all": 2,
      });
    });
    expect(getTagArticleCountsSpy).toHaveBeenCalledTimes(1);

    rerender({ accountId: "acc-1" });

    await waitFor(() => {
      expect(getTagArticleCountsSpy).toHaveBeenCalledWith("acc-1");
    });
    expect(queryClient.getQueryData(queryKeys.tagArticleCounts.byAccount(null))).toEqual({
      "tag-all": 2,
    });
    expect(queryClient.getQueryData(queryKeys.tagArticleCounts.byAccount("acc-1"))).toEqual({
      "tag-acc-1": 1,
    });
  });

  it("normalizes whitespace account ids to the all-account count key", async () => {
    const getTagArticleCountsSpy = vi
      .spyOn(tauriCommands, "getTagArticleCounts")
      .mockResolvedValue(Result.succeed({ "tag-all": 2 }));
    const initialProps: { accountId: string | null | undefined } = {
      accountId: undefined,
    };

    const { rerender } = renderHook(
      ({ accountId }: { accountId: string | null | undefined }) => useTagArticleCounts(accountId),
      {
        initialProps,
        wrapper,
      },
    );

    await waitFor(() => {
      expect(getTagArticleCountsSpy).toHaveBeenCalledWith(undefined);
    });

    rerender({ accountId: " \n\t " });

    expect(queryClient.getQueryData(tagQueryKeys.tagArticleCounts.byAccount(null))).toEqual({
      "tag-all": 2,
    });
    expect(queryClient.getQueryState([QUERY_CACHE_KEY_VERSION, "tagArticleCounts", " \n\t "])).toBeUndefined();
    expect(getTagArticleCountsSpy).toHaveBeenCalledTimes(1);
  });
});

describe("article tag mutations", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    const queryWrapper = createTrackedQueryWrapper({
      queryClientConfig: {
        defaultOptions: {
          mutations: { retry: false },
        },
      },
    });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    vi.restoreAllMocks();
    useUiStore.setState({ selection: { type: "all" } });
  });

  it("invalidates the tag list after creating a tag without changing article count caches", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    vi.spyOn(tauriCommands, "createTag").mockResolvedValue(
      Result.succeed({
        id: "tag-new",
        name: "Review",
        color: null,
      }),
    );

    const { result } = renderHook(() => useCreateTag(), { wrapper });

    await result.current.mutateAsync({ name: "Review" });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: ["tags"] });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.tagArticleCounts.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: queryKeys.articlesByTag.root,
    });
  });

  it("keeps tag creation successful when post-success invalidation fails", async () => {
    const invalidationError = new Error("tag cache refresh failed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(invalidationError);
    vi.spyOn(tauriCommands, "createTag").mockResolvedValue(
      Result.succeed({
        id: "tag-new",
        name: "Review",
        color: null,
      }),
    );

    const { result } = renderHook(() => useCreateTag(), { wrapper });

    await expect(result.current.mutateAsync({ name: "Review" })).resolves.toEqual({
      id: "tag-new",
      name: "Review",
      color: null,
    });
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith("Query invalidation failed:", {
        failures: [
          {
            actionOwner: "tag-mutation",
            queryKey: ["tags"],
            error: invalidationError,
          },
        ],
      });
    });
  });

  it("invalidates article tag assignment caches after assigning a tag", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    vi.spyOn(tauriCommands, "tagArticle").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useTagArticle(), { wrapper });

    await result.current.mutateAsync({ articleId: "art-1", tagId: "tag-1" });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["articleTags"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.articlesByTag.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.tagArticleCounts.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: ["tags"],
    });
  });

  it("keeps tag assignment successful when post-success invalidation fails", async () => {
    const invalidationError = new Error("tag assignment cache refresh failed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(invalidationError);
    vi.spyOn(tauriCommands, "tagArticle").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useTagArticle(), { wrapper });

    await expect(result.current.mutateAsync({ articleId: "art-1", tagId: "tag-1" })).resolves.toBeNull();
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        "Query invalidation failed:",
        expect.objectContaining({
          failures: expect.arrayContaining([
            {
              actionOwner: "tag-mutation",
              queryKey: ["articleTags"],
              error: invalidationError,
            },
          ]),
        }),
      );
    });
  });

  it("marks article and tag assignment caches stale after assigning a tag", async () => {
    vi.spyOn(tauriCommands, "tagArticle").mockResolvedValue(Result.succeed(null));
    queryClient.setQueryData(["articleTags", "art-1"], [{ id: "tag-1", name: "Review", color: null }]);
    queryClient.setQueryData(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.tagArticleCounts.byAccount("acc-1"), { "tag-1": 1 });
    queryClient.setQueryData(queryKeys.articles.byFeed("feed-1", "all"), sampleArticles);
    queryClient.setQueryData(queryKeys.accountArticles.byAccount("acc-1", "all"), sampleArticles);

    const { result } = renderHook(() => useTagArticle(), { wrapper });

    await result.current.mutateAsync({ articleId: "art-1", tagId: "tag-2" });

    expect(queryClient.getQueryState(["articleTags", "art-1"])?.isInvalidated).toBe(true);
    expect(
      queryClient.getQueryState(queryKeys.articlesByTag.byTagAndAccount("tag-1", "acc-1", "all"))?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryState(queryKeys.tagArticleCounts.byAccount("acc-1"))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(queryKeys.articles.byFeed("feed-1", "all"))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(queryKeys.accountArticles.byAccount("acc-1", "all"))?.isInvalidated).toBe(true);
  });

  it("invalidates article tag assignment caches after unassigning a tag", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    vi.spyOn(tauriCommands, "untagArticle").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useUntagArticle(), { wrapper });

    await result.current.mutateAsync({ articleId: "art-1", tagId: "tag-1" });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["articleTags"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.articlesByTag.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.tagArticleCounts.root,
    });
    expect(invalidateQueriesSpy).not.toHaveBeenCalledWith({
      queryKey: ["tags"],
    });
  });

  it("keeps tag unassignment successful when post-success invalidation fails", async () => {
    const invalidationError = new Error("tag unassignment cache refresh failed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(invalidationError);
    vi.spyOn(tauriCommands, "untagArticle").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useUntagArticle(), { wrapper });

    await expect(result.current.mutateAsync({ articleId: "art-1", tagId: "tag-1" })).resolves.toBeNull();
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        "Query invalidation failed:",
        expect.objectContaining({
          failures: expect.arrayContaining([
            {
              actionOwner: "tag-mutation",
              queryKey: ["articleTags"],
              error: invalidationError,
            },
          ]),
        }),
      );
    });
  });

  it("invalidates tag metadata and article count caches after renaming a tag", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    queryClient.setQueryData(tagQueryKeys.tags.root, sampleTags);
    vi.spyOn(tauriCommands, "renameTag").mockResolvedValue(
      Result.succeed({
        id: "tag-1",
        name: "Café",
        color: "#6f8eb8",
      }),
    );

    const { result } = renderHook(() => useRenameTag(), { wrapper });

    await result.current.mutateAsync({
      tagId: "tag-1",
      name: "Cafe\u0301",
      color: "#6f8eb8",
    });

    expect(queryClient.getQueryData(tagQueryKeys.tags.root)).toEqual([
      {
        id: "tag-1",
        name: "Café",
        color: "#6f8eb8",
      },
      ...sampleTags.slice(1),
    ]);
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: ["tags"] });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["articleTags"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.articlesByTag.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.tagArticleCounts.root,
    });
  });

  it("invalidates tag metadata and article count caches after deleting a tag", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    vi.spyOn(tauriCommands, "deleteTag").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useDeleteTag(), { wrapper });

    await result.current.mutateAsync({ tagId: "tag-1" });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: ["tags"] });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: ["articleTags"],
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.articlesByTag.root,
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.tagArticleCounts.root,
    });
  });

  it("invalidates only the deleted tag's scoped search cache", async () => {
    const deletedTagSearchKey = queryKeys.search.byAccountAndQuery("acc-1", "news", {
      kind: "tag",
      id: "tag-1",
    });
    const otherTagSearchKey = queryKeys.search.byAccountAndQuery("acc-1", "news", {
      kind: "tag",
      id: "tag-2",
    });
    const paletteSearchKey = queryKeys.search.byAccountAndQuery("acc-1", "news");
    for (const queryKey of [deletedTagSearchKey, otherTagSearchKey, paletteSearchKey]) {
      queryClient.setQueryData(queryKey, ["cached"]);
    }
    vi.spyOn(tauriCommands, "deleteTag").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useDeleteTag(), { wrapper });
    await result.current.mutateAsync({ tagId: "tag-1" });

    expect(queryClient.getQueryState(deletedTagSearchKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(otherTagSearchKey)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(paletteSearchKey)?.isInvalidated).toBe(false);
  });

  it("falls back to all after deleting the currently selected tag", async () => {
    vi.spyOn(tauriCommands, "deleteTag").mockResolvedValue(Result.succeed(null));
    useUiStore.getState().selectTag("tag-1");

    const { result } = renderHook(() => useDeleteTag(), { wrapper });

    await result.current.mutateAsync({ tagId: "tag-1" });

    expect(useUiStore.getState().selection).toEqual({ type: "all" });
  });

  it("keeps selection after deleting a different tag", async () => {
    vi.spyOn(tauriCommands, "deleteTag").mockResolvedValue(Result.succeed(null));
    useUiStore.getState().selectTag("tag-1");

    const { result } = renderHook(() => useDeleteTag(), { wrapper });

    await result.current.mutateAsync({ tagId: "tag-2" });

    expect(useUiStore.getState().selection).toEqual({
      type: "tag",
      tagId: "tag-1",
    });
  });
});
