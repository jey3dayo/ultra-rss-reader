import { installNodeTestStorage } from "@tests/helpers/node-test-storage";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH, STORAGE_KEYS } from "@/constants/storage";

const nodeTestStorage = installNodeTestStorage();

async function importFreshWarningStore() {
  vi.resetModules();
  return import("@/stores/feed-tag-sync-warning-store");
}

describe("feed tag sync warning store persistence", () => {
  afterAll(() => {
    nodeTestStorage.restore();
  });

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists unresolved accounts across reloads and clears storage after resolution", async () => {
    const first = await importFreshWarningStore();
    const firstStore = first.useFeedTagSyncWarningStore;

    expect(firstStore.getState().accountIds.size).toBe(0);
    expect(firstStore.getState().markUnresolved("acc-1")).toBe(true);
    expect(firstStore.getState().markUnresolved("acc-1")).toBe(false);
    expect(firstStore.getState().markUnresolved("acc-2")).toBe(true);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings) ?? "{}")).toEqual({
      version: 1,
      accountIds: ["acc-1", "acc-2"],
    });

    const second = await importFreshWarningStore();
    const secondStore = second.useFeedTagSyncWarningStore;
    expect([...secondStore.getState().accountIds]).toEqual(["acc-1", "acc-2"]);

    secondStore.getState().resolve("acc-1");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings) ?? "{}")).toEqual({
      version: 1,
      accountIds: ["acc-2"],
    });

    const third = await importFreshWarningStore();
    const thirdStore = third.useFeedTagSyncWarningStore;
    expect([...thirdStore.getState().accountIds]).toEqual(["acc-2"]);

    thirdStore.getState().resolve("acc-2");
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBeNull();

    const fourth = await importFreshWarningStore();
    expect(fourth.useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["unknown version", JSON.stringify({ version: 2, accountIds: ["acc-1"] })],
    ["wrong shape", JSON.stringify({ version: 1, accounts: ["acc-1"] })],
    ["duplicate ids", JSON.stringify({ version: 1, accountIds: ["acc-1", "acc-1"] })],
    ["url-like id", JSON.stringify({ version: 1, accountIds: ["https://example.test"] })],
    [
      "oversized payload",
      JSON.stringify({
        version: 1,
        accountIds: Array.from({ length: MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH + 1 }, () => "a"),
      }),
    ],
  ])("ignores and removes malformed stored data: %s", async (_label, raw) => {
    localStorage.setItem(STORAGE_KEYS.feedTagSyncWarnings, raw);

    const fresh = await importFreshWarningStore();

    expect(fresh.useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBeNull();
  });

  it("removes a deleted account's warning", async () => {
    const fresh = await importFreshWarningStore();
    const freshUi = await import("@/stores/ui-store");
    const warningStore = fresh.useFeedTagSyncWarningStore;
    warningStore.getState().markUnresolved("acc-1");
    warningStore.getState().markUnresolved("acc-2");

    freshUi.useUiStore.getState().handleAccountDeleted("acc-1", ["acc-2"]);

    expect([...warningStore.getState().accountIds]).toEqual(["acc-2"]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings) ?? "{}")).toEqual({
      version: 1,
      accountIds: ["acc-2"],
    });
  });

  it("starts empty when reading storage throws and still tracks warnings in memory", async () => {
    localStorage.setItem(STORAGE_KEYS.feedTagSyncWarnings, JSON.stringify({ version: 1, accountIds: ["acc-1"] }));
    const getItem = nodeTestStorage.localStorage.getItem.bind(nodeTestStorage.localStorage);
    vi.spyOn(nodeTestStorage.localStorage, "getItem").mockImplementation((key) => {
      if (key === STORAGE_KEYS.feedTagSyncWarnings) throw new Error("storage unavailable");
      return getItem(key);
    });

    const fresh = await importFreshWarningStore();

    expect(fresh.useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(fresh.useFeedTagSyncWarningStore.getState().markUnresolved("acc-2")).toBe(true);
    expect([...fresh.useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-2"]);
  });

  it("keeps warnings in memory when persisting or removing fails", async () => {
    const fresh = await importFreshWarningStore();
    const warningStore = fresh.useFeedTagSyncWarningStore;
    const setItem = vi.spyOn(nodeTestStorage.localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    warningStore.getState().markUnresolved("acc-1");
    expect([...warningStore.getState().accountIds]).toEqual(["acc-1"]);

    setItem.mockRestore();
    vi.spyOn(nodeTestStorage.localStorage, "removeItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });

    warningStore.getState().resolve("acc-1");
    expect(warningStore.getState().accountIds.size).toBe(0);
  });
});
