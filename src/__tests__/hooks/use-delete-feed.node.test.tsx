import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import "@testing-library/react/dont-cleanup-after-each";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as tauriCommands from "@/api/tauri-commands";
import { useDeleteFeed } from "@/hooks/use-delete-feed";
import { queryKeys } from "@/lib/query/query-invalidation";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

const { i18nTMock } = vi.hoisted(() => ({
  // `@/lib/i18n` bypasses the react-i18next mock below, so it is mocked separately.
  i18nTMock: vi.fn((key: string) => `translated:${key}`),
}));

vi.mock("@/lib/i18n", () => ({
  default: { t: i18nTMock },
}));

vi.mock("react-i18next", () => ({
  I18nextProvider: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: {
    type: "3rdParty",
    init: () => undefined,
  },
  setI18n: () => undefined,
  useTranslation: () => ({
    t: (key: string, options?: { message?: string; title?: string }) => {
      if (key === "unsubscribed_from") {
        return `Unsubscribed from ${options?.title ?? ""}`;
      }
      if (key === "failed_to_unsubscribe") {
        return `Failed to unsubscribe: ${options?.message ?? ""}`;
      }
      if (key === "unsubscribe_cleanup_failed" || key === "unsubscribe_failed_cleanup_failed") {
        return `${key}: ${options?.message ?? ""}`;
      }
      return key;
    },
  }),
}));

describe("useDeleteFeed", () => {
  let queryClient: QueryClient;
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];
  let showToastMock: ReturnType<typeof vi.fn<(message: string | ToastData) => void>>;

  beforeEach(() => {
    const queryWrapper = createQueryWrapper({
      queryClientConfig: { defaultOptions: { mutations: { retry: false } } },
    });
    queryClient = queryWrapper.queryClient;
    wrapper = queryWrapper.wrapper;
    showToastMock = vi.fn();
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({ showToast: showToastMock });
  });

  afterEach(async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("invalidates feed-related queries and shows a success toast", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const deleteFeedSpy = vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.succeed(null));
    const onSuccess = vi.fn();

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await result.current.mutateAsync({
      feedId: "feed-1",
      accountId: "acc-1",
      title: "Tech Blog",
      onSuccess,
    });

    expect(deleteFeedSpy).toHaveBeenCalledWith("feed-1");
    await waitFor(() => {
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.feeds.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.folders.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.accountUnreadCount.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.articles.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.accountArticles.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.search.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.recentArticles.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.tagArticleCounts.root,
      });
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.feedArticleSummaries.subscriptionsIndex("acc-1"),
      });
    });
    expect(showToastMock).toHaveBeenCalledWith("Unsubscribed from Tech Blog");
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("keeps a successful delete successful when the optional success callback throws", async () => {
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const deleteFeedSpy = vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.succeed(null));
    const onSuccess = vi.fn(() => {
      throw new Error("callback boom");
    });

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: "feed-1",
        accountId: "acc-1",
        title: "Tech Blog",
        onSuccess,
      }),
    ).resolves.toBeNull();

    expect(deleteFeedSpy).toHaveBeenCalledWith("feed-1");
    expect(showToastMock).toHaveBeenCalledWith("Unsubscribed from Tech Blog");
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "unsubscribe_cleanup_failed: callback boom",
        severity: "warning",
      }),
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith("Delete feed success callback failed", expect.any(Error));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.feeds.root,
      });
    });
  });

  it("keeps a successful delete successful when cache invalidation rejects", async () => {
    const invalidationError = new Error("invalidate failed");
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(invalidationError);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: "feed-1",
        accountId: "acc-1",
        title: "Tech Blog",
      }),
    ).resolves.toBeNull();

    await waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith("Query invalidation failed:", {
        failures: expect.arrayContaining([
          {
            actionOwner: "delete-feed",
            queryKey: queryKeys.feeds.root,
            error: invalidationError,
          },
        ]),
      });
    });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: queryKeys.feeds.root });
    expect(showToastMock).toHaveBeenCalledWith("Unsubscribed from Tech Blog");
  });

  it("shows a failure toast, calls onError, and rejects on delete failure", async () => {
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.fail({ type: "UserVisible", message: "boom" }));
    const onError = vi.fn();

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: "feed-1",
        accountId: "acc-1",
        title: "Tech Blog",
        onError,
      }),
    ).rejects.toBeDefined();

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Failed to unsubscribe: boom", severity: "error" }),
      );
    });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("keeps the failure toast on screen only when the caller has no in-place surface for it", async () => {
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.fail({ type: "UserVisible", message: "boom" }));
    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: "feed-1",
        accountId: "acc-1",
        title: "Tech Blog",
        persistentFailureToast: true,
      }),
    ).rejects.toBeDefined();

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(expect.objectContaining({ severity: "error", persistent: true }));
    });

    showToastMock.mockClear();
    await expect(
      result.current.mutateAsync({ feedId: "feed-1", accountId: "acc-1", title: "Tech Blog" }),
    ).rejects.toBeDefined();
    await waitFor(() => expect(showToastMock).toHaveBeenCalledWith(expect.objectContaining({ severity: "error" })));
    expect(showToastMock).not.toHaveBeenCalledWith(expect.objectContaining({ persistent: true }));
  });

  it("leaves the failure to the caller when the failure toast is suppressed, still reporting callback failures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.fail({ type: "UserVisible", message: "boom" }));
    const onError = vi.fn(() => {
      throw new Error("callback boom");
    });
    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: "feed-1",
        accountId: "acc-1",
        title: "Tech Blog",
        suppressFailureToast: true,
        onError,
      }),
    ).rejects.toMatchObject({ message: "boom" });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "unsubscribe_failed_cleanup_failed: callback boom" }),
    );
  });

  it("still shows the success toast when the failure toast is suppressed", async () => {
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.succeed(null));
    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await result.current.mutateAsync({
      feedId: "feed-1",
      accountId: "acc-1",
      title: "Tech Blog",
      suppressFailureToast: true,
    });

    expect(showToastMock).toHaveBeenCalledWith("Unsubscribed from Tech Blog");
  });

  it.each([
    { message: "Database maintenance is unavailable while syncing. Try again after sync completes." },
    { kind: "database_maintenance_busy" as const, message: "Sync in progress" },
  ])("localizes a backend database-maintenance-busy failure in the unsubscribe toast: $message", async (error) => {
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        ...error,
      }),
    );

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: "feed-1",
        accountId: "acc-1",
        title: "Tech Blog",
      }),
    ).rejects.toBeDefined();

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Failed to unsubscribe: translated:errors.database_maintenance_busy",
          severity: "error",
        }),
      );
    });
  });

  it("keeps the delete failure reason when the optional error callback throws", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.fail({ type: "UserVisible", message: "boom" }));
    const onError = vi.fn(() => {
      throw new Error("callback boom");
    });

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: "feed-1",
        accountId: "acc-1",
        title: "Tech Blog",
        onError,
      }),
    ).rejects.toMatchObject({ message: "boom" });

    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Failed to unsubscribe: boom", severity: "error" }),
    );
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "unsubscribe_failed_cleanup_failed: callback boom",
        severity: "error",
      }),
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith("Delete feed error callback failed", expect.any(Error));
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("rejects blank feed ids before calling the delete command", async () => {
    const deleteFeedSpy = vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await expect(
      result.current.mutateAsync({
        feedId: " \n ",
        accountId: "acc-1",
        title: "Tech Blog",
      }),
    ).rejects.toMatchObject({ message: "Feed id is required" });

    expect(deleteFeedSpy).not.toHaveBeenCalled();
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Failed to unsubscribe: Feed id is required", severity: "error" }),
    );
  });

  it("falls back to the feed id when the success toast title is blank", async () => {
    vi.spyOn(tauriCommands, "deleteFeed").mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => useDeleteFeed(), { wrapper });

    await result.current.mutateAsync({
      feedId: "feed-1",
      accountId: "acc-1",
      title: " \n ",
    });

    expect(showToastMock).toHaveBeenCalledWith("Unsubscribed from feed-1");
  });
});
