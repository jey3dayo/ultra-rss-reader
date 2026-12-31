import { installNodeTestStorage } from "@tests/helpers/node-test-storage";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH, STORAGE_KEYS } from "@/constants/storage";
import { FeedTagSyncWarningsSchema } from "@/schemas/feed-tag-sync-warnings";
import { parseJsonWithSchemaOrNull } from "@/schemas/parse";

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
  ])("ignores and removes malformed account warning data: %s", async (_label, raw) => {
    localStorage.setItem(STORAGE_KEYS.feedTagSyncWarnings, raw);

    const fresh = await importFreshWarningStore();

    expect(fresh.useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(fresh.useFeedTagSyncWarningStore.getState().globalWarning).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBeNull();
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["unknown version", JSON.stringify({ version: 2, unresolved: true })],
    ["wrong shape", JSON.stringify({ version: 1, warning: true })],
    ["resolved flag", JSON.stringify({ version: 1, unresolved: false })],
    [
      "oversized payload",
      JSON.stringify({
        version: 1,
        unresolved: true,
        padding: "x".repeat(MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH),
      }),
    ],
  ])("ignores and removes malformed global warning data without touching account warnings: %s", async (_label, raw) => {
    const accountPayload = JSON.stringify({ version: 1, accountIds: ["acc-1"] });
    localStorage.setItem(STORAGE_KEYS.feedTagSyncWarnings, accountPayload);
    localStorage.setItem(STORAGE_KEYS.feedTagSyncGlobalWarning, raw);

    const fresh = await importFreshWarningStore();

    expect([...fresh.useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(fresh.useFeedTagSyncWarningStore.getState().globalWarning).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBe(accountPayload);
  });

  it("persists the global warning separately from account warnings and clears it after resolution", async () => {
    const first = await importFreshWarningStore();
    const firstStore = first.useFeedTagSyncWarningStore;

    expect(firstStore.getState().globalWarning).toBe(false);
    expect(firstStore.getState().markGlobalUnresolved()).toBe(true);
    expect(firstStore.getState().markGlobalUnresolved()).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning) ?? "{}")).toEqual({
      version: 1,
      unresolved: true,
    });

    expect(firstStore.getState().markUnresolved("acc-1")).toBe(true);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings) ?? "{}")).toEqual({
      version: 1,
      accountIds: ["acc-1"],
    });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning) ?? "{}")).toEqual({
      version: 1,
      unresolved: true,
    });

    const second = await importFreshWarningStore();
    const secondStore = second.useFeedTagSyncWarningStore;
    expect(secondStore.getState().globalWarning).toBe(true);
    expect([...secondStore.getState().accountIds]).toEqual(["acc-1"]);

    secondStore.getState().resolveGlobal();
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning)).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings) ?? "{}")).toEqual({
      version: 1,
      accountIds: ["acc-1"],
    });

    const third = await importFreshWarningStore();
    expect(third.useFeedTagSyncWarningStore.getState().globalWarning).toBe(false);
    expect([...third.useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-1"]);

    third.useFeedTagSyncWarningStore.getState().resolve("acc-1");
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBeNull();
  });

  it("keeps the v1 account warning payload readable by older builds while storing the global warning separately", async () => {
    const legacyPayload = JSON.stringify({ version: 1, accountIds: ["acc-1", "acc-2"] });
    localStorage.setItem(STORAGE_KEYS.feedTagSyncWarnings, legacyPayload);

    const fresh = await importFreshWarningStore();
    const store = fresh.useFeedTagSyncWarningStore;
    expect([...store.getState().accountIds]).toEqual(["acc-1", "acc-2"]);
    expect(store.getState().globalWarning).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBe(legacyPayload);

    store.getState().markGlobalUnresolved();
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBe(legacyPayload);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning) ?? "{}")).toEqual({
      version: 1,
      unresolved: true,
    });

    const olderBuildPayload = JSON.stringify({ version: 1, accountIds: ["acc-2"] });
    localStorage.setItem(STORAGE_KEYS.feedTagSyncWarnings, olderBuildPayload);
    const afterDowngradeWrite = await importFreshWarningStore();
    const downgradedStore = afterDowngradeWrite.useFeedTagSyncWarningStore;
    expect([...downgradedStore.getState().accountIds]).toEqual(["acc-2"]);
    expect(downgradedStore.getState().globalWarning).toBe(true);
    expect(parseJsonWithSchemaOrNull(olderBuildPayload, FeedTagSyncWarningsSchema)).toEqual({
      version: 1,
      accountIds: ["acc-2"],
    });

    downgradedStore.getState().resolveGlobal();
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBe(olderBuildPayload);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning)).toBeNull();
  });

  it("keeps the global warning when an account warning is resolved or its account is deleted", async () => {
    const fresh = await importFreshWarningStore();
    const freshUi = await import("@/stores/ui-store");
    const warningStore = fresh.useFeedTagSyncWarningStore;
    warningStore.getState().markGlobalUnresolved();
    warningStore.getState().markUnresolved("acc-1");
    warningStore.getState().resolve("acc-1");
    warningStore.getState().markUnresolved("acc-2");

    freshUi.useUiStore.getState().handleAccountDeleted("acc-2", ["acc-1"]);

    expect(warningStore.getState().globalWarning).toBe(true);
    expect(localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings)).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.feedTagSyncGlobalWarning) ?? "{}")).toEqual({
      version: 1,
      unresolved: true,
    });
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
    localStorage.setItem(STORAGE_KEYS.feedTagSyncGlobalWarning, JSON.stringify({ version: 1, unresolved: true }));
    const getItem = nodeTestStorage.localStorage.getItem.bind(nodeTestStorage.localStorage);
    vi.spyOn(nodeTestStorage.localStorage, "getItem").mockImplementation((key) => {
      if (key === STORAGE_KEYS.feedTagSyncWarnings || key === STORAGE_KEYS.feedTagSyncGlobalWarning) {
        throw new Error("storage unavailable");
      }
      return getItem(key);
    });

    const fresh = await importFreshWarningStore();

    expect(fresh.useFeedTagSyncWarningStore.getState().accountIds.size).toBe(0);
    expect(fresh.useFeedTagSyncWarningStore.getState().globalWarning).toBe(false);
    expect(fresh.useFeedTagSyncWarningStore.getState().markUnresolved("acc-2")).toBe(true);
    expect([...fresh.useFeedTagSyncWarningStore.getState().accountIds]).toEqual(["acc-2"]);
    expect(fresh.useFeedTagSyncWarningStore.getState().markGlobalUnresolved()).toBe(true);
    expect(fresh.useFeedTagSyncWarningStore.getState().globalWarning).toBe(true);
  });

  it("keeps warnings in memory when persisting or removing fails", async () => {
    const fresh = await importFreshWarningStore();
    const warningStore = fresh.useFeedTagSyncWarningStore;
    const setItem = vi.spyOn(nodeTestStorage.localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    warningStore.getState().markUnresolved("acc-1");
    warningStore.getState().markGlobalUnresolved();
    expect([...warningStore.getState().accountIds]).toEqual(["acc-1"]);
    expect(warningStore.getState().globalWarning).toBe(true);

    setItem.mockRestore();
    vi.spyOn(nodeTestStorage.localStorage, "removeItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });

    warningStore.getState().resolve("acc-1");
    warningStore.getState().resolveGlobal();
    expect(warningStore.getState().accountIds.size).toBe(0);
    expect(warningStore.getState().globalWarning).toBe(false);
  });
});
