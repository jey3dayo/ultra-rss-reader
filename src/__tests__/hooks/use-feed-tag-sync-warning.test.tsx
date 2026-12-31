import { Result } from "@praha/byethrow";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { configureFeedTagSync, getFeedTagSync } from "@/api/tauri-commands/feed-tag-sync";
import { useFeedTagSync } from "@/hooks/use-feed-tag-sync";
import { useFeedTagSyncWarningStore } from "@/stores/feed-tag-sync-warning-store";

const { recordNotificationHistoryEntryMock } = vi.hoisted(() => ({
  recordNotificationHistoryEntryMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  recordNotificationHistoryEntry: recordNotificationHistoryEntryMock,
}));

vi.mock("@/api/tauri-commands/feed-tag-sync", () => ({
  configureFeedTagSync: vi.fn(),
  getFeedTagSync: vi.fn(),
  getLocalMcpAccess: vi.fn(),
  runFeedTagSync: vi.fn(),
  setLocalMcpOrganizationAccess: vi.fn(),
  setLocalMcpReadAccess: vi.fn(),
}));

const idleStatus = {
  configured: true,
  enabled: true,
  changes: [],
  report: { conflicts: [], local_conflicts: [], unmatched: 0 },
};

describe("useFeedTagSync warning resolution", () => {
  beforeEach(() => {
    localStorage.clear();
    useFeedTagSyncWarningStore.setState({ accountIds: new Set(), globalWarning: false });
    recordNotificationHistoryEntryMock.mockReset();
    recordNotificationHistoryEntryMock.mockResolvedValue(Result.succeed(null));
    vi.mocked(getFeedTagSync).mockReset();
    vi.mocked(getFeedTagSync).mockResolvedValue(Result.succeed(idleStatus));
    vi.mocked(configureFeedTagSync).mockReset();
    vi.mocked(configureFeedTagSync).mockResolvedValue(Result.succeed(true));
  });

  it("clears the warning on successful pause and disconnect but keeps it after a failed pause", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useFeedTagSync("acc-2"), { wrapper });
    await waitFor(() => expect(result.current.status).toEqual(idleStatus));

    useFeedTagSyncWarningStore.getState().markUnresolved("acc-2");
    act(() => result.current.change({ action: "pause" }));
    await waitFor(() => expect(useFeedTagSyncWarningStore.getState().accountIds.has("acc-2")).toBe(false));

    useFeedTagSyncWarningStore.getState().markUnresolved("acc-2");
    act(() => result.current.change({ action: "disconnect" }));
    await waitFor(() => expect(useFeedTagSyncWarningStore.getState().accountIds.has("acc-2")).toBe(false));

    useFeedTagSyncWarningStore.getState().markUnresolved("acc-2");
    vi.mocked(configureFeedTagSync).mockResolvedValueOnce(Result.succeed(false));
    act(() => result.current.change({ action: "pause" }));
    await waitFor(() => expect(configureFeedTagSync).toHaveBeenCalledTimes(3));
    await act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
    });

    expect(useFeedTagSyncWarningStore.getState().accountIds.has("acc-2")).toBe(true);
  });
});
