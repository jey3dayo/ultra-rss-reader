import { defaultScheduler, notifyManager, useQuery } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, waitFor, within } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { suppressConsoleError } from "@tests/helpers/console-spies";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { type RefObject, useLayoutEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppError, FolderDto } from "@/api/tauri-commands";
import { useSidebarFolderReorderActions } from "@/components/reader/hooks/sidebar/use-sidebar-folder-reorder-actions";
import { STORAGE_KEYS } from "@/constants/storage";
import { queryKeys } from "@/lib/query/query-keys";
import { type FolderOrderMode, sortSidebarFolders } from "@/lib/sidebar/folder-order";
import { hasConfirmedFolderOrder } from "@/lib/sidebar/folder-order-confirmation";
import { useUiStore } from "@/stores/ui-store";
import type { UiStoreState } from "@/stores/ui-store.types";

setupBrowserTestDom();

const folders: FolderDto[] = [
  { id: "folder-a", account_id: "acc-1", name: "Alpha", sort_order: 0 },
  { id: "folder-b", account_id: "acc-1", name: "Bravo", sort_order: 1 },
];

function LoseFocusWhenOriginalOrderRenders({
  trigger,
  isOriginalOrder,
}: {
  trigger: RefObject<HTMLButtonElement | null>;
  isOriginalOrder: boolean;
}) {
  useLayoutEffect(() => {
    if (isOriginalOrder) trigger.current?.blur();
  }, [isOriginalOrder, trigger]);
  return null;
}

async function startFolderMove({ loseFocusOnRollback = false } = {}) {
  const save = createDeferred<FolderDto[]>();
  setupTauriMocks((command) => (command === "reorder_folders" ? save.promise : undefined));
  const { queryClient, wrapper } = createQueryWrapper();
  const queryKey = [...queryKeys.folders.root, "acc-1"] as const;
  queryClient.setQueryData(queryKey, folders);

  function FolderMoveHarness() {
    const { data } = useQuery<FolderDto[]>({ queryKey, queryFn: () => folders, enabled: false });
    const ordered = sortSidebarFolders(data ?? [], "manual");
    const trigger = useRef<HTMLButtonElement>(null);
    const { isReorderPending, liveRegionMessage, moveFolderByDirection } = useSidebarFolderReorderActions({
      accountId: "acc-1",
      folderOrderMode: "manual",
      folders: data,
      visibleOrderedFolderIds: ordered.map((folder) => folder.id),
    });

    return (
      <>
        <section aria-label="Folders">
          {ordered.map((folder) => (
            <button key={folder.id} ref={folder.id === folders[1].id ? trigger : undefined} type="button">
              {folder.name}
            </button>
          ))}
        </section>
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.blur();
            moveFolderByDirection(folders[1], "up", trigger.current);
          }}
        >
          Move up one
        </button>
        <button type="button">Other pane</button>
        <span>{isReorderPending ? "Saving" : "Idle"}</span>
        <div role="status">{liveRegionMessage}</div>
        {loseFocusOnRollback && (
          <LoseFocusWhenOriginalOrderRenders trigger={trigger} isOriginalOrder={ordered[0]?.id === folders[0].id} />
        )}
      </>
    );
  }

  const view = render(<FolderMoveHarness />, { wrapper });
  const sidebar = within(view.getByRole("region", { name: "Folders" }));
  const folder = sidebar.getByRole("button", { name: "Bravo" });
  const otherPane = view.getByRole("button", { name: "Other pane" });
  const move = view.getByRole("button", { name: "Move up one" });
  move.focus();
  fireEvent.click(move);

  await waitFor(() => {
    expect(view.queryByText("Saving")).not.toBeNull();
    expect(sidebar.getAllByRole("button")[0]).toBe(folder);
    expect(document.activeElement).toBe(folder);
  });
  return { save, queryClient, queryKey, view, sidebar, folder, otherPane };
}

async function waitForFocusFrame() {
  await act(async () => {
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
  });
}

async function rejectFolderMoveBeforeRender(
  { save, queryClient, sidebar, folder }: Awaited<ReturnType<typeof startFolderMove>>,
  beforeRender?: () => void,
) {
  const frames: FrameRequestCallback[] = [];
  const notifications: Array<() => void> = [];
  const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    return frames.push(callback);
  });
  notifyManager.setScheduler((callback) => {
    notifications.push(callback);
  });
  try {
    await act(async () => {
      const error: AppError = { type: "UserVisible", message: "Folder list is out of date." };
      save.reject(error);
    });
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(sidebar.getAllByRole("button")[0]).toBe(folder);
    act(() => {
      for (const frame of frames.splice(0)) frame(0);
      beforeRender?.();
    });
    await act(async () => {
      for (const notify of notifications.splice(0)) notify();
    });
  } finally {
    notifyManager.setScheduler(defaultScheduler);
    requestFrame.mockRestore();
  }
}

describe("useSidebarFolderReorderActions", () => {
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
    expect(result.current.liveRegionMessage).toBeNull();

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

  it.each(["success", "focus moved away", "body during an unrelated update"] as const)(
    "keeps the folder focused during a save and honors the final focus after %s",
    async (outcome) => {
      const { save, queryClient, queryKey, view, sidebar, folder, otherPane } = await startFolderMove();

      if (outcome === "focus moved away") otherPane.focus();
      if (outcome === "body during an unrelated update") {
        folder.blur();
        expect(document.activeElement).toBe(document.body);
        await act(async () => {
          queryClient.setQueryData(queryKey, [
            { ...folders[0], id: "folder-c", name: "Charlie", sort_order: 0 },
            { ...folders[1], sort_order: 1 },
            { ...folders[0], sort_order: 2 },
          ]);
        });
        await waitFor(() => expect(sidebar.getAllByRole("button")[1]).toBe(folder));
        await waitForFocusFrame();
        expect(view.queryByText("Saving")).not.toBeNull();
        expect(document.activeElement).toBe(document.body);
      }

      await act(async () => {
        save.resolve([
          { ...folders[1], sort_order: 0 },
          { ...folders[0], sort_order: 1 },
        ]);
      });

      await waitFor(() => {
        expect(view.queryByText("Idle")).not.toBeNull();
        expect(sidebar.getAllByRole("button")[0]).toBe(folder);
      });
      await waitForFocusFrame();
      expect(document.activeElement).toBe(outcome === "focus moved away" ? otherPane : folder);
      expect(view.getByRole("status").textContent).toBe("Moved “Bravo” to position 1 of 2 visible folders");
    },
  );

  it("restores folder focus after a failed save renders the rollback, even after an earlier frame", async () => {
    suppressConsoleError();
    const move = await startFolderMove({ loseFocusOnRollback: true });
    const { view, sidebar, folder } = move;

    await rejectFolderMoveBeforeRender(move);

    expect(sidebar.getAllByRole("button")[1]).toBe(folder);
    expect(document.activeElement).toBe(folder);
    await waitFor(() => expect(view.queryByText("Idle")).not.toBeNull());
    await waitForFocusFrame();
    expect(document.activeElement).toBe(folder);
    expect(view.getByRole("status").textContent).toBe("");
  });

  it("does not restore focus when a newer folder update supersedes the rollback", async () => {
    suppressConsoleError();
    const move = await startFolderMove();
    const { queryClient, queryKey, view, sidebar, folder } = move;

    await rejectFolderMoveBeforeRender(move, () => {
      folder.blur();
      queryClient.setQueryData(queryKey, [
        { ...folders[0], id: "folder-c", name: "Charlie", sort_order: -1 },
        ...folders,
      ]);
    });
    expect(sidebar.getAllByRole("button")[0].textContent).toBe("Charlie");

    await act(async () => {
      queryClient.setQueryData(queryKey, folders);
    });
    await waitFor(() => {
      expect(view.queryByText("Idle")).not.toBeNull();
      expect(sidebar.getAllByRole("button")[1]).toBe(folder);
    });
    await waitForFocusFrame();
    expect(document.activeElement).toBe(document.body);
    expect(view.getByRole("status").textContent).toBe("");
  });

  it("announces a skipped move when its confirmed neighbor is no longer adjacent", async () => {
    const tauri = vi.fn();
    setupTauriMocks(tauri);
    const inserted = { ...folders[0], id: "folder-c", name: "Between" };
    const { wrapper } = createQueryWrapper();
    const { result, rerender } = renderHook(
      ({ visibleFolders }: { visibleFolders: FolderDto[] }) =>
        useSidebarFolderReorderActions({
          accountId: "acc-1",
          folderOrderMode: "name",
          folders: visibleFolders,
          visibleOrderedFolderIds: visibleFolders.map((folder) => folder.id),
        }),
      { initialProps: { visibleFolders: folders }, wrapper },
    );

    act(() => result.current.moveFolderByDirection(folders[0], "down", null));
    const confirm = showConfirm.mock.lastCall?.[1];
    rerender({ visibleFolders: [folders[0], inserted, folders[1]] });
    await act(async () => {
      await confirm?.();
    });

    expect(tauri).not.toHaveBeenCalledWith("reorder_folders", expect.anything());
    expect(hasConfirmedFolderOrder("acc-1")).toBe(false);
    expect(result.current.liveRegionMessage).toBe("The folder order changed, so this folder was not moved.");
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
