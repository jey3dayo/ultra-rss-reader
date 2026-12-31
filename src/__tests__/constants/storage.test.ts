import { describe, expect, it } from "vite-plus/test";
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
  PRIVATE_DATA_EXPORT_STORAGE_CLEANUP_POLICIES,
  SETTINGS_DATA_RESET_STORAGE_CLEANUP_POLICIES,
  STORAGE_CLEANUP_POLICY_CONNECTIONS,
  STORAGE_KEYS,
} from "@/constants/storage";

describe("storage constants", () => {
  it("keeps writable localStorage keys under the ultra-rss prefix", () => {
    const writableStorageKeys = Object.values(STORAGE_KEYS);

    expect(writableStorageKeys).not.toHaveLength(0);
    expect(writableStorageKeys.every((key) => key.startsWith("ultra-rss:"))).toBe(true);
  });

  it("connects cleanup policy buckets to settings data reset and private data export", () => {
    expect(SETTINGS_DATA_RESET_STORAGE_CLEANUP_POLICIES).toEqual([
      "device-only",
      "user-clearable",
      "startup-window-expiring",
    ]);
    expect(PRIVATE_DATA_EXPORT_STORAGE_CLEANUP_POLICIES).toEqual([
      "mirror-retained",
      "user-clearable",
      "startup-window-expiring",
    ]);
    expect(STORAGE_CLEANUP_POLICY_CONNECTIONS).toEqual({
      settingsDataResetKeys: [
        STORAGE_KEYS.readingPosition,
        STORAGE_KEYS.commandHistory,
        STORAGE_KEYS.sidebarExpandedFolders,
        STORAGE_KEYS.startupSyncLastTriggeredAt,
        STORAGE_KEYS.subscriptionReviewDecisions,
        STORAGE_KEYS.folderOrderConfirmations,
        STORAGE_KEYS.feedTagColors,
        STORAGE_KEYS.feedTagSyncWarnings,
        STORAGE_KEYS.feedTagSyncGlobalWarning,
      ],
      privateDataExportKeys: [
        STORAGE_KEYS.theme,
        STORAGE_KEYS.highestLaunchedVersion,
        STORAGE_KEYS.commandHistory,
        STORAGE_KEYS.sidebarExpandedFolders,
        STORAGE_KEYS.startupSyncLastTriggeredAt,
        STORAGE_KEYS.subscriptionReviewDecisions,
        STORAGE_KEYS.folderOrderConfirmations,
      ],
    });
  });

  it("keeps storage normalization limits positive and bounded", () => {
    expect(MAX_COMMAND_HISTORY).toBeGreaterThan(0);
    expect(MAX_COMMAND_HISTORY_ENTRY_LENGTH).toBeGreaterThan(0);
    expect(MAX_COMMAND_HISTORY_STORAGE_LENGTH).toBeGreaterThan(MAX_COMMAND_HISTORY * MAX_COMMAND_HISTORY_ENTRY_LENGTH);
    expect(MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS).toBeGreaterThan(0);
    expect(MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT).toBeGreaterThan(0);
    expect(MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_STORAGE_LENGTH).toBeGreaterThan(
      MAX_STORED_SIDEBAR_EXPANDED_ACCOUNTS * MAX_STORED_SIDEBAR_EXPANDED_FOLDERS_PER_ACCOUNT,
    );
    expect(MAX_STORED_SUBSCRIPTION_REVIEW_ACCOUNTS).toBeGreaterThan(0);
    expect(MAX_STORED_SUBSCRIPTION_REVIEW_FEEDS_PER_ACCOUNT).toBeGreaterThan(0);
    expect(MAX_STORED_SUBSCRIPTION_REVIEW_STORAGE_LENGTH).toBeGreaterThan(
      MAX_STORED_SUBSCRIPTION_REVIEW_ACCOUNTS * MAX_STORED_SUBSCRIPTION_REVIEW_FEEDS_PER_ACCOUNT,
    );
  });
});
