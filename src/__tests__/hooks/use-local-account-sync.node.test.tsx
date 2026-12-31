import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createTestQueryClient } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useLocalAccountSync } from "@/components/settings/hooks/use-local-account-sync";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

const TAGS_QUERY_KEY = ["tags"] as const;
const ARTICLE_TAGS_QUERY_KEY = ["articleTags"] as const;
const MUTE_KEYWORD_QUERY_KEY = ["muteKeywords"] as const;

type EventCallback = (event: unknown) => void;
type ListenerCleanup = () => void;

const {
  exportLocalAccountSyncOperationsMock,
  getLocalAccountSyncSettingsMock,
  importLocalAccountSyncOperationsMock,
  listenMock,
  recordNotificationHistoryEntryMock,
  setLocalAccountSyncSettingsMock,
} = vi.hoisted(() => ({
  exportLocalAccountSyncOperationsMock: vi.fn(),
  getLocalAccountSyncSettingsMock: vi.fn(),
  importLocalAccountSyncOperationsMock: vi.fn(),
  listenMock: vi.fn<(eventName: string, callback: EventCallback) => Promise<ListenerCleanup>>(),
  recordNotificationHistoryEntryMock: vi.fn(),
  setLocalAccountSyncSettingsMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
}));

vi.mock("@/api/tauri-commands", () => ({
  exportLocalAccountSyncOperations: exportLocalAccountSyncOperationsMock,
  getLocalAccountSyncSettings: getLocalAccountSyncSettingsMock,
  importLocalAccountSyncOperations: importLocalAccountSyncOperationsMock,
  recordNotificationHistoryEntry: recordNotificationHistoryEntryMock,
  setLocalAccountSyncSettings: setLocalAccountSyncSettingsMock,
}));

setupBrowserTestDom();

const localAccount = { ...sampleAccounts[0], kind: "Local" };

describe("useLocalAccountSync", () => {
  const t = i18n.getFixedT("en", "settings");

  beforeEach(() => {
    recordNotificationHistoryEntryMock.mockReset();
    recordNotificationHistoryEntryMock.mockResolvedValue(Result.succeed(null));
    exportLocalAccountSyncOperationsMock.mockReset();
    getLocalAccountSyncSettingsMock.mockReset();
    importLocalAccountSyncOperationsMock.mockReset();
    listenMock.mockReset();
    listenMock.mockResolvedValue(() => {});
    setLocalAccountSyncSettingsMock.mockReset();
    getLocalAccountSyncSettingsMock.mockResolvedValue(Result.succeed(null));
    exportLocalAccountSyncOperationsMock.mockResolvedValue(Result.succeed({ operations_written: 0 }));
    importLocalAccountSyncOperationsMock.mockResolvedValue(
      Result.succeed({
        loaded_operations: 0,
        foreign_operations_skipped: 0,
        applied_operations: 0,
        rejected_operations: 0,
        rejected_files: 0,
        conflicted_candidates: 0,
        applied: true,
        folders_upserted: 0,
        feeds_upserted: 0,
        article_states_applied: 0,
        tags_upserted: 0,
        tags_removed: 0,
        article_tags_added: 0,
        article_tags_removed: 0,
        mute_keywords_upserted: 0,
        mute_keywords_removed: 0,
        unmatched_article_keys: 0,
        skipped_removed_tags: 0,
        conflict_count: 0,
      }),
    );
    setLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_name: "UltraRSSReader",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(async () => {
    vi.useRealTimers();
    cleanup();
    await new Promise<void>((resolve) => setImmediate(resolve));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("shows loading until local sync settings resolve", async () => {
    const pending = createDeferred<ReturnType<typeof Result.succeed<null>>>();
    getLocalAccountSyncSettingsMock.mockReturnValue(pending.promise);

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    expect(result.current.localSyncLoadState).toBe("loading");
    expect(result.current.loadingLocalSyncSettings).toBe(true);

    await act(async () => {
      pending.resolve(Result.succeed(null));
    });

    await waitFor(() => {
      expect(result.current.localSyncLoadState).toBe("ready");
    });
    expect(result.current.loadingLocalSyncSettings).toBe(false);
    expect(result.current.localSyncEnabled).toBe(true);
  });

  it("keeps a failed settings load in the error state instead of unset or off", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "disk full" }));

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.localSyncLoadState).toBe("error");
    });
    expect(result.current.loadingLocalSyncSettings).toBe(false);
    expect(result.current.localSyncErrorMessage).toBe("Failed to save local sync folder: disk full");
  });

  it("invalidates local sync import caches for feeds, articles, tags, and mute keywords", async () => {
    const queryClient = createTestQueryClient();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_name: "UltraRSSReader",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    importLocalAccountSyncOperationsMock.mockResolvedValue(
      Result.succeed({
        loaded_operations: 4,
        foreign_operations_skipped: 0,
        applied_operations: 4,
        rejected_operations: 0,
        rejected_files: 0,
        conflicted_candidates: 0,
        applied: true,
        folders_upserted: 1,
        feeds_upserted: 1,
        article_states_applied: 1,
        tags_upserted: 1,
        tags_removed: 0,
        article_tags_added: 1,
        article_tags_removed: 0,
        mute_keywords_upserted: 1,
        mute_keywords_removed: 0,
        unmatched_article_keys: 0,
        skipped_removed_tags: 0,
        conflict_count: 0,
      }),
    );

    const { result } = renderHook(() => useLocalAccountSync({ account: localAccount, queryClient, t }));

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });
    await act(async () => {
      await result.current.handleImportLocalSyncOperations();
    });

    expect(importLocalAccountSyncOperationsMock).toHaveBeenCalledWith("acc-1");
    for (const queryKey of [
      queryKeys.feeds.root,
      queryKeys.folders.root,
      queryKeys.articles.root,
      queryKeys.accountArticles.root,
      queryKeys.folderArticles.root,
      queryKeys.starredArticles.root,
      queryKeys.recentArticles.root,
      queryKeys.feedArticleSummaries.root,
      TAGS_QUERY_KEY,
      ARTICLE_TAGS_QUERY_KEY,
      queryKeys.articlesByTag.root,
      queryKeys.tagArticleCounts.root,
      MUTE_KEYWORD_QUERY_KEY,
    ]) {
      expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey });
    }
  });

  it("shows the paused local sync import as a warning toast", async () => {
    const queryClient = createTestQueryClient();
    importLocalAccountSyncOperationsMock.mockResolvedValue(
      Result.succeed({
        loaded_operations: 4,
        foreign_operations_skipped: 0,
        applied_operations: 0,
        rejected_operations: 2,
        rejected_files: 1,
        conflicted_candidates: 1,
        applied: false,
        folders_upserted: 0,
        feeds_upserted: 0,
        article_states_applied: 0,
        tags_upserted: 0,
        tags_removed: 0,
        article_tags_added: 0,
        article_tags_removed: 0,
        mute_keywords_upserted: 0,
        mute_keywords_removed: 0,
        unmatched_article_keys: 0,
        skipped_removed_tags: 0,
        conflict_count: 1,
      }),
    );

    const { result } = renderHook(() => useLocalAccountSync({ account: localAccount, queryClient, t }));

    await act(async () => {
      await result.current.handleImportLocalSyncOperations();
    });

    expect(useUiStore.getState().toastMessage).toEqual({
      message: t("account.local_sync_import_blocked", { rejected: 1, conflicted: 1 }),
      severity: "warning",
    });
  });

  it("populates the local sync enabled toggle from loaded settings, defaulting to true when unset", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_name: "UltraRSSReader",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: false,
      }),
    );

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });
    expect(result.current.savedLocalSyncFolderName).toBe("UltraRSSReader");
    expect(result.current.localSyncEnabled).toBe(false);
  });

  it("defaults the local sync enabled toggle to true when settings are unset", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(getLocalAccountSyncSettingsMock).toHaveBeenCalled();
    });
    expect(result.current.localSyncEnabled).toBe(true);
  });

  it("saves the toggled enabled value instead of a hardcoded true", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_name: "UltraRSSReader",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    setLocalAccountSyncSettingsMock.mockImplementation((accountId: string, syncFolderPath: string, enabled: boolean) =>
      Promise.resolve(
        Result.succeed({
          account_id: accountId,
          sync_folder_name: "UltraRSSReader",
          sync_folder_path: syncFolderPath,
          sync_account_id: "sync-account-1",
          device_id: "device-1",
          enabled,
        }),
      ),
    );

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    await waitFor(() => {
      expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
    });
    await waitFor(() => {
      expect(result.current.localSyncEnabled).toBe(false);
    });
    await waitFor(() => {
      expect(result.current.savingLocalSyncSettings).toBe(false);
    });

    setLocalAccountSyncSettingsMock.mockClear();
    await act(async () => {
      await result.current.handleSaveLocalSyncFolder();
    });

    expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
  });

  it("toggling with a saved folder path persists immediately and shows the saved toast", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_name: "UltraRSSReader",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    setLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_name: "UltraRSSReader",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: false,
      }),
    );

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    expect(result.current.localSyncEnabled).toBe(false);
    await waitFor(() => {
      expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
    });
    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("Automatic sync disabled");
    });
  });

  it("keeps the toggled value and shows an error toast and inline error when saving the toggle fails", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(
      Result.succeed({
        account_id: "acc-1",
        sync_folder_name: "UltraRSSReader",
        sync_folder_path: "/tmp/UltraRSSReader",
        sync_account_id: "sync-account-1",
        device_id: "device-1",
        enabled: true,
      }),
    );
    setLocalAccountSyncSettingsMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "disk full" }));

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.localSyncFolderPath).toBe("/tmp/UltraRSSReader");
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    expect(result.current.localSyncEnabled).toBe(false);
    await waitFor(() => {
      expect(setLocalAccountSyncSettingsMock).toHaveBeenCalledWith("acc-1", "/tmp/UltraRSSReader", false);
    });
    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("Failed to save local sync folder: disk full");
    });
    expect(result.current.localSyncEnabled).toBe(false);
    expect(result.current.localSyncErrorMessage).toBe("Failed to save local sync folder: disk full");
    await waitFor(() => {
      expect(result.current.savingLocalSyncSettings).toBe(false);
    });
  });

  it("keeps newer saved settings when an older status refresh settles late", async () => {
    const initialSettings = {
      account_id: "acc-1",
      sync_folder_name: "UltraRSSReader",
      sync_folder_path: "/tmp/UltraRSSReader",
      sync_account_id: "sync-account-1",
      device_id: "device-1",
      enabled: true,
      last_sync_at: "2026-12-20T00:00:00Z",
      outbox_count: 3,
    };
    const newerSettings = {
      ...initialSettings,
      sync_folder_name: "NewFolder",
      sync_folder_path: "/tmp/NewFolder",
      last_sync_at: "2026-12-21T01:00:00Z",
      outbox_count: 0,
    };
    const staleRefresh = createDeferred<unknown>();
    getLocalAccountSyncSettingsMock
      .mockResolvedValueOnce(Result.succeed(initialSettings))
      .mockReturnValueOnce(staleRefresh.promise);
    exportLocalAccountSyncOperationsMock.mockResolvedValueOnce(Result.succeed({ operations_written: 1 }));
    setLocalAccountSyncSettingsMock.mockResolvedValueOnce(Result.succeed(newerSettings));

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.localSyncLoadState).toBe("ready");
    });
    await act(async () => {
      await result.current.handleExportLocalSyncOperations();
    });
    expect(getLocalAccountSyncSettingsMock).toHaveBeenCalledTimes(2);

    act(() => {
      result.current.setLocalSyncFolderPath("/tmp/NewFolder");
    });
    await act(async () => {
      await result.current.handleSaveLocalSyncFolder();
    });
    expect(result.current.savedLocalSyncFolderName).toBe("NewFolder");
    expect(result.current.localSyncStatus).toEqual({
      lastSyncAt: "2026-12-21T01:00:00Z",
      outboxCount: 0,
    });

    await act(async () => {
      staleRefresh.resolve(Result.succeed(initialSettings));
    });

    expect(result.current.savedLocalSyncFolderName).toBe("NewFolder");
    expect(result.current.localSyncStatus).toEqual({
      lastSyncAt: "2026-12-21T01:00:00Z",
      outboxCount: 0,
    });
  });

  it("refreshes the status on sync-completed without resetting the folder draft", async () => {
    let syncCompletedListener: EventCallback | undefined;
    listenMock.mockImplementation(async (eventName, callback) => {
      if (eventName === "sync-completed") {
        syncCompletedListener = callback;
      }
      return () => {};
    });
    const initialSettings = {
      account_id: "acc-1",
      sync_folder_name: "UltraRSSReader",
      sync_folder_path: "/tmp/UltraRSSReader",
      sync_account_id: "sync-account-1",
      device_id: "device-1",
      enabled: true,
      last_sync_at: "2026-12-20T00:00:00Z",
      outbox_count: 2,
    };
    const refreshedSettings = {
      ...initialSettings,
      last_sync_at: "2026-12-21T01:00:00Z",
      outbox_count: 0,
    };
    getLocalAccountSyncSettingsMock
      .mockResolvedValueOnce(Result.succeed(initialSettings))
      .mockResolvedValueOnce(Result.succeed(refreshedSettings));

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(result.current.localSyncLoadState).toBe("ready");
    });
    await waitFor(() => {
      expect(syncCompletedListener).toBeTypeOf("function");
    });
    act(() => {
      result.current.setLocalSyncFolderPath("/tmp/Draft");
    });

    await act(async () => {
      syncCompletedListener?.({ payload: null });
    });

    await waitFor(() => {
      expect(result.current.localSyncStatus).toEqual({
        lastSyncAt: "2026-12-21T01:00:00Z",
        outboxCount: 0,
      });
    });
    expect(result.current.localSyncFolderPath).toBe("/tmp/Draft");
    expect(listenMock).toHaveBeenCalledWith("sync-completed", expect.any(Function));
  });

  it("replays a sync-completed refresh dropped during an in-flight settings reload", async () => {
    let syncCompletedListener: EventCallback | undefined;
    listenMock.mockImplementation(async (eventName, callback) => {
      if (eventName === "sync-completed") {
        syncCompletedListener = callback;
      }
      return () => {};
    });
    const initialSettings = {
      account_id: "acc-1",
      sync_folder_name: "UltraRSSReader",
      sync_folder_path: "/tmp/UltraRSSReader",
      sync_account_id: "sync-account-1",
      device_id: "device-1",
      enabled: true,
      last_sync_at: null,
      outbox_count: 1,
    };
    const reload = createDeferred<unknown>();
    getLocalAccountSyncSettingsMock
      .mockResolvedValueOnce(Result.succeed(initialSettings))
      .mockReturnValueOnce(reload.promise)
      .mockResolvedValueOnce(Result.succeed({ ...initialSettings, outbox_count: 0 }));
    const queryClient = createTestQueryClient();
    const tJa = i18n.getFixedT("ja", "settings");
    const { result, rerender } = renderHook(
      ({ hookT }) => useLocalAccountSync({ account: localAccount, queryClient, t: hookT }),
      { initialProps: { hookT: t } },
    );

    await waitFor(() => {
      expect(result.current.localSyncLoadState).toBe("ready");
    });
    await waitFor(() => {
      expect(syncCompletedListener).toBeTypeOf("function");
    });

    rerender({ hookT: tJa });
    await waitFor(() => {
      expect(result.current.localSyncLoadState).toBe("loading");
    });
    act(() => {
      syncCompletedListener?.({ payload: null });
    });
    await act(async () => {
      reload.resolve(Result.succeed(initialSettings));
    });

    await waitFor(() => {
      expect(result.current.localSyncLoadState).toBe("ready");
    });
    await waitFor(() => {
      expect(result.current.localSyncStatus?.outboxCount).toBe(0);
    });
    expect(getLocalAccountSyncSettingsMock).toHaveBeenCalledTimes(3);
  });

  it("toggling without a saved folder path only updates local state without persisting", async () => {
    getLocalAccountSyncSettingsMock.mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() =>
      useLocalAccountSync({ account: localAccount, queryClient: createTestQueryClient(), t }),
    );

    await waitFor(() => {
      expect(getLocalAccountSyncSettingsMock).toHaveBeenCalled();
    });

    act(() => {
      result.current.handleToggleLocalSyncEnabled(false);
    });

    expect(result.current.localSyncEnabled).toBe(false);
    expect(setLocalAccountSyncSettingsMock).not.toHaveBeenCalled();
  });
});
