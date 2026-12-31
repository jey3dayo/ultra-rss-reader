import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  buildAccountNavItems,
  buildSettingsContentResetKey,
  buildSettingsNavItemModels,
  settingsCategoryByNavId,
} from "@/components/settings/lib/settings-modal-view-model";
import i18n from "@/lib/i18n";

describe("settings modal view model", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  const labels: Record<string, string> = {
    "nav.general": "General",
    "nav.reading": "Reading",
    "nav.appearance": "Appearance",
    "nav.mute": "Mute",
    "nav.tags": "Article tags",
    "nav.labels": "Feed tags",
    "nav.mcp": "MCP",
    "nav.shortcuts": "Shortcuts",
    "nav.actions": "Actions & Sharing",
    "nav.sync": "Sync and data",
    "nav.history_and_logs": "Diagnostics and logs",
    "nav.debug": "Development",
    "nav.info": "Information",
  };
  const t = (key: string) => labels[key] ?? key;

  it("orders settings categories by expected usage frequency", () => {
    const navItems = buildSettingsNavItemModels({
      t,
      settingsCategory: "general",
      settingsAccountId: null,
      settingsAddAccount: false,
    });

    expect(navItems.map((item) => item.label)).toEqual([
      "General",
      "Reading",
      "Appearance",
      "Mute",
      "Feed tags",
      "Article tags",
      "Shortcuts",
      "Actions & Sharing",
      "Sync and data",
      "Diagnostics and logs",
      "MCP",
      "Development",
      "Information",
    ]);
  });

  it.each([
    {
      language: "ja",
      expectedLabels: [
        "一般",
        "閲覧",
        "外観",
        "ミュート",
        "フィードタグ",
        "記事タグ",
        "ショートカット",
        "アクションと共有",
        "同期とデータ",
        "診断とログ",
        "MCP",
        "開発",
        "情報",
      ],
    },
    {
      language: "en",
      expectedLabels: [
        "General",
        "Reading",
        "Appearance",
        "Mute",
        "Feed tags",
        "Article tags",
        "Shortcuts",
        "Actions and sharing",
        "Sync and data",
        "Diagnostics and logs",
        "MCP",
        "Development",
        "Information",
      ],
    },
  ])("keeps nav ids and order with localized labels ($language)", async ({ language, expectedLabels }) => {
    await i18n.changeLanguage(language);
    const navItems = buildSettingsNavItemModels({
      t: (key) => i18n.t(`settings:${key}`, { defaultValue: "" }),
      settingsCategory: "general",
      settingsAccountId: null,
      settingsAddAccount: false,
    });

    expect(navItems.map((item) => item.id)).toEqual([
      "general",
      "reading",
      "appearance",
      "mute",
      "labels",
      "tags",
      "shortcuts",
      "actions",
      "sync",
      "history_and_logs",
      "mcp",
      "debug",
      "info",
    ]);
    expect(navItems.map((item) => item.label)).toEqual(expectedLabels);
  });

  it("keeps category ids mapped to the same settings categories", () => {
    expect(settingsCategoryByNavId).toEqual({
      general: "general",
      reading: "reading",
      appearance: "appearance",
      mute: "mute",
      tags: "tags",
      labels: "labels",
      mcp: "mcp",
      shortcuts: "shortcuts",
      actions: "actions",
      sync: "sync",
      history_and_logs: "history_and_logs",
      debug: "debug",
      info: "info",
    });
  });

  it("builds structured content reset keys for account ids containing delimiters", () => {
    const browseKey = buildSettingsContentResetKey({
      settingsCategory: "general",
      settingsAccountId: "acc:add:FreshRss",
      settingsAddAccount: false,
      settingsAddAccountInitialKind: null,
    });
    const addAccountKey = buildSettingsContentResetKey({
      settingsCategory: "general",
      settingsAccountId: "acc:add",
      settingsAddAccount: true,
      settingsAddAccountInitialKind: "FreshRss",
    });

    expect(JSON.parse(browseKey)).toEqual({
      category: "general",
      accountId: "acc:add:FreshRss",
      mode: { type: "browse" },
    });
    expect(JSON.parse(addAccountKey)).toEqual({
      category: "general",
      accountId: "acc:add",
      mode: { type: "add", initialKind: "FreshRss" },
    });
    expect(browseKey).not.toBe(addAccountKey);
  });

  it("changes content reset keys only when the routed content identity changes", () => {
    const baseParams = {
      settingsCategory: "general" as const,
      settingsAccountId: null,
      settingsAddAccount: false,
      settingsAddAccountInitialKind: null,
    };

    const generalKey = buildSettingsContentResetKey(baseParams);
    const loadingKey = buildSettingsContentResetKey(baseParams);
    const accountKey = buildSettingsContentResetKey({ ...baseParams, settingsAccountId: "acc-1" });
    const addPickKey = buildSettingsContentResetKey({ ...baseParams, settingsAddAccount: true });
    const addFreshRssKey = buildSettingsContentResetKey({
      ...baseParams,
      settingsAddAccount: true,
      settingsAddAccountInitialKind: "FreshRss",
    });

    expect(loadingKey).toBe(generalKey);
    expect(accountKey).not.toBe(generalKey);
    expect(addPickKey).not.toBe(generalKey);
    expect(addFreshRssKey).not.toBe(addPickKey);
  });

  it("builds account navigation item models from account DTOs", () => {
    expect(
      buildAccountNavItems({
        accounts: [
          {
            id: "acc-1",
            name: "FreshRSS",
            kind: "FreshRss",
            username: "alice",
            server_url: "https://freshrss.example.com",
            sync_interval_secs: 3600,
            sync_on_startup: true,
            sync_on_wake: false,
            sync_enabled: true,
            keep_read_items_days: 30,
          },
        ],
        settingsAccountId: "acc-1",
      }),
    ).toEqual([
      {
        id: "acc-1",
        name: "FreshRSS",
        kind: "FreshRss",
        username: "alice",
        serverUrl: "https://freshrss.example.com",
        isActive: true,
        syncEnabled: true,
        syncPending: false,
        quarantined: false,
      },
    ]);
  });

  it("includes the sync toggle state for local accounts", () => {
    const [item] = buildAccountNavItems({
      accounts: [
        {
          id: "acc-local",
          name: "Local",
          kind: "Local",
          username: null,
          server_url: null,
          sync_interval_secs: 3600,
          sync_on_startup: true,
          sync_on_wake: false,
          sync_enabled: false,
          keep_read_items_days: 30,
        },
      ],
      settingsAccountId: null,
    });

    expect(item.syncEnabled).toBe(false);
    expect(item.syncPending).toBe(false);
    expect(item.quarantined).toBe(false);
  });

  it("marks accounts quarantined by the same rule as account detail", () => {
    const base = {
      username: null,
      sync_interval_secs: 3600,
      sync_on_startup: true,
      sync_on_wake: false,
      sync_enabled: true,
      keep_read_items_days: 30,
    };
    const items = buildAccountNavItems({
      accounts: [
        { ...base, id: "acc-healthy-local", name: "Local", kind: "Local", server_url: null },
        {
          ...base,
          id: "acc-healthy-fresh",
          name: "FreshRSS",
          kind: "FreshRss",
          server_url: "https://freshrss.example.com",
        },
        { ...base, id: "acc-unknown-kind", name: "Unknown", kind: "DebugProvider", server_url: null },
        { ...base, id: "acc-bad-url", name: "Bad URL", kind: "FreshRss", server_url: "ftp://freshrss.example.com" },
      ],
      settingsAccountId: null,
    });

    expect(items.map(({ id, quarantined }) => ({ id, quarantined }))).toEqual([
      { id: "acc-healthy-local", quarantined: false },
      { id: "acc-healthy-fresh", quarantined: false },
      { id: "acc-unknown-kind", quarantined: true },
      { id: "acc-bad-url", quarantined: true },
    ]);
  });
});
