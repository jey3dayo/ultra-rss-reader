import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { suppressConsoleError } from "@tests/helpers/console-spies";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppError, FolderDto } from "@/api/tauri-commands";
import { useSidebarFolderReorderActions } from "@/components/reader/hooks/sidebar/use-sidebar-folder-reorder-actions";
import { STORAGE_KEYS } from "@/constants/storage";
import { queryKeys } from "@/lib/query/query-keys";
import type { FolderOrderMode } from "@/lib/sidebar/folder-order";
import { hasConfirmedFolderOrder } from "@/lib/sidebar/folder-order-confirmation";
import { useUiStore } from "@/stores/ui-store";
import type { UiStoreState } from "@/stores/ui-store.types";

setupBrowserTestDom();

const folders: FolderDto[] = [
  { id: "folder-a", account_id: "acc-1", name: "Alpha", sort_order: 0 },
  { id: "folder-b", account_id: "acc-1", name: "Bravo", sort_order: 1 },
];

describe("useSidebarFolderReorderActions reset confirmation", () => {
  const showConfirm = vi.fn<UiStoreState["showConfirm"]>();

  beforeEach(() => {
    setupTauriMocks(() => undefined);
    showConfirm.mockClear();
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.setState({ showConfirm, selectedAccountId: "acc-1" });
    window.localStorage.removeItem(STORAGE_KEYS.folderOrderConfirmations);
  });

  afterEach(() => {
    cleanup();
    teardownTauriMocks();
    vi.restoreAllMocks();
  });

  it("asks for confirmation with the shared warning dialog variant in manual mode", () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () =>
        useSidebarFolderReorderActions({
          accountId: "acc-1",
          folderOrderMode: "manual",
          folders,
          visibleOrderedFolderIds: ["folder-a", "folder-b"],
        }),
      { wrapper },
    );

    act(() => result.current.resetFolderOrder());

    expect(showConfirm).toHaveBeenCalledWith(expect.any(String), expect.any(Function), {
      actionLabel: expect.any(String),
      variant: "warning",
    });
  });
  it("confirms each account once only after success, preserves hidden slots, and never saves a cancelled move", async () => {
    const accounts = [
      { id: "acc-1", folder_order_mode: "name" },
      { id: "acc-2", folder_order_mode: "name" },
    ];
    const hidden = { id: "hidden", account_id: "acc-1", name: "Between", sort_order: 1 };
    let all = [folders[0], hidden, { ...folders[1], sort_order: 2 }];
    const added = { ...folders[0], id: "folder-before", name: "Aardvark" };
    const reordered = [
      added,
      { ...folders[1], sort_order: 1 },
      { ...hidden, sort_order: 2 },
      { ...folders[0], sort_order: 3 },
    ];
    let visible = ["folder-a", "folder-b"];
    const tauri = vi.fn((command) => (command === "reorder_folders" ? reordered : undefined));
    setupTauriMocks(tauri);
    const { queryClient, wrapper } = createQueryWrapper();
    const queryKey = [...queryKeys.folders.root, "acc-1"] as const;
    queryClient.setQueryData(queryKey, all);
    queryClient.setQueryData(queryKeys.accounts.root, accounts);
    const { result, rerender } = renderHook(
      ({ accountId, folderOrderMode }: { accountId: string; folderOrderMode: FolderOrderMode }) =>
        useSidebarFolderReorderActions({
          accountId,
          folderOrderMode,
          folders: all,
          visibleOrderedFolderIds: visible,
        }),
      { initialProps: { accountId: "acc-1", folderOrderMode: "name" }, wrapper },
    );
    const folder = folders[0];

    act(() => result.current.moveFolderByDirection(folder, "up", null));
    expect(showConfirm).not.toHaveBeenCalled();

    act(() => result.current.moveFolderByDirection(folder, "down", null));
    expect(showConfirm).toHaveBeenCalledTimes(1);
    expect(tauri).not.toHaveBeenCalledWith("reorder_folders", expect.anything());
    expect(queryClient.getQueryData(queryKey)).toEqual(all);
    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual(accounts);
    expect(hasConfirmedFolderOrder("acc-1")).toBe(false);

    act(() => result.current.moveFolderByDirection(folder, "down", null));
    const [confirmation, confirm] = showConfirm.mock.lastCall ?? [];
    expect(confirmation).toContain("down one position");
    all = [added, ...all.map((entry) => ({ ...entry, sort_order: entry.sort_order + 1 }))];
    visible = [added.id, ...visible];
    queryClient.setQueryData(queryKey, all);
    rerender({ accountId: "acc-1", folderOrderMode: "name" });

    await act(async () => {
      await confirm?.();
    });
    expect(tauri).toHaveBeenCalledWith("reorder_folders", {
      accountId: "acc-1",
      orderedFolderIds: ["folder-before", "folder-b", "hidden", "folder-a"],
    });
    expect(hasConfirmedFolderOrder("acc-1")).toBe(true);
    expect(hasConfirmedFolderOrder("acc-2")).toBe(false);
    expect(result.current.liveRegionMessage).toContain("Alpha");

    queryClient.setQueryData(queryKey, all);
    queryClient.setQueryData(queryKeys.accounts.root, accounts);
    rerender({ accountId: "acc-1", folderOrderMode: "name" });
    showConfirm.mockClear();
    tauri.mockClear();
    act(() => result.current.moveFolderByDirection(folder, "down", null));
    await waitFor(() => expect(tauri).toHaveBeenCalledWith("reorder_folders", expect.anything()));
    expect(showConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.isReorderPending).toBe(false));

    useUiStore.setState({ selectedAccountId: "acc-2" });
    rerender({ accountId: "acc-2", folderOrderMode: "name" });
    act(() => result.current.moveFolderByDirection({ ...folder, account_id: "acc-2" }, "down", null));
    expect(showConfirm).toHaveBeenCalledTimes(1);
  });

  it("does not remember a failed move or replay a confirmation after switching accounts", async () => {
    suppressConsoleError();
    const error: AppError = { type: "UserVisible", message: "Folder list is out of date." };
    const tauri = vi.fn((command) => {
      if (command === "reorder_folders") throw error;
      return undefined;
    });
    setupTauriMocks(tauri);
    const toast = vi.fn();
    useUiStore.setState({ showToast: toast });
    const { queryClient, wrapper } = createQueryWrapper();
    const accounts = [{ id: "acc-1", folder_order_mode: "name" }];
    const queryKey = [...queryKeys.folders.root, "acc-1"] as const;
    queryClient.setQueryData(queryKey, folders);
    queryClient.setQueryData(queryKeys.accounts.root, accounts);
    const { result } = renderHook(
      () =>
        useSidebarFolderReorderActions({
          accountId: "acc-1",
          folderOrderMode: "name",
          folders,
          visibleOrderedFolderIds: ["folder-a", "folder-b"],
        }),
      { wrapper },
    );
    const move = () => result.current.moveFolderByDirection(folders[0], "down", null);
    act(move);
    const confirm = showConfirm.mock.lastCall?.[1];
    await act(async () => {
      await confirm?.();
    });
    expect(queryClient.getQueryData(queryKey)).toEqual(folders);
    expect(queryClient.getQueryData(queryKeys.accounts.root)).toEqual(accounts);
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      message: "Failed to save folder order: Folder list is out of date.",
      severity: "error",
    });
    expect(hasConfirmedFolderOrder("acc-1")).toBe(false);
    expect(result.current.liveRegionMessage).toBeNull();

    await waitFor(() => expect(result.current.isReorderPending).toBe(false));
    act(move);
    expect(showConfirm).toHaveBeenCalledTimes(2);
    const staleConfirmation = showConfirm.mock.lastCall?.[1];
    tauri.mockClear();
    useUiStore.setState({ selectedAccountId: "acc-2" });
    await act(async () => {
      await staleConfirmation?.();
    });
    expect(tauri).not.toHaveBeenCalledWith("reorder_folders", expect.anything());
  });
});
