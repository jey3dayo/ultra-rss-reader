import * as v from "valibot";
import {
  MAX_COMMAND_HISTORY,
  MAX_COMMAND_HISTORY_ENTRY_LENGTH,
  MAX_COMMAND_HISTORY_STORAGE_LENGTH,
  MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS,
  MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT,
  MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_STORAGE_LENGTH,
  MAX_STORED_SUBSCRIPTION_REVIEW_ACCOUNTS,
  MAX_STORED_SUBSCRIPTION_REVIEW_FEEDS_PER_ACCOUNT,
  MAX_STORED_SUBSCRIPTION_REVIEW_STORAGE_LENGTH,
  SIDEBAR_EXPANDED_FOLDERS_STORAGE_VERSION,
  STORAGE_KEYS,
  SUBSCRIPTION_REVIEW_DECISIONS_STORAGE_VERSION,
} from "@/constants/storage";
import * as s from "@/schemas/validation";

const CONTROL_CHARACTER_RANGES = "\\u0000-\\u001F\\u007F-\\u009F";
const CONTROL_CHARACTERS_PATTERN = new RegExp(`[${CONTROL_CHARACTER_RANGES}]`, "g");
const storageGraphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function normalizeStoredIdentity(value: string): string {
  return value.replace(CONTROL_CHARACTERS_PATTERN, "").trim();
}

function truncateAtGraphemeBoundary(value: string, maxCodeUnits: number): string {
  if (value.length <= maxCodeUnits) {
    return value;
  }

  let truncated = "";

  for (const { segment } of storageGraphemeSegmenter.segment(value)) {
    if (truncated.length + segment.length > maxCodeUnits) {
      break;
    }
    truncated += segment;
  }

  return truncated;
}

function normalizeCommandHistoryEntry(value: string): string {
  return truncateAtGraphemeBoundary(normalizeStoredIdentity(value), MAX_COMMAND_HISTORY_ENTRY_LENGTH);
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectNormalizedUniqueStrings(
  values: readonly unknown[],
  normalize: (value: string) => string,
  maxEntries: number,
): string[] {
  const seen = new Set<string>();
  const entries: string[] = [];

  for (const value of values) {
    if (typeof value !== "string") {
      continue;
    }

    const normalizedValue = normalize(value);
    if (!normalizedValue || seen.has(normalizedValue)) {
      continue;
    }

    seen.add(normalizedValue);
    entries.push(normalizedValue);

    if (entries.length >= maxEntries) {
      break;
    }
  }

  return entries;
}

export const CommandHistoryStorageSchema = v.pipe(
  v.array(v.unknown()),
  v.transform((items) => collectNormalizedUniqueStrings(items, normalizeCommandHistoryEntry, MAX_COMMAND_HISTORY)),
);

function createStoredAccountEntryListSchema(maxAccounts: number, maxEntriesPerAccount: number) {
  return v.pipe(
    v.custom<Record<string, unknown>>(isUnknownRecord),
    v.transform((parsed): Record<string, string[]> => {
      const entries: Record<string, string[]> = Object.create(null);
      let accountCount = 0;

      for (const [accountId, entryIds] of Object.entries(parsed)) {
        const normalizedAccountId = normalizeStoredIdentity(accountId);
        if (!normalizedAccountId || !Array.isArray(entryIds)) {
          continue;
        }

        const normalizedEntryIds = collectNormalizedUniqueStrings(
          entryIds,
          normalizeStoredIdentity,
          maxEntriesPerAccount,
        );
        if (normalizedEntryIds.length === 0) {
          continue;
        }

        Object.defineProperty(entries, normalizedAccountId, {
          configurable: true,
          enumerable: true,
          value: normalizedEntryIds,
          writable: true,
        });
        accountCount += 1;

        if (accountCount >= maxAccounts) {
          break;
        }
      }

      return entries;
    }),
  );
}

export const StoredSidebarExpandedFoldersSchema = createStoredAccountEntryListSchema(
  MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS,
  MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT,
);

export type StoredSidebarExpandedFolders = v.InferOutput<typeof StoredSidebarExpandedFoldersSchema>;

export const StoredSidebarExpandedFoldersStorageSchema = s.strictObject({
  version: v.literal(SIDEBAR_EXPANDED_FOLDERS_STORAGE_VERSION),
  accounts: StoredSidebarExpandedFoldersSchema,
});

export const SidebarExpandedFoldersStorageVersionMarkerSchema = s.looseObject({ version: v.unknown() });

export type SidebarExpandedFoldersStorage = v.InferOutput<typeof StoredSidebarExpandedFoldersStorageSchema>;

export const StoredSubscriptionReviewDecisionsSchema = createStoredAccountEntryListSchema(
  MAX_STORED_SUBSCRIPTION_REVIEW_ACCOUNTS,
  MAX_STORED_SUBSCRIPTION_REVIEW_FEEDS_PER_ACCOUNT,
);

export type StoredSubscriptionReviewDecisions = v.InferOutput<typeof StoredSubscriptionReviewDecisionsSchema>;

export const StoredSubscriptionReviewDecisionsStorageSchema = s.strictObject({
  version: v.literal(SUBSCRIPTION_REVIEW_DECISIONS_STORAGE_VERSION),
  accounts: StoredSubscriptionReviewDecisionsSchema,
});

export type SubscriptionReviewDecisionsStorage = v.InferOutput<typeof StoredSubscriptionReviewDecisionsStorageSchema>;

const DatabaseRestoreStorageReconciliationPolicySchemaBase = s.strictObject({
  removeKeys: v.tuple([
    v.literal(STORAGE_KEYS.readingPosition),
    v.literal(STORAGE_KEYS.commandHistory),
    v.literal(STORAGE_KEYS.sidebarExpandedFolders),
    v.literal(STORAGE_KEYS.startupSyncLastTriggeredAt),
    v.literal(STORAGE_KEYS.subscriptionReviewDecisions),
  ]),
  retainKeys: v.tuple([v.literal(STORAGE_KEYS.theme), v.literal(STORAGE_KEYS.highestLaunchedVersion)]),
});

const DATABASE_RESTORE_STORAGE_RECONCILIATION_POLICY: v.InferInput<
  typeof DatabaseRestoreStorageReconciliationPolicySchemaBase
> = {
  removeKeys: [
    STORAGE_KEYS.readingPosition,
    STORAGE_KEYS.commandHistory,
    STORAGE_KEYS.sidebarExpandedFolders,
    STORAGE_KEYS.startupSyncLastTriggeredAt,
    STORAGE_KEYS.subscriptionReviewDecisions,
  ],
  retainKeys: [STORAGE_KEYS.theme, STORAGE_KEYS.highestLaunchedVersion],
};

export const DatabaseRestoreStorageReconciliationPolicySchema = v.optional(
  DatabaseRestoreStorageReconciliationPolicySchemaBase,
  DATABASE_RESTORE_STORAGE_RECONCILIATION_POLICY,
);

export const STORAGE_SCHEMA_CAPACITY_FIXTURES = {
  commandHistory: {
    storageKey: STORAGE_KEYS.commandHistory,
    schemaName: "CommandHistoryStorageSchema",
    fallbackOwner: "command history localStorage explicit cleanup",
    entryCountCap: MAX_COMMAND_HISTORY,
    entryLengthCap: MAX_COMMAND_HISTORY_ENTRY_LENGTH,
    rawJsonByteCap: MAX_COMMAND_HISTORY_STORAGE_LENGTH,
    unitPolicy: {
      entryCountCap: "entries",
      entryLengthCap:
        "UTF-16 code units after control-character stripping and trimming, truncated at grapheme boundaries",
      rawJsonByteCap: "JSON string length before parsing",
    },
  },
  sidebarExpandedFolders: {
    storageKey: STORAGE_KEYS.sidebarExpandedFolders,
    schemaName: "StoredSidebarExpandedFoldersSchema",
    fallbackOwner: "sidebar startup folder expansion localStorage cache recovery",
    accountEntryCountCap: MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS,
    folderEntryCountCap: MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT,
    rawJsonByteCap: MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_STORAGE_LENGTH,
    unitPolicy: {
      accountEntryCountCap: "account map entries after account id normalization",
      folderEntryCountCap: "folder id entries per account after folder id normalization",
      rawJsonByteCap: "JSON string length before parsing",
      controlCharacterPolicy: "strip C0, DEL, and C1 controls from account and folder ids before trimming",
      accountPruningPriority:
        "schema preserves insertion order and caps after normalization; storage writes insert the active account first before stale accounts",
    },
  },
  subscriptionReviewDecisions: {
    storageKey: STORAGE_KEYS.subscriptionReviewDecisions,
    schemaName: "StoredSubscriptionReviewDecisionsSchema",
    fallbackOwner: "subscription review store localStorage recovery",
    accountEntryCountCap: MAX_STORED_SUBSCRIPTION_REVIEW_ACCOUNTS,
    feedEntryCountCap: MAX_STORED_SUBSCRIPTION_REVIEW_FEEDS_PER_ACCOUNT,
    rawJsonByteCap: MAX_STORED_SUBSCRIPTION_REVIEW_STORAGE_LENGTH,
    unitPolicy: {
      accountEntryCountCap: "account map entries after account id normalization",
      feedEntryCountCap: "feed id entries per account after feed id normalization",
      rawJsonByteCap: "JSON string length before parsing",
      controlCharacterPolicy: "strip C0, DEL, and C1 controls from account and feed ids before trimming",
      accountPruningPriority:
        "schema preserves insertion order and caps after normalization; storage writes serialize the current in-memory decisions as-is",
    },
  },
} as const;

const localId = v.pipe(v.string(), v.minLength(1), v.regex(/^[^\p{Cc}]+$/u));
export const StoredFeedTagColorsSchema = v.array(
  v.strictTuple([localId, localId, v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/iu))]),
);

const StorageKeySchema = v.picklist([
  STORAGE_KEYS.readingPosition,
  STORAGE_KEYS.theme,
  STORAGE_KEYS.highestLaunchedVersion,
  STORAGE_KEYS.commandHistory,
  STORAGE_KEYS.sidebarExpandedFolders,
  STORAGE_KEYS.startupSyncLastTriggeredAt,
  STORAGE_KEYS.subscriptionReviewDecisions,
  STORAGE_KEYS.folderOrderConfirmations,
  STORAGE_KEYS.feedTagColors,
  STORAGE_KEYS.feedTagSyncWarnings,
  STORAGE_KEYS.feedTagSyncGlobalWarning,
]);

export const StorageCleanupPolicyConnectionsSchema = s.strictObject({
  settingsDataResetKeys: v.pipe(v.array(StorageKeySchema), v.readonly()),
  privateDataExportKeys: v.pipe(v.array(StorageKeySchema), v.readonly()),
});
