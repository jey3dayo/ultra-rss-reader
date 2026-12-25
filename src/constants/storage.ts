export const STORAGE_KEYS = {
  readingPosition: "ultra-rss:reading-position",
  theme: "ultra-rss:theme",
  highestLaunchedVersion: "ultra-rss:highest-launched-version",
  commandHistory: "ultra-rss:command-history",
  sidebarExpandedFolders: "ultra-rss:sidebar-expanded-folders",
  startupSyncLastTriggeredAt: "ultra-rss:startup-sync-last-triggered-at",
  subscriptionReviewDecisions: "ultra-rss:subscription-review-decisions",
  folderOrderConfirmations: "ultra-rss:folder-order-confirmations",
  feedTagColors: "ultra-rss:feed-tag-colors",
  feedTagSyncWarnings: "ultra-rss:feed-tag-sync-warnings",
  feedTagSyncGlobalWarning: "ultra-rss:feed-tag-sync-global-warning",
} as const;
type StorageKeyName = keyof typeof STORAGE_KEYS;
export type StorageKey = (typeof STORAGE_KEYS)[StorageKeyName];

type StorageKeySchemaPolicy =
  | "reading-position-json"
  | "theme-preference"
  | "stable-version"
  | "command-history-json"
  | "sidebar-expanded-folders-json"
  | "startup-sync-timestamp"
  | "subscription-review-decisions-json"
  | "folder-order-confirmations-json"
  | "feed-tag-colors-json"
  | "feed-tag-sync-warnings-json"
  | "feed-tag-sync-global-warning-json";
export type StorageKeyCleanupPolicy = "device-only" | "mirror-retained" | "user-clearable" | "startup-window-expiring";
type StorageKeyOwner =
  | "reading-position"
  | "preferences-store"
  | "upgrade-notice"
  | "command-palette-history"
  | "sidebar-startup-folder-expansion"
  | "startup-sync-storage"
  | "subscription-review-store"
  | "folder-order-confirmation"
  | "feed-tag-colors"
  | "feed-tag-sync-warnings";

const STORAGE_KEY_POLICIES = {
  readingPosition: {
    owner: "reading-position",
    schema: "reading-position-json",
    cleanup: "device-only",
  },
  theme: {
    owner: "preferences-store",
    schema: "theme-preference",
    cleanup: "mirror-retained",
  },
  highestLaunchedVersion: {
    owner: "upgrade-notice",
    schema: "stable-version",
    cleanup: "mirror-retained",
  },
  commandHistory: {
    owner: "command-palette-history",
    schema: "command-history-json",
    cleanup: "user-clearable",
  },
  sidebarExpandedFolders: {
    owner: "sidebar-startup-folder-expansion",
    schema: "sidebar-expanded-folders-json",
    cleanup: "user-clearable",
  },
  startupSyncLastTriggeredAt: {
    owner: "startup-sync-storage",
    schema: "startup-sync-timestamp",
    cleanup: "startup-window-expiring",
  },
  subscriptionReviewDecisions: {
    owner: "subscription-review-store",
    schema: "subscription-review-decisions-json",
    cleanup: "user-clearable",
  },
  folderOrderConfirmations: {
    owner: "folder-order-confirmation",
    schema: "folder-order-confirmations-json",
    cleanup: "user-clearable",
  },
  feedTagColors: {
    owner: "feed-tag-colors",
    schema: "feed-tag-colors-json",
    cleanup: "device-only",
  },
  feedTagSyncWarnings: {
    owner: "feed-tag-sync-warnings",
    schema: "feed-tag-sync-warnings-json",
    cleanup: "device-only",
  },
  feedTagSyncGlobalWarning: {
    owner: "feed-tag-sync-warnings",
    schema: "feed-tag-sync-global-warning-json",
    cleanup: "device-only",
  },
} as const satisfies Record<
  StorageKeyName,
  {
    owner: StorageKeyOwner;
    schema: StorageKeySchemaPolicy;
    cleanup: StorageKeyCleanupPolicy;
  }
>;

export const LEGACY_STORAGE_KEYS = {
  startupSyncLastTriggeredAt: "startup-sync-last-triggered-at",
} as const;
type LegacyStorageKeyName = keyof typeof LEGACY_STORAGE_KEYS;
export type LegacyStorageKey = (typeof LEGACY_STORAGE_KEYS)[LegacyStorageKeyName];

export const SETTINGS_DATA_RESET_STORAGE_CLEANUP_POLICIES = [
  "device-only",
  "user-clearable",
  "startup-window-expiring",
] as const satisfies readonly StorageKeyCleanupPolicy[];

export const PRIVATE_DATA_EXPORT_STORAGE_CLEANUP_POLICIES = [
  "mirror-retained",
  "user-clearable",
  "startup-window-expiring",
] as const satisfies readonly StorageKeyCleanupPolicy[];

function storageKeysForCleanupPolicies(cleanupPolicies: readonly StorageKeyCleanupPolicy[]): readonly StorageKey[] {
  const cleanupPolicySet = new Set<StorageKeyCleanupPolicy>(cleanupPolicies);

  return Object.entries(STORAGE_KEYS).flatMap(([name, key]) =>
    cleanupPolicySet.has(STORAGE_KEY_POLICIES[name as StorageKeyName].cleanup) ? [key] : [],
  );
}

export const STORAGE_CLEANUP_POLICY_CONNECTIONS = {
  settingsDataResetKeys: storageKeysForCleanupPolicies(SETTINGS_DATA_RESET_STORAGE_CLEANUP_POLICIES),
  privateDataExportKeys: storageKeysForCleanupPolicies(PRIVATE_DATA_EXPORT_STORAGE_CLEANUP_POLICIES),
} as const satisfies {
  settingsDataResetKeys: readonly StorageKey[];
  privateDataExportKeys: readonly StorageKey[];
};

export const READING_POSITION_VERSION = 1;
export const MAX_READING_POSITION_LENGTH = 16_384;
export const MAX_COMMAND_HISTORY = 10;
export const MAX_COMMAND_HISTORY_ENTRY_LENGTH = 200;
export const MAX_COMMAND_HISTORY_STORAGE_LENGTH = 10_000;
export const MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS = 100;
export const MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT = 500;
export const MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_STORAGE_LENGTH = 2_000_000;
export const SIDEBAR_EXPANDED_FOLDERS_STORAGE_VERSION = 1;
export const MAX_STORED_SUBSCRIPTION_REVIEW_ACCOUNTS = 100;
export const MAX_STORED_SUBSCRIPTION_REVIEW_FEEDS_PER_ACCOUNT = 500;
export const MAX_STORED_SUBSCRIPTION_REVIEW_STORAGE_LENGTH = 2_000_000;
export const SUBSCRIPTION_REVIEW_DECISIONS_STORAGE_VERSION = 1;
export const MAX_STORED_FEED_TAG_COLORS_LENGTH = 2_000_000;
export const MAX_STORED_FOLDER_ORDER_CONFIRMATION_ACCOUNTS = 128;
export const MAX_STORED_FOLDER_ORDER_CONFIRMATIONS_LENGTH = 65_536;
export const FEED_TAG_SYNC_WARNINGS_STORAGE_VERSION = 1;
export const MAX_STORED_FEED_TAG_SYNC_WARNING_ACCOUNTS = 100;
export const MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH = 65_536;
