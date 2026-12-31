import { Result } from "@praha/byethrow";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { createQueryWrapper, createTestQueryClient } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useAccountDetailSyncControls } from "@/components/settings/hooks/account-detail/use-account-detail-sync-controls";
import { useAccountSyncToggle } from "@/components/settings/hooks/use-account-sync-toggle";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useAccountSyncWriteStore } from "@/stores/account-sync-write-store";
import { useUiStore } from "@/stores/ui-store";

const { recordNotificationHistoryEntryMock, updateAccountSyncMock } = vi.hoisted(() => ({
  recordNotificationHistoryEntryMock: vi.fn(),
  updateAccountSyncMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  listAccounts: vi.fn(),
  recordNotificationHistoryEntry: recordNotificationHistoryEntryMock,
  syncAccount: vi.fn(),
  updateAccountSync: updateAccountSyncMock,
}));

const account = { ...sampleAccounts[0], kind: "Local", sync_enabled: true };
const freshRssAccount = {
  ...sampleAccounts[1],
  kind: "FreshRss",
  server_url: "https://freshrss.example.com",
  sync_enabled: true,
};

describe("useAccountSyncToggle", () => {
  beforeEach(() => {
    recordNotificationHistoryEntryMock.mockReset();
    recordNotificationHistoryEntryMock.mockResolvedValue(Result.succeed(null));
    updateAccountSyncMock.mockReset();
    useUiStore.setState(useUiStore.getInitialState(), true);
  });

  it("ignores a toggle for a missing account", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useAccountSyncToggle([account], i18n.getFixedT(null, "settings")), { wrapper });

    await result.current("missing", false);

    expect(updateAccountSyncMock).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "unknown provider kind",
      quarantined: { ...account, id: "acc-unknown", kind: "DebugProvider", server_url: "https://freshrss.example.com" },
    },
    {
      label: "invalid server URL",
      quarantined: { ...account, id: "acc-invalid-url", kind: "FreshRss", server_url: "ftp://freshrss.example.com" },
    },
  ])("does not send an update request for a quarantined account ($label)", async ({ quarantined }) => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useAccountSyncToggle([quarantined], i18n.getFixedT(null, "settings")), {
      wrapper,
    });

    await result.current(quarantined.id, false);

    expect(updateAccountSyncMock).not.toHaveBeenCalled();
    expect(useAccountSyncWriteStore.getState().pendingAccountIds.has(quarantined.id)).toBe(false);
  });

  it.each([
    { label: "Local", healthy: account },
    { label: "FreshRss", healthy: freshRssAccount },
  ])("sends an update request for a healthy $label account", async ({ healthy }) => {
    const { wrapper } = createQueryWrapper();
    updateAccountSyncMock.mockResolvedValueOnce(Result.succeed({ ...healthy, sync_enabled: false }));
    const { result } = renderHook(() => useAccountSyncToggle([healthy], i18n.getFixedT(null, "settings")), { wrapper });

    await result.current(healthy.id, false);

    expect(updateAccountSyncMock).toHaveBeenCalledWith(
      healthy.id,
      healthy.sync_interval_secs,
      healthy.sync_on_startup,
      healthy.sync_on_wake,
      healthy.keep_read_items_days,
      false,
    );
  });

  it("releases the write lock without invalidating sync status when the update rejects", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const statusKey = accountSyncStatusQueryKey(account.id);
    queryClient.setQueryData(statusKey, { error_count: 0 });
    updateAccountSyncMock.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useAccountSyncToggle([account], i18n.getFixedT(null, "settings")), { wrapper });

    await expect(result.current(account.id, false)).rejects.toThrow("offline");

    expect(useAccountSyncWriteStore.getState().pendingAccountIds.has(account.id)).toBe(false);
    expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(false);
  });

  it.each([
    { succeeds: true, outcome: "success" },
    { succeeds: false, outcome: "failure" },
  ])("invalidates only the updated account's sync status on success (result: $outcome)", async ({ succeeds }) => {
    const { wrapper, queryClient } = createQueryWrapper();
    const statusKey = accountSyncStatusQueryKey(account.id);
    const otherStatusKey = accountSyncStatusQueryKey("other-account");
    queryClient.setQueryData(statusKey, { error_count: 0 });
    queryClient.setQueryData(otherStatusKey, { error_count: 1 });
    updateAccountSyncMock.mockResolvedValueOnce(
      succeeds ? Result.succeed({ ...account, sync_enabled: false }) : Result.fail({ message: "offline" }),
    );
    const { result } = renderHook(() => useAccountSyncToggle([account], i18n.getFixedT(null, "settings")), { wrapper });

    await result.current(account.id, false);

    expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(succeeds);
    expect(queryClient.getQueryState(otherStatusKey)?.isInvalidated).toBe(false);
  });

  it("persists sync_enabled with the account's other sync settings and updates the cache", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    updateAccountSyncMock.mockResolvedValue(Result.succeed({ ...account, sync_enabled: false }));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAccountSyncToggle([account], i18n.getFixedT(null, "settings")), { wrapper });

    await result.current(account.id, false);

    expect(updateAccountSyncMock).toHaveBeenCalledWith(
      account.id,
      account.sync_interval_secs,
      account.sync_on_startup,
      account.sync_on_wake,
      account.keep_read_items_days,
      false,
    );
    expect(queryClient.getQueryData<(typeof account)[]>(queryKeys.accounts.root)?.[0]?.sync_enabled).toBe(false);
  });

  it("shows an error toast and leaves the cache untouched on failure", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    updateAccountSyncMock.mockResolvedValue(Result.fail({ message: "boom" }));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAccountSyncToggle([account], i18n.getFixedT(null, "settings")), { wrapper });

    await result.current(account.id, false);

    expect(useUiStore.getState().toastMessage).toMatchObject({ severity: "error" });
    expect(queryClient.getQueryData<(typeof account)[]>(queryKeys.accounts.root)?.[0]?.sync_enabled).toBe(true);
  });
});

describe("account sync write lock shared with the account detail controls", () => {
  it("ignores a list toggle while the detail controls are saving the same account, and vice versa", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    const t = i18n.getFixedT(null, "settings");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const detail = renderHook(() => useAccountDetailSyncControls({ account, queryClient, t }), { wrapper });
    const list = renderHook(() => useAccountSyncToggle([account], t), { wrapper });

    const save = createDeferred<ReturnType<typeof Result.succeed>>();
    updateAccountSyncMock.mockReturnValueOnce(save.promise);
    let pending: Promise<void> | undefined;
    act(() => {
      pending = detail.result.current.handleSyncUpdate({ syncIntervalSecs: 900 });
    });

    await list.result.current(account.id, false);
    expect(updateAccountSyncMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      save.resolve(Result.succeed({ ...account, sync_interval_secs: 900 }));
      await pending;
    });
    expect(useAccountSyncWriteStore.getState().pendingAccountIds.has(account.id)).toBe(false);

    const listSave = createDeferred<ReturnType<typeof Result.succeed>>();
    updateAccountSyncMock.mockReturnValueOnce(listSave.promise);
    let listPending: Promise<void> | undefined;
    act(() => {
      listPending = list.result.current(account.id, false);
    });
    expect(detail.result.current.syncSavePending).toBe(true);
    await act(async () => {
      await detail.result.current.handleSyncUpdate({ syncOnWake: true });
    });
    expect(updateAccountSyncMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      listSave.resolve(Result.succeed({ ...account, sync_enabled: false }));
      await listPending;
    });
  });
});
