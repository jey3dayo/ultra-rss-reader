import { Result } from "@praha/byethrow";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { createTestQueryClient } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountDetailSyncControls } from "@/components/settings/hooks/account-detail/use-account-detail-sync-controls";
import { useAccountSyncToggle } from "@/components/settings/hooks/use-account-sync-toggle";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useAccountSyncWriteStore } from "@/stores/account-sync-write-store";
import { useUiStore } from "@/stores/ui-store";

const { updateAccountSyncMock } = vi.hoisted(() => ({ updateAccountSyncMock: vi.fn() }));

vi.mock("@/api/tauri-commands", () => ({
  listAccounts: vi.fn(),
  syncAccount: vi.fn(),
  updateAccountSync: updateAccountSyncMock,
}));

const account = { ...sampleAccounts[0], sync_enabled: true };

describe("useAccountSyncToggle", () => {
  beforeEach(() => {
    updateAccountSyncMock.mockReset();
    useUiStore.setState(useUiStore.getInitialState(), true);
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
