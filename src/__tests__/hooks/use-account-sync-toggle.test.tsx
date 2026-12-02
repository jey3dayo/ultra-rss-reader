import { Result } from "@praha/byethrow";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { createTestQueryClient } from "@tests/helpers/create-wrapper";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountSyncToggle } from "@/components/settings/hooks/use-account-sync-toggle";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

const { updateAccountSyncMock } = vi.hoisted(() => ({ updateAccountSyncMock: vi.fn() }));

vi.mock("@/api/tauri-commands", () => ({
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
