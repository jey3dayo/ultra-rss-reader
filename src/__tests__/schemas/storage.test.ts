import { is, parse, safeParse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import {
  MAX_COMMAND_HISTORY,
  MAX_COMMAND_HISTORY_ENTRY_LENGTH,
  MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS,
  MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT,
  STORAGE_CLEANUP_POLICY_CONNECTIONS,
  STORAGE_KEYS,
} from "@/constants/storage";
import {
  FeedTagSyncGlobalWarningSchema,
  FeedTagSyncWarningsSchema,
  serializeFeedTagSyncGlobalWarning,
  serializeFeedTagSyncWarnings,
} from "@/schemas/feed-tag-sync-warnings";
import {
  FolderOrderConfirmationsSchema,
  serializeFolderOrderConfirmations,
} from "@/schemas/folder-order-confirmations";
import { parseJsonWithSchemaOrNull } from "@/schemas/parse";
import { ReadingPositionSchema } from "@/schemas/reading-position";
import {
  CommandHistoryStorageSchema,
  DatabaseRestoreStorageReconciliationPolicySchema,
  SidebarExpandedFoldersStorageVersionMarkerSchema,
  STORAGE_SCHEMA_CAPACITY_FIXTURES,
  StorageCleanupPolicyConnectionsSchema,
  StoredSidebarExpandedFoldersSchema,
  StoredSubscriptionReviewDecisionsSchema,
} from "@/schemas/storage";

describe("storage schemas", () => {
  it("rejects private data, invalid anchors and unknown versions in a device-local reading position", () => {
    const position = {
      version: 1,
      accountId: "account",
      articleId: "article",
      selection: { type: "folder", folderId: "folder", feedTagIds: ["tag"] },
      viewMode: "unread",
      retained: true,
      anchor: { block: 2, fingerprint: 42, fraction: 0.2, gap: 0 },
    };
    expect(is(ReadingPositionSchema, position)).toBe(true);
    expect(is(ReadingPositionSchema, { ...position, version: 2 })).toBe(false);
    expect(is(ReadingPositionSchema, { ...position, selection: { ...position.selection, query: "private" } })).toBe(
      false,
    );
    expect(is(ReadingPositionSchema, { ...position, accountId: "https://example.com" })).toBe(false);
    expect(is(ReadingPositionSchema, { ...position, anchor: { ...position.anchor, fraction: 1.1 } })).toBe(false);
  });

  it("rejects arrays at the loose version-marker object boundary while preserving passthrough fields", () => {
    const arrayInput: unknown = [];

    expect(is(SidebarExpandedFoldersStorageVersionMarkerSchema, arrayInput)).toBe(false);
    expect(parse(SidebarExpandedFoldersStorageVersionMarkerSchema, { version: 2, extra: true })).toEqual({
      version: 2,
      extra: true,
    });
  });

  it("drops non-string and blank command history entries while preserving string order", () => {
    expect(
      parse(CommandHistoryStorageSchema, [
        "  feed:feed-1  ",
        null,
        { kind: "feed", id: "feed-2" },
        1,
        "",
        "   ",
        "\u0000",
        "action:open-settings",
      ]),
    ).toEqual(["feed:feed-1", "action:open-settings"]);
  });

  it("normalizes command history entries before applying de-duplication and size caps", () => {
    const oversizedEntry = `feed:${"x".repeat(MAX_COMMAND_HISTORY_ENTRY_LENGTH + 20)}`;

    expect(
      parse(CommandHistoryStorageSchema, [
        " feed:feed-1 ",
        "feed:feed-1",
        "action:\u0000open-settings",
        oversizedEntry,
      ]),
    ).toEqual(["feed:feed-1", "action:open-settings", oversizedEntry.slice(0, MAX_COMMAND_HISTORY_ENTRY_LENGTH)]);
  });

  it("truncates command history entries at grapheme boundaries within the UTF-16 length cap", () => {
    const combiningEntry = `${"x".repeat(MAX_COMMAND_HISTORY_ENTRY_LENGTH - 1)}e\u0301`;
    const emojiEntry = `${"y".repeat(MAX_COMMAND_HISTORY_ENTRY_LENGTH - 1)}😀`;

    expect(parse(CommandHistoryStorageSchema, [combiningEntry, emojiEntry])).toEqual([
      "x".repeat(MAX_COMMAND_HISTORY_ENTRY_LENGTH - 1),
      "y".repeat(MAX_COMMAND_HISTORY_ENTRY_LENGTH - 1),
    ]);
  });

  it("caps persisted command history entries at the storage boundary", () => {
    const entries = Array.from({ length: MAX_COMMAND_HISTORY + 5 }, (_, index) => ` item-${index} `);

    expect(parse(CommandHistoryStorageSchema, entries)).toEqual(
      entries.slice(0, MAX_COMMAND_HISTORY).map((entry) => entry.trim()),
    );
  });

  it("keeps command history root failures as typed parse failures for caller fallback", () => {
    const result = safeParse(CommandHistoryStorageSchema, {
      0: "action:open-settings",
    });

    expect(result.success).toBe(false);
    expect(STORAGE_SCHEMA_CAPACITY_FIXTURES.commandHistory.fallbackOwner).toBe(
      "command history localStorage explicit cleanup",
    );
    expect(parseJsonWithSchemaOrNull('{"0":"action:open-settings"}', CommandHistoryStorageSchema) ?? []).toEqual([]);
    expect(parseJsonWithSchemaOrNull("not-json", CommandHistoryStorageSchema) ?? []).toEqual([]);
  });

  it("keeps account folder expansion maps while dropping invalid entries", () => {
    const parsed = parse(StoredSidebarExpandedFoldersSchema, {
      " account-1 ": [" folder-1 ", 42, "folder-2", null, "folder-1", "folder-2", "folder-3"],
      "account-2": "folder-3",
      "account-3": ["folder-2", "folder-4", "folder-2"],
      "account-4": { folderId: "folder-5" },
      " ": ["folder-6"],
      "account-5": [" ", "\u0000"],
    });

    expect(parsed).toEqual({
      "account-1": ["folder-1", "folder-2", "folder-3"],
      "account-3": ["folder-2", "folder-4"],
    });
    expect(Object.getPrototypeOf(parsed)).toBeNull();
  });

  it("normalizes sidebar expansion maps without exposing prototype keys", () => {
    const raw: Record<string, unknown> = Object.create(null);
    Object.defineProperty(raw, "__proto__", {
      configurable: true,
      enumerable: true,
      value: ["folder-proto"],
      writable: true,
    });
    Object.defineProperty(raw, "constructor", {
      configurable: true,
      enumerable: true,
      value: ["folder-constructor"],
      writable: true,
    });
    raw["account-\u0085id"] = ["folder-\u009fid", "folder-\u0000id"];

    const parsed = parse(StoredSidebarExpandedFoldersSchema, raw);

    expect(Object.getPrototypeOf(parsed)).toBeNull();
    expect(Object.getOwnPropertyDescriptor(parsed, "__proto__")).toMatchObject({
      enumerable: true,
      value: ["folder-proto"],
    });
    expect(parsed.constructor).toEqual(["folder-constructor"]);
    expect(parsed["account-id"]).toEqual(["folder-id"]);
    expect(Object.prototype).not.toHaveProperty("folder-proto");
  });

  it("documents sidebar expansion account pruning as insertion-order based", () => {
    const entries = Array.from({ length: MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS + 1 }, (_, index): [string, string[]] => [
      index === 0 ? "active-account" : `stale-account-${index}`,
      [`folder-${index}`],
    ]);

    const parsed = parse(StoredSidebarExpandedFoldersSchema, Object.fromEntries(entries));

    expect(Object.keys(parsed)).toEqual(
      entries.slice(0, MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS).map(([accountId]) => accountId),
    );
    expect(parsed["active-account"]).toEqual(["folder-0"]);
    expect(parsed[`stale-account-${MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS}`]).toBeUndefined();
  });

  it("caps oversized sidebar expansion maps at the storage boundary", () => {
    const folderIds = Array.from(
      { length: MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT + 5 },
      (_, index) => `folder-${index}`,
    );
    const entries = Array.from({ length: MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS + 5 }, (_, index): [string, string[]] => [
      `account-${index}`,
      folderIds,
    ]);

    const parsed = parse(StoredSidebarExpandedFoldersSchema, Object.fromEntries(entries));

    expect(Object.keys(parsed)).toEqual(
      entries.slice(0, MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS).map(([accountId]) => accountId),
    );
    expect(parsed["account-0"]).toEqual(folderIds.slice(0, MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT));
  });

  it("keeps sidebar expansion root failures as typed parse failures for caller fallback", () => {
    const result = safeParse(StoredSidebarExpandedFoldersSchema, ["folder-1"]);

    expect(result.success).toBe(false);
    expect(STORAGE_SCHEMA_CAPACITY_FIXTURES.sidebarExpandedFolders.fallbackOwner).toBe(
      "sidebar startup folder expansion localStorage cache recovery",
    );
    expect(parseJsonWithSchemaOrNull('["folder-1"]', StoredSidebarExpandedFoldersSchema) ?? {}).toEqual({});
    expect(parseJsonWithSchemaOrNull("not-json", StoredSidebarExpandedFoldersSchema) ?? {}).toEqual({});
  });

  it("only retains valid account confirmations written in the supported storage version", () => {
    const saved = serializeFolderOrderConfirmations(["account-1"]);
    expect(parseJsonWithSchemaOrNull(saved ?? "", FolderOrderConfirmationsSchema)?.accountIds).toEqual(["account-1"]);
    expect(
      parseJsonWithSchemaOrNull('{"version":2,"accountIds":["account-1"]}', FolderOrderConfirmationsSchema),
    ).toBeNull();
    expect(serializeFolderOrderConfirmations(["account-1", ""])).toBeNull();
  });

  it("keeps feed tag sync account warnings in strict v1 and stores the global warning separately", () => {
    expect(parseJsonWithSchemaOrNull('{"version":1,"accountIds":["account-1"]}', FeedTagSyncWarningsSchema)).toEqual({
      version: 1,
      accountIds: ["account-1"],
    });
    expect(is(FeedTagSyncWarningsSchema, { version: 1, accountIds: ["account-1"], globalWarning: true })).toBe(false);
    expect(is(FeedTagSyncWarningsSchema, { version: 1, accountIds: ["account-1", "account-1"] })).toBe(false);
    expect(is(FeedTagSyncWarningsSchema, { version: 2, accountIds: ["account-1"] })).toBe(false);
    expect(JSON.parse(serializeFeedTagSyncWarnings(["account-1"]) ?? "{}")).toEqual({
      version: 1,
      accountIds: ["account-1"],
    });
    expect(serializeFeedTagSyncWarnings(["account-1", ""])).toBeNull();
    expect(is(FeedTagSyncGlobalWarningSchema, { version: 1, unresolved: true })).toBe(true);
    expect(is(FeedTagSyncGlobalWarningSchema, { version: 1, unresolved: false })).toBe(false);
    expect(is(FeedTagSyncGlobalWarningSchema, { version: 2, unresolved: true })).toBe(false);
    expect(is(FeedTagSyncGlobalWarningSchema, { version: 1, unresolved: true, extra: true })).toBe(false);
    expect(JSON.parse(serializeFeedTagSyncGlobalWarning() ?? "{}")).toEqual({
      version: 1,
      unresolved: true,
    });
  });

  it("validates storage cleanup policy connections for settings reset and private export", () => {
    expect(
      safeParse(StorageCleanupPolicyConnectionsSchema, {
        settingsDataResetKeys: ["unknown"],
        privateDataExportKeys: [STORAGE_KEYS.theme],
      }).success,
    ).toBe(false);
    expect(
      safeParse(StorageCleanupPolicyConnectionsSchema, {
        ...STORAGE_CLEANUP_POLICY_CONNECTIONS,
        futureStoragePolicy: [STORAGE_KEYS.theme],
      }).success,
    ).toBe(false);
  });

  it("keeps account review decision maps while dropping invalid entries", () => {
    const parsed = parse(StoredSubscriptionReviewDecisionsSchema, {
      " account-1 ": [" feed-1 ", 42, "feed-2", null, "feed-1"],
      "account-2": "feed-3",
      "account-3": ["feed-2", "feed-4", "feed-2"],
      " ": ["feed-6"],
      "account-4": [" ", "\u0000"],
    });

    expect(parsed).toEqual({
      "account-1": ["feed-1", "feed-2"],
      "account-3": ["feed-2", "feed-4"],
    });
    expect(Object.getPrototypeOf(parsed)).toBeNull();
  });

  it("fixes DB restore localStorage reconciliation to DB-derived user-clearable keys", () => {
    expect(parse(DatabaseRestoreStorageReconciliationPolicySchema, undefined as unknown)).toEqual({
      removeKeys: [
        STORAGE_KEYS.readingPosition,
        STORAGE_KEYS.commandHistory,
        STORAGE_KEYS.sidebarExpandedFolders,
        STORAGE_KEYS.startupSyncLastTriggeredAt,
        STORAGE_KEYS.subscriptionReviewDecisions,
      ],
      retainKeys: [STORAGE_KEYS.theme, STORAGE_KEYS.highestLaunchedVersion],
    });

    expect(
      safeParse(DatabaseRestoreStorageReconciliationPolicySchema, {
        removeKeys: [STORAGE_KEYS.theme],
        retainKeys: [STORAGE_KEYS.commandHistory],
      }).success,
    ).toBe(false);
  });
});
