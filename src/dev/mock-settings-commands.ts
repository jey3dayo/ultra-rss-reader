import type { AccountDto } from "@/api/tauri-commands";
import { readDevIntent, readDevWebUrl, readDevWindowSize } from "@/dev/intent";
import type { DevSettingsProfile, ParsedBrowserMockArgs } from "@/dev/mock-command-types";
import { mockAccounts, mockTags } from "@/dev/mock-data";
import { cloneMockResponse } from "@/dev/mock-response";
import {
  mockMuteKeywords,
  mockPreferences,
  takeNextDevMockMuteKeywordId,
  takeNextDevMockTagId,
} from "@/dev/mock-state";
import { getCurrentIsoTimestamp } from "@/lib/datetime";

export type DevLocalSyncSettings = {
  account_id: string;
  sync_folder_name: string;
  sync_folder_path: string;
  sync_account_id: string;
  device_id: string;
  enabled: boolean;
};

function devSyncFolderName(path: string): string {
  const trimmed = path.trim().replace(/[\\/]+$/u, "");
  if (!trimmed) return path;
  const parts = trimmed.split(/[\\/]/u);
  return parts.at(-1) || trimmed;
}

function normalizeSettingsProfileServerUrl(serverUrl: string | null): string | null {
  if (!serverUrl) return null;
  try {
    const url = new URL(serverUrl.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function importSettingsProfileIntoDevMocks(profile: DevSettingsProfile, mode: "preview" | "apply") {
  const preview = mode === "preview";
  const accounts = preview ? cloneMockResponse(mockAccounts) : mockAccounts;
  const preferences = preview ? new Map(mockPreferences) : mockPreferences;
  const tags = preview ? cloneMockResponse(mockTags) : mockTags;
  const muteKeywords = preview ? cloneMockResponse(mockMuteKeywords) : mockMuteKeywords;
  const accountIdMap = new Map<string, string>();
  let accountsCreated = 0;
  let accountsUpdated = 0;
  let preferencesImported = 0;
  let preferencesSkipped = 0;
  let tagsCreated = 0;
  let tagsUpdated = 0;
  let muteKeywordsCreated = 0;
  let muteKeywordsSkipped = 0;

  for (const profileAccount of profile.accounts) {
    const normalizedServerUrl =
      profileAccount.kind === "FreshRss" ? normalizeSettingsProfileServerUrl(profileAccount.server_url) : null;
    const username = profileAccount.kind === "FreshRss" ? profileAccount.username?.trim() || null : null;
    if (profileAccount.kind === "FreshRss" && (!normalizedServerUrl || !username)) {
      throw new Error("FreshRSS account profile requires a valid server_url and username.");
    }
    const matchingAccount = accounts.find((account) => {
      if (profileAccount.kind === "Local") {
        return account.kind === "Local" && account.name.toLowerCase() === profileAccount.name.toLowerCase();
      }
      return (
        account.kind === "FreshRss" &&
        normalizeSettingsProfileServerUrl(account.server_url) === normalizedServerUrl &&
        account.username === username
      );
    });
    const conflictingAccount = accounts.find(
      (account) =>
        account.name.toLowerCase() === profileAccount.name.toLowerCase() &&
        (!matchingAccount || account.id !== matchingAccount.id),
    );
    if (conflictingAccount) {
      throw new Error(`Account name "${profileAccount.name}" already exists.`);
    }
    if (matchingAccount) {
      matchingAccount.name = profileAccount.name;
      matchingAccount.server_url = normalizedServerUrl;
      matchingAccount.username = username;
      matchingAccount.sync_interval_secs = profileAccount.sync_interval_secs;
      matchingAccount.sync_on_startup = profileAccount.sync_on_startup;
      matchingAccount.sync_on_wake = profileAccount.sync_on_wake;
      matchingAccount.keep_read_items_days = profileAccount.keep_read_items_days;
      matchingAccount.connection_verification_status = "unverified";
      matchingAccount.connection_verified_at = null;
      matchingAccount.connection_verification_error = null;
      accountIdMap.set(profileAccount.source_id, matchingAccount.id);
      accountsUpdated++;
    } else {
      const account: AccountDto = {
        id: `acc-profile-${accounts.length + accountsCreated + 1}`,
        kind: profileAccount.kind,
        name: profileAccount.name,
        server_url: normalizedServerUrl,
        username,
        sync_interval_secs: profileAccount.sync_interval_secs,
        sync_on_startup: profileAccount.sync_on_startup,
        sync_on_wake: profileAccount.sync_on_wake,
        sync_enabled: true,
        keep_read_items_days: profileAccount.keep_read_items_days,
        connection_verification_status: "unverified",
        connection_verified_at: null,
        connection_verification_error: null,
      };
      accounts.push(account);
      accountIdMap.set(profileAccount.source_id, account.id);
      accountsCreated++;
    }
  }

  for (const [key, profileValue] of Object.entries(profile.preferences)) {
    if (key === "sync_on_startup") {
      preferencesSkipped++;
      continue;
    }
    const value = key === "selected_account_id" ? accountIdMap.get(profileValue) : profileValue;
    if (value == null) {
      preferencesSkipped++;
      continue;
    }
    preferences.set(key, value);
    preferencesImported++;
  }

  for (const profileTag of profile.tags) {
    const tagName = profileTag.name.trim();
    const existingTag = tags.find((tag) => tag.name.toLowerCase() === tagName.toLowerCase());
    if (existingTag) {
      existingTag.name = tagName;
      existingTag.color = profileTag.color;
      tagsUpdated++;
    } else {
      tags.push({
        id: `dev-tag-${preview ? tags.length + 1 : takeNextDevMockTagId()}`,
        name: tagName,
        color: profileTag.color,
      });
      tagsCreated++;
    }
  }

  const muteKeywordIdentity = (keyword: string, scope: string) => `${keyword.trim().toLowerCase()}\u0000${scope}`;
  const existingMuteKeywordIdentities = new Set(
    muteKeywords.map((rule) => muteKeywordIdentity(rule.keyword, rule.scope)),
  );
  for (const profileRule of profile.mute_keywords) {
    const keyword = profileRule.keyword.trim();
    const identity = muteKeywordIdentity(keyword, profileRule.scope);
    if (existingMuteKeywordIdentities.has(identity)) {
      muteKeywordsSkipped++;
      continue;
    }
    const timestamp = getCurrentIsoTimestamp();
    muteKeywords.unshift({
      id: `dev-mute-${preview ? muteKeywords.length + 1 : takeNextDevMockMuteKeywordId()}`,
      keyword,
      scope: profileRule.scope,
      created_at: timestamp,
      updated_at: timestamp,
    });
    existingMuteKeywordIdentities.add(identity);
    muteKeywordsCreated++;
  }

  return {
    accounts_created: accountsCreated,
    accounts_updated: accountsUpdated,
    preferences_imported: preferencesImported,
    preferences_skipped: preferencesSkipped,
    tags_created: tagsCreated,
    tags_updated: tagsUpdated,
    mute_keywords_created: muteKeywordsCreated,
    mute_keywords_skipped: muteKeywordsSkipped,
  };
}

export function getMockPreferences() {
  return Object.fromEntries(mockPreferences);
}

export function setMockPreference({ key, value }: ParsedBrowserMockArgs<"set_preference">) {
  mockPreferences.set(key, value);
  return null;
}

export function getMockLocalAccountSyncSettings(
  { accountId }: ParsedBrowserMockArgs<"get_local_account_sync_settings">,
  localSyncSettings: Map<string, DevLocalSyncSettings>,
) {
  return localSyncSettings.get(accountId) ?? null;
}

export function setMockLocalAccountSyncSettings(
  { accountId, syncFolderPath, enabled }: ParsedBrowserMockArgs<"set_local_account_sync_settings">,
  localSyncSettings: Map<string, DevLocalSyncSettings>,
) {
  const existing = localSyncSettings.get(accountId);
  const settings = {
    account_id: accountId,
    sync_folder_name: devSyncFolderName(syncFolderPath),
    sync_folder_path: syncFolderPath,
    sync_account_id: existing?.sync_account_id ?? `dev-sync-${accountId}`,
    device_id: existing?.device_id ?? "dev-device",
    enabled,
  };
  localSyncSettings.set(accountId, settings);
  return settings;
}

export function exportMockSettingsProfile() {
  return JSON.stringify(
    {
      version: 1,
      exported_at: new Date().toISOString(),
      content_type: "application/vnd.ultra-rss-reader.settings-profile+json",
      preferences: Object.fromEntries(mockPreferences),
      accounts: mockAccounts.map((account) => ({
        source_id: account.id,
        kind: account.kind,
        name: account.name,
        server_url: account.server_url,
        username: account.username,
        sync_interval_secs: account.sync_interval_secs,
        sync_on_startup: account.sync_on_startup,
        sync_on_wake: account.sync_on_wake,
        sync_enabled: true,
        keep_read_items_days: account.keep_read_items_days,
      })),
      tags: mockTags.map((tag) => ({
        name: tag.name,
        color: tag.color,
      })),
      mute_keywords: mockMuteKeywords.map((rule) => ({
        keyword: rule.keyword,
        scope: rule.scope,
      })),
    },
    null,
    2,
  );
}

export function setMockMuteAutoMarkRead({ enabled }: ParsedBrowserMockArgs<"set_mute_auto_mark_read">) {
  mockPreferences.set("mute_auto_mark_read", String(enabled));
  return null;
}

export function getMockCredentialStorage() {
  return { storage: "os_keychain", configurable: true };
}

export function setMockCredentialStorage({ storage }: ParsedBrowserMockArgs<"set_credential_storage">) {
  return { storage, configurable: true };
}

export function getMockDevRuntimeOptions() {
  const devWindowSize = readDevWindowSize();
  return {
    dev_intent: readDevIntent(),
    dev_web_url: readDevWebUrl(),
    dev_window_width: devWindowSize?.width ?? null,
    dev_window_height: devWindowSize?.height ?? null,
  };
}
