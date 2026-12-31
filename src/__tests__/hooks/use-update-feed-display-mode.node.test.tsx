import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeedDto, FeedSiteDomainApprovalDto } from "@/api/tauri-commands";
import * as tauriCommands from "@/api/tauri-commands";
import { useUpdateFeedDisplaySettings } from "@/hooks/use-update-feed-display-mode";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

const apiHtmlAuthErrorMessage =
  "Auth error: The API returned an HTML page. Check the server URL and any access gateway settings.";
const localizedApiHtmlAuthErrorMessage =
  "認証エラー: サーバーから想定外の応答が返されました。サーバーURLとアクセス認証の設定を確認してください。";

afterEach(async () => {
  await i18n.changeLanguage("en");
  cleanup();
  await new Promise<void>((resolve) => setImmediate(resolve));
});

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();

  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: { message?: string }) => `${key}:${options?.message ?? ""}`,
    }),
  };
});

describe("useUpdateFeedDisplaySettings", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];
  let showToastMock: ReturnType<typeof vi.fn<(message: string | ToastData) => void>>;

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({ queryClientConfig: { defaultOptions: { mutations: { retry: false } } } });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    showToastMock = vi.fn();
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({ showToast: showToastMock });
    vi.restoreAllMocks();
  });

  function seedFeeds() {
    queryClient.setQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"), [
      {
        id: "feed-1",
        account_id: "acc-1",
        folder_id: null,
        remote_id: null,
        title: "Tech Blog",
        url: "https://example.com/feed.xml",
        site_url: "https://example.com",
        icon_url: null,
        unread_count: 5,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
    ]);
  }

  function createHook() {
    return renderHook(() => useUpdateFeedDisplaySettings(), { wrapper });
  }

  it("optimistically updates display settings and invalidates feeds on success", async () => {
    seedFeeds();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const updateFeedDisplaySettingsSpy = vi
      .spyOn(tauriCommands, "updateFeedDisplaySettings")
      .mockResolvedValue(Result.succeed(null));
    const { result } = createHook();

    await expect(result.current("feed-1", "on", "on")).resolves.toBe(true);

    expect(updateFeedDisplaySettingsSpy).toHaveBeenCalledWith("feed-1", "on", "on");
    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({
        id: "feed-1",
        reader_mode: "on",
        web_preview_mode: "on",
        created_at: null,
      }),
    ]);
    await waitFor(() => {
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: queryKeys.feeds.root });
    });
  });

  it("updates feeds without touching a cached site domain approval entry", async () => {
    seedFeeds();
    const approvalKey = queryKeys.feedSiteDomainApproval.byFeed("feed-1");
    const approval: FeedSiteDomainApprovalDto = {
      feed_id: "feed-1",
      candidate_domain: "example.com",
      published: false,
      public_site_domain: null,
      source_kind: "unknown",
    };
    queryClient.setQueryData(approvalKey, approval);
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings").mockResolvedValue(Result.succeed(null));
    const { result } = createHook();

    await expect(result.current("feed-1", "on", "on")).resolves.toBe(true);

    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({ id: "feed-1", reader_mode: "on", web_preview_mode: "on" }),
    ]);
    expect(queryClient.getQueryData(approvalKey)).toEqual(approval);
  });

  it("localizes API HTML auth errors while rolling back display settings", async () => {
    await i18n.changeLanguage("ja");
    seedFeeds();
    const cancelQueriesSpy = vi.spyOn(queryClient, "cancelQueries");
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings").mockResolvedValue(
      Result.fail({ type: "UserVisible", message: apiHtmlAuthErrorMessage }),
    );
    const { result } = createHook();

    await expect(result.current("feed-1", "on", "on")).resolves.toBe(false);

    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({
        id: "feed-1",
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      }),
    ]);
    expect(cancelQueriesSpy).toHaveBeenCalledWith({ queryKey: queryKeys.feeds.root });
    expect(cancelQueriesSpy.mock.calls[0]?.[0]?.queryKey).toStrictEqual(queryKeys.feeds.root);
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: `failed_to_update_display_settings:${localizedApiHtmlAuthErrorMessage}`,
        severity: "error",
      }),
    );
  });

  it("hands the failure to onError instead of toasting while still rolling back", async () => {
    seedFeeds();
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings").mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "boom" }),
    );
    const onError = vi.fn();
    const { result } = createHook();

    await expect(result.current("feed-1", "on", "on", { onError })).resolves.toBe(false);

    expect(onError).toHaveBeenCalledWith({ type: "UserVisible", message: "boom" });
    expect(showToastMock).not.toHaveBeenCalled();
    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({ id: "feed-1", reader_mode: "inherit", web_preview_mode: "inherit", created_at: null }),
    ]);
  });

  it("stops before optimistic update when feed query cancellation rejects", async () => {
    seedFeeds();
    vi.spyOn(queryClient, "cancelQueries").mockRejectedValue(new Error("cancel boom"));
    const updateFeedDisplaySettingsSpy = vi
      .spyOn(tauriCommands, "updateFeedDisplaySettings")
      .mockResolvedValue(Result.succeed(null));
    const { result } = createHook();

    await expect(result.current("feed-1", "on", "on")).rejects.toThrow("cancel boom");

    expect(updateFeedDisplaySettingsSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({
        id: "feed-1",
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      }),
    ]);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it("keeps optimistic display settings when a stale feeds refetch resolves later", async () => {
    seedFeeds();
    const staleFeeds: FeedDto[] = [
      {
        id: "feed-1",
        account_id: "acc-1",
        folder_id: null,
        remote_id: null,
        title: "Tech Blog",
        url: "https://example.com/feed.xml",
        site_url: "https://example.com",
        icon_url: null,
        unread_count: 5,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
    ];
    const deferredRefetch = createDeferred<FeedDto[]>();
    await queryClient.invalidateQueries({ queryKey: queryKeys.feeds.byAccount("acc-1") });
    let refetchStarted = false;
    const staleRefetch = queryClient.fetchQuery({
      queryKey: queryKeys.feeds.byAccount("acc-1"),
      queryFn: ({ signal }) =>
        new Promise<FeedDto[]>((resolve, reject) => {
          refetchStarted = true;
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          deferredRefetch.promise.then(resolve);
        }),
    });
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings").mockResolvedValue(Result.succeed(null));
    const { result } = createHook();

    await waitFor(() => {
      expect(refetchStarted).toBe(true);
    });
    await expect(result.current("feed-1", "on", "on")).resolves.toBe(true);

    deferredRefetch.resolve(staleFeeds);
    await expect(staleRefetch).resolves.toEqual(staleFeeds);

    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({
        id: "feed-1",
        reader_mode: "on",
        web_preview_mode: "on",
        created_at: null,
      }),
    ]);
  });

  it("does not leave optimistic display settings behind when a canceled update fails", async () => {
    seedFeeds();
    const cancelQueriesSpy = vi.spyOn(queryClient, "cancelQueries");
    let resolveUpdate: (result: Awaited<ReturnType<typeof tauriCommands.updateFeedDisplaySettings>>) => void = () => {};
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings").mockReturnValue(
      new Promise((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    const { result } = createHook();

    const promise = result.current("feed-1", "on", "on");

    await waitFor(() => {
      expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
        expect.objectContaining({
          id: "feed-1",
          reader_mode: "on",
          web_preview_mode: "on",
          created_at: null,
        }),
      ]);
    });

    resolveUpdate(Result.fail({ type: "UserVisible", message: "boom" }));
    await expect(promise).resolves.toBe(false);

    expect(cancelQueriesSpy).toHaveBeenCalledWith({ queryKey: queryKeys.feeds.root });
    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({
        id: "feed-1",
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      }),
    ]);
  });

  it("does not let an older failed update roll back the latest display settings", async () => {
    seedFeeds();
    const firstUpdate = createDeferred<Awaited<ReturnType<typeof tauriCommands.updateFeedDisplaySettings>>>();
    const secondUpdate = createDeferred<Awaited<ReturnType<typeof tauriCommands.updateFeedDisplaySettings>>>();
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings")
      .mockReturnValueOnce(firstUpdate.promise)
      .mockReturnValueOnce(secondUpdate.promise);
    const { result } = createHook();

    const firstPromise = result.current("feed-1", "on", "on");
    await waitFor(() => {
      expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
        expect.objectContaining({
          id: "feed-1",
          reader_mode: "on",
          web_preview_mode: "on",
          created_at: null,
        }),
      ]);
    });

    const secondPromise = result.current("feed-1", "off", "off");
    await waitFor(() => {
      expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
        expect.objectContaining({
          id: "feed-1",
          reader_mode: "off",
          web_preview_mode: "off",
          created_at: null,
        }),
      ]);
    });

    secondUpdate.resolve(Result.succeed(null));
    await expect(secondPromise).resolves.toBe(true);

    firstUpdate.resolve(Result.fail({ type: "UserVisible", message: "stale boom" }));
    await expect(firstPromise).resolves.toBe(false);

    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({
        id: "feed-1",
        reader_mode: "off",
        web_preview_mode: "off",
        created_at: null,
      }),
    ]);
    expect(showToastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ message: "failed_to_update_display_settings:stale boom", severity: "error" }),
    );
  });

  it("rolls back only the failing feed when a separate feed update succeeds first", async () => {
    queryClient.setQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"), [
      {
        id: "feed-1",
        account_id: "acc-1",
        folder_id: null,
        remote_id: null,
        title: "Tech Blog",
        url: "https://example.com/feed.xml",
        site_url: "https://example.com",
        icon_url: null,
        unread_count: 5,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
      {
        id: "feed-2",
        account_id: "acc-1",
        folder_id: null,
        remote_id: null,
        title: "Other Blog",
        url: "https://other.example/feed.xml",
        site_url: "https://other.example",
        icon_url: null,
        unread_count: 3,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
    ]);
    const firstUpdate = createDeferred<Awaited<ReturnType<typeof tauriCommands.updateFeedDisplaySettings>>>();
    const secondUpdate = createDeferred<Awaited<ReturnType<typeof tauriCommands.updateFeedDisplaySettings>>>();
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings")
      .mockReturnValueOnce(firstUpdate.promise)
      .mockReturnValueOnce(secondUpdate.promise);
    const firstHook = createHook();
    const secondHook = createHook();

    const firstPromise = firstHook.result.current("feed-1", "on", "on");
    await waitFor(() => {
      expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))?.[0]).toMatchObject({
        id: "feed-1",
        reader_mode: "on",
        web_preview_mode: "on",
      });
    });

    const secondPromise = secondHook.result.current("feed-2", "on", "off");
    await waitFor(() => {
      expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))?.[1]).toMatchObject({
        id: "feed-2",
        reader_mode: "on",
        web_preview_mode: "off",
      });
    });

    secondUpdate.resolve(Result.succeed(null));
    await expect(secondPromise).resolves.toBe(true);

    firstUpdate.resolve(Result.fail({ type: "UserVisible", message: "boom" }));
    await expect(firstPromise).resolves.toBe(false);

    const cached = queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"));
    expect(cached?.[0]).toMatchObject({ id: "feed-1", reader_mode: "inherit", web_preview_mode: "inherit" });
    expect(cached?.[1]).toMatchObject({ id: "feed-2", reader_mode: "on", web_preview_mode: "off" });
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "failed_to_update_display_settings:boom", severity: "error" }),
    );
  });

  it("rolls back without throwing when a feed query cache entry is undefined", async () => {
    seedFeeds();
    queryClient.getQueryCache().build(queryClient, {
      queryKey: queryKeys.feeds.byAccount("unloaded"),
      queryFn: async () => [],
    });
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings").mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "boom" }),
    );
    const { result } = createHook();

    await expect(result.current("feed-1", "on", "on")).resolves.toBe(false);

    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({ id: "feed-1", reader_mode: "inherit", web_preview_mode: "inherit", created_at: null }),
    ]);
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "failed_to_update_display_settings:boom", severity: "error" }),
    );
    expect(queryClient.getQueryData(queryKeys.feeds.byAccount("unloaded"))).toBeUndefined();
  });

  it("does not let an older successful update invalidate feeds or restore the earlier preset", async () => {
    seedFeeds();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const firstUpdate = createDeferred<Awaited<ReturnType<typeof tauriCommands.updateFeedDisplaySettings>>>();
    const secondUpdate = createDeferred<Awaited<ReturnType<typeof tauriCommands.updateFeedDisplaySettings>>>();
    vi.spyOn(tauriCommands, "updateFeedDisplaySettings")
      .mockReturnValueOnce(firstUpdate.promise)
      .mockReturnValueOnce(secondUpdate.promise);
    const { result } = createHook();

    const firstPromise = result.current("feed-1", "on", "on");
    await waitFor(() => {
      expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
        expect.objectContaining({
          id: "feed-1",
          reader_mode: "on",
          web_preview_mode: "on",
          created_at: null,
        }),
      ]);
    });

    const secondPromise = result.current("feed-1", "off", "off");
    await waitFor(() => {
      expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
        expect.objectContaining({
          id: "feed-1",
          reader_mode: "off",
          web_preview_mode: "off",
          created_at: null,
        }),
      ]);
    });

    const countFeedRootInvalidations = () =>
      invalidateQueriesSpy.mock.calls.filter(
        ([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(queryKeys.feeds.root),
      ).length;

    secondUpdate.resolve(Result.succeed(null));
    await expect(secondPromise).resolves.toBe(true);
    await waitFor(() => {
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: queryKeys.feeds.root });
    });
    const invalidationsAfterLatest = countFeedRootInvalidations();

    // The older persist succeeds late. It must not invalidate on behalf of superseded intent,
    // and it must report false so its caller does not treat the older selection as saved.
    // The invalidation count is asserted first so it is not masked by the return-value check.
    firstUpdate.resolve(Result.succeed(null));
    const staleResult = await firstPromise;

    expect(countFeedRootInvalidations()).toBe(invalidationsAfterLatest);
    expect(staleResult).toBe(false);
    expect(queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount("acc-1"))).toEqual([
      expect.objectContaining({
        id: "feed-1",
        reader_mode: "off",
        web_preview_mode: "off",
        created_at: null,
      }),
    ]);
    expect(showToastMock).not.toHaveBeenCalled();
  });
});
