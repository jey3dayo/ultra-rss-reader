import { Result } from "@praha/byethrow";
import { QueryClient } from "@tanstack/react-query";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { installNodeTestStorage } from "@tests/helpers/node-test-storage";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { runFeedTagSync } from "@/api/tauri-commands/feed-tag-sync";
import { STORAGE_KEYS } from "@/constants/storage";
import { syncFeedTags } from "@/hooks/use-feed-tag-sync";
import { queryKeys } from "@/lib/query/query-invalidation";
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

const nodeTestStorage = installNodeTestStorage();

function storedWarnings() {
  const raw = localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings);
  return raw === null ? null : JSON.parse(raw);
}

function storedGlobalWarning() {
  const raw = localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning);
  return raw === null ? null : JSON.parse(raw);
}

async function flushPromises() {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

describe("feed tag sync warnings", () => {
  afterAll(() => {
    nodeTestStorage.restore();
  });

  beforeEach(() => {
    localStorage.clear();
    useFeedTagSyncWarningStore.setState({ accountIds: new Set(), globalWarning: false });
    vi.mocked(runFeedTagSync).mockReset();
    recordNotificationHistoryEntryMock.mockReset();
    recordNotificationHistoryEntryMock.mockResolvedValue(Result.succeed(null));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createClientWithAccounts() {
    const client = new QueryClient();
    const accounts = createSampleAccounts();
    accounts.push({ ...accounts[1], id: "acc-3", name: "Third" });
    client.setQueryData(queryKeys.accounts.root, accounts);
    return client;
  }

  it("marks only the failed account in a mixed batch and persists its warning", async () => {
    const client = createClientWithAccounts();
    vi.mocked(runFeedTagSync).mockResolvedValueOnce(
      Result.succeed([
        { account_id: "acc-1", failed: true, rejected: 0, changed: false },
        { account_id: "acc-2", failed: false, rejected: 0, changed: true },
      ]),
    );

    await syncFeedTags(client);
    await flushPromises();

    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(storedWarnings()).toEqual({ version: 1, accountIds: ["acc-1"] });
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledWith(
      expect.objectContaining({ severity: "warning", accountName: "Local" }),
    );
    client.clear();
  });

  it("warns for rejected and failed accounts and clears warnings on fully successful sync", async () => {
    const client = createClientWithAccounts();
    vi.mocked(runFeedTagSync).mockResolvedValueOnce(
      Result.succeed([
        { account_id: "acc-1", failed: false, rejected: 0, changed: false },
        { account_id: "acc-2", failed: false, rejected: 1, changed: false },
        { account_id: "acc-3", failed: true, rejected: 0, changed: false },
      ]),
    );

    await syncFeedTags(client);
    await flushPromises();

    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-2", "acc-3"]);
    expect(storedWarnings()).toEqual({ version: 1, accountIds: ["acc-2", "acc-3"] });
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(2);
    expect(recordNotificationHistoryEntryMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ severity: "warning", accountName: "FreshRSS" }),
    );
    expect(recordNotificationHistoryEntryMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ severity: "warning", accountName: "Third" }),
    );

    vi.mocked(runFeedTagSync).mockResolvedValueOnce(
      Result.succeed([
        { account_id: "acc-2", failed: false, rejected: 0, changed: false },
        { account_id: "acc-3", failed: false, rejected: 0, changed: false },
      ]),
    );
    await syncFeedTags(client);
    await flushPromises();

    expect(useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(storedWarnings()).toBeNull();
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(2);
    client.clear();
  });

  it("writes history once across retries and records again after resolve then recurrence", async () => {
    const client = createClientWithAccounts();
    vi.mocked(runFeedTagSync).mockImplementation(async () =>
      Result.succeed([{ account_id: "acc-1", failed: true, rejected: 0, changed: false }]),
    );

    await syncFeedTags(client);
    await syncFeedTags(client);
    await flushPromises();

    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);

    vi.mocked(runFeedTagSync).mockResolvedValueOnce(
      Result.succeed([{ account_id: "acc-1", failed: false, rejected: 0, changed: true }]),
    );
    await syncFeedTags(client);
    await flushPromises();

    expect(useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(storedWarnings()).toBeNull();
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);

    await syncFeedTags(client);
    await flushPromises();

    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(2);
    client.clear();
  });

  it("keeps the warning when history recording fails and does not duplicate it on retry", async () => {
    const client = createClientWithAccounts();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    recordNotificationHistoryEntryMock.mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "record failed" }),
    );
    vi.mocked(runFeedTagSync).mockResolvedValue(
      Result.succeed([{ account_id: "acc-1", failed: true, rejected: 0, changed: false }]),
    );

    await syncFeedTags(client);
    await syncFeedTags(client);
    await flushPromises();

    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(storedWarnings()).toEqual({ version: 1, accountIds: ["acc-1"] });
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();
    client.clear();
  });

  it("keeps the warning when history recording rejects", async () => {
    const client = createClientWithAccounts();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    recordNotificationHistoryEntryMock.mockRejectedValueOnce(new Error("ipc unavailable"));
    vi.mocked(runFeedTagSync).mockResolvedValue(
      Result.succeed([{ account_id: "acc-1", failed: true, rejected: 0, changed: false }]),
    );

    await syncFeedTags(client);
    await flushPromises();

    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(storedWarnings()).toEqual({ version: 1, accountIds: ["acc-1"] });
    expect(consoleError).toHaveBeenCalled();
    client.clear();
  });

  it("marks a global warning without changing account warnings when the sync command fails without account results", async () => {
    const client = createClientWithAccounts();
    useFeedTagSyncWarningStore.getState().markUnresolved("acc-1");
    vi.mocked(runFeedTagSync).mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "command failed" }));

    await syncFeedTags(client);
    await flushPromises();

    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(useFeedTagSyncWarningStore.getState().globalWarning).toBe(true);
    expect(storedWarnings()).toEqual({ version: 1, accountIds: ["acc-1"] });
    expect(storedGlobalWarning()).toEqual({ version: 1, unresolved: true });
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledWith({
      severity: "warning",
      message: expect.any(String),
    });
    expect(recordNotificationHistoryEntryMock.mock.calls[0]?.[0]).not.toHaveProperty("accountName");
    client.clear();
  });

  it("treats a rejected command call as a global incident without attributing an account", async () => {
    const client = createClientWithAccounts();
    vi.mocked(runFeedTagSync).mockRejectedValueOnce(new Error("ipc unavailable"));

    await syncFeedTags(client);
    await flushPromises();

    expect(useFeedTagSyncWarningStore.getState().globalWarning).toBe(true);
    expect(useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(storedWarnings()).toBeNull();
    expect(storedGlobalWarning()).toEqual({ version: 1, unresolved: true });
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);
    expect(recordNotificationHistoryEntryMock.mock.calls[0]?.[0]).not.toHaveProperty("accountName");
    client.clear();
  });

  it("records one global history entry per unresolved incident and resolves it on empty success", async () => {
    const client = createClientWithAccounts();
    vi.mocked(runFeedTagSync).mockResolvedValue(Result.fail({ type: "UserVisible", message: "command failed" }));

    await syncFeedTags(client);
    await syncFeedTags(client);
    await flushPromises();

    expect(useFeedTagSyncWarningStore.getState().globalWarning).toBe(true);
    expect(useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(storedWarnings()).toBeNull();
    expect(storedGlobalWarning()).toEqual({ version: 1, unresolved: true });
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);

    vi.mocked(runFeedTagSync).mockResolvedValueOnce(Result.succeed([]));
    await syncFeedTags(client);
    await flushPromises();

    expect(useFeedTagSyncWarningStore.getState().globalWarning).toBe(false);
    expect(storedWarnings()).toBeNull();
    expect(storedGlobalWarning()).toBeNull();
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(1);

    await syncFeedTags(client);
    await flushPromises();

    expect(useFeedTagSyncWarningStore.getState().globalWarning).toBe(true);
    expect(storedGlobalWarning()).toEqual({ version: 1, unresolved: true });
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(2);
    client.clear();
  });

  it("resolves the global warning on a nonempty successful result while keeping account outcomes separate", async () => {
    const client = createClientWithAccounts();
    vi.mocked(runFeedTagSync).mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "command failed" }));

    await syncFeedTags(client);
    await flushPromises();
    expect(useFeedTagSyncWarningStore.getState().globalWarning).toBe(true);
    expect(storedGlobalWarning()).toEqual({ version: 1, unresolved: true });

    vi.mocked(runFeedTagSync).mockResolvedValueOnce(
      Result.succeed([{ account_id: "acc-1", failed: true, rejected: 0, changed: false }]),
    );
    await syncFeedTags(client);
    await flushPromises();

    expect(useFeedTagSyncWarningStore.getState().globalWarning).toBe(false);
    expect([...useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(storedWarnings()).toEqual({ version: 1, accountIds: ["acc-1"] });
    expect(storedGlobalWarning()).toBeNull();
    expect(recordNotificationHistoryEntryMock).toHaveBeenCalledTimes(2);
    expect(recordNotificationHistoryEntryMock.mock.calls[0]?.[0]).not.toHaveProperty("accountName");
    expect(recordNotificationHistoryEntryMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ severity: "warning", accountName: "Local" }),
    );
    client.clear();
  });
});
