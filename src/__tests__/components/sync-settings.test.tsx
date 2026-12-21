import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedTagSyncStatus } from "@/api/schemas";
import { SettingsModal } from "@/components/settings/settings-modal";
import { SyncSettings } from "@/components/settings/sync-settings";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { buildSettingsSearchItems, getSettingsSearchActionTarget } from "@/lib/settings/settings-search-catalog";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

const idleSyncStatus: FeedTagSyncStatus = {
  configured: false,
  enabled: false,
  changes: [],
  report: { conflicts: [], local_conflicts: [], unmatched: 0 },
};

type AccountFixture = {
  id: string;
  name: string;
  kind: "Local" | "FreshRss";
  serverUrl: string | null;
};

const defaultAccounts: AccountFixture[] = [
  { id: "remote", name: "FreshRSS fixture", kind: "FreshRss", serverUrl: "https://reader.example.test" },
];

function setupSync({
  accounts = defaultAccounts,
  syncStatus = () => idleSyncStatus,
  settingsSyncAccountId = null,
}: {
  accounts?: AccountFixture[];
  syncStatus?: () => FeedTagSyncStatus;
  settingsSyncAccountId?: string | null;
} = {}) {
  const sampleAccounts = createSampleAccounts();
  const accountsData = accounts.map((fixture) => ({
    ...sampleAccounts[fixture.kind === "FreshRss" ? 1 : 0],
    id: fixture.id,
    name: fixture.name,
    kind: fixture.kind,
    server_url: fixture.serverUrl,
  }));
  const recorder = createTauriMockCallRecorder((command) => {
    switch (command) {
      case "list_accounts":
        return accountsData;
      case "get_feed_tag_sync":
        return syncStatus();
      case "configure_feed_tag_sync":
        return true;
      case "run_feed_tag_sync":
        return [];
      case "get_local_mcp_access":
        return {
          status: "disabled",
          write_status: "disabled",
          read_granted: false,
          organization_granted: false,
          organization_status: "disabled",
          command: null,
        };
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  if (settingsSyncAccountId) useUiStore.setState({ settingsSyncAccountId });
  const { wrapper, queryClient } = createQueryWrapper();
  render(<SyncSettings />, { wrapper });
  return { calls: recorder.calls, queryClient };
}

describe("SyncSettings", () => {
  beforeEach(async () => {
    await loadI18nResourceNamespace(i18n, "settings");
    await i18n.changeLanguage("ja");
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: true, pendingPreferenceSaves: 0, failedPreferenceSaveKeys: [] });
    setupTauriMocks();
  });

  afterEach(async () => {
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState(usePreferencesStore.getInitialState());
    await i18n.changeLanguage("en");
  });

  it("places 同期 immediately before データ in settings navigation and renders its heading when selected", async () => {
    const user = userEvent.setup();
    useUiStore.getState().openSettings("general");

    render(<SettingsModal />, { wrapper: createWrapper() });

    const dialog = await screen.findByRole("dialog", { name: "環境設定" });
    const nav = within(dialog).getByRole("navigation");
    const labels = within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent);
    const syncIndex = labels.indexOf("同期");

    expect(syncIndex).toBeGreaterThan(-1);
    expect(labels[syncIndex + 1]).toBe("データ");

    await user.click(within(nav).getByRole("button", { name: "同期" }));

    expect(within(dialog).getByRole("heading", { name: "同期" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "同期フォルダ" })).toBeInTheDocument();
    expect(
      within(dialog).getByText("同期フォルダとファイルを使った端末間の引き継ぎを管理します。"),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "手動ファイル移行（JSON）" })).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "普段の端末間の同期は上の「同期フォルダ」を使います。別アカウントへの移行や単発のバックアップには、下の JSON ファイルを使います。",
      ),
    ).toBeInTheDocument();
  });

  it("renders English Sync heading and subtitle when selected", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    useUiStore.getState().openSettings("general");

    render(<SettingsModal />, { wrapper: createWrapper() });

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    const nav = within(dialog).getByRole("navigation");
    const labels = within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent);
    const syncIndex = labels.indexOf("Sync");

    expect(syncIndex).toBeGreaterThan(-1);
    expect(labels[syncIndex + 1]).toBe("Data");

    await user.click(within(nav).getByRole("button", { name: "Sync" }));

    expect(within(dialog).getByRole("heading", { name: "Sync" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Sync folder" })).toBeInTheDocument();
    expect(
      within(dialog).getByText("Manage cross-device transfer through sync folders and files."),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Manual file transfer (JSON)" })).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Use the sync folder above for everyday sync between devices. Use the JSON files below to move to another account or for one-off backups.",
      ),
    ).toBeInTheDocument();
  });

  it("retains the target account id on openSettings('sync', accountId) and clears it on category switch or close", () => {
    useUiStore.getState().openSettings("sync", "acc-2");

    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "sync",
      settingsSyncAccountId: "acc-2",
      settingsLabelsAccountId: null,
      settingsAccountId: null,
    });

    useUiStore.getState().setSettingsCategory("data");
    expect(useUiStore.getState().settingsSyncAccountId).toBeNull();

    useUiStore.getState().openSettings("sync", "acc-3");
    expect(useUiStore.getState().settingsSyncAccountId).toBe("acc-3");

    useUiStore.getState().closeSettings();
    expect(useUiStore.getState().settingsSyncAccountId).toBeNull();
  });

  it("registers the sync category entries in the settings search catalog", () => {
    expect(getSettingsSearchActionTarget("setting:sync-folder")).toEqual({
      id: "sync-folder",
      category: "sync",
    });

    const items = buildSettingsSearchItems(i18n.getFixedT("ja", "settings"));
    expect(items.find((item) => item.id === "setting:sync-folder")).toEqual({
      id: "setting:sync-folder",
      label: "同期フォルダ",
      keywords: expect.arrayContaining([
        "sync folder",
        "同期フォルダ",
        "feed tag sync",
        "フィードタグの同期",
        "label sync",
        "ラベル同期",
        "icloud",
      ]),
    });
    expect(items.find((item) => item.id === "setting:agent-inbox")).toEqual(
      expect.objectContaining({ label: "エージェント受付" }),
    );
    expect(items.find((item) => item.id === "setting:settings-profile")).toEqual(
      expect.objectContaining({ label: "設定プロファイル" }),
    );
    expect(items.find((item) => item.id === "setting:feed-tag-transfer")).toEqual(
      expect.objectContaining({ label: "フィードタグを移す" }),
    );
  });

  it("explains how to add a FreshRSS account when none exists", async () => {
    await i18n.changeLanguage("en");
    const { calls } = setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
    });
    expect(await screen.findByText("Add a FreshRSS account to set up a sync folder.")).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "Account" })).not.toBeInTheDocument();
    expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
  });

  it("shows feed tag sync without an account picker for a single FreshRSS account", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const { calls } = setupSync({
      accounts: [
        { id: "local", name: "Local fixture", kind: "Local", serverUrl: null },
        { id: "remote", name: "FreshRSS fixture", kind: "FreshRss", serverUrl: "https://reader.example.test" },
      ],
    });
    expect(await screen.findByText("Not set up")).toBeVisible();
    const folderSection = screen.getByRole("heading", { name: "Sync folder" }).closest("section");
    if (!folderSection) throw new Error("expected Sync folder section");
    expect(within(folderSection).queryByRole("combobox", { name: "Account" })).not.toBeInTheDocument();
    expect(within(folderSection).queryByText("Local fixture")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Target account" })).toBeInTheDocument();
    expect(calls).toContainEqual({ cmd: "get_feed_tag_sync", args: { accountId: "remote" } });
    await user.click(screen.getByText("Feed tag sync"));
    expect(await screen.findByRole("button", { name: "Choose a folder and start syncing" })).toBeVisible();
  });

  it("shows an account picker for multiple FreshRSS accounts and uses settingsSyncAccountId initially", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const { calls } = setupSync({
      accounts: [
        { id: "first", name: "First FreshRSS", kind: "FreshRss", serverUrl: "https://first.example.test" },
        { id: "second", name: "Second FreshRSS", kind: "FreshRss", serverUrl: "https://second.example.test" },
      ],
      settingsSyncAccountId: "second",
    });
    const picker = await screen.findByRole("combobox", { name: "Account" });
    await waitFor(() => expect(calls).toContainEqual({ cmd: "get_feed_tag_sync", args: { accountId: "second" } }));
    expect(calls.some(({ cmd, args }) => cmd === "get_feed_tag_sync" && args.accountId === "first")).toBe(false);

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "First FreshRSS" }));
    await waitFor(() => expect(calls).toContainEqual({ cmd: "get_feed_tag_sync", args: { accountId: "first" } }));
  });

  it("shows how to enable sync without mounting its controls for a missing server URL", async () => {
    await i18n.changeLanguage("en");
    const { calls } = setupSync({
      accounts: [{ id: "remote", name: "FreshRSS fixture", kind: "FreshRss", serverUrl: null }],
    });
    expect(await screen.findByText(/enter the FreshRSS server URL in account settings/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Choose a folder and start syncing" })).not.toBeInTheDocument();
    expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
  });

  it("does not mount feed tag sync for a quarantined FreshRSS URL", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const { calls } = setupSync({
      accounts: [
        { id: "valid", name: "Valid FreshRSS", kind: "FreshRss", serverUrl: "https://reader.example.test" },
        { id: "quarantined", name: "Quarantined FreshRSS", kind: "FreshRss", serverUrl: "ftp://reader.example.test" },
      ],
      settingsSyncAccountId: "valid",
    });
    const picker = await screen.findByRole("combobox", { name: "Account" });
    expect(await screen.findByText("Not set up")).toBeVisible();
    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Quarantined FreshRSS" }));
    await waitFor(() => expect(screen.queryByText("Not set up")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Choose a folder and start syncing" })).not.toBeInTheDocument();
    expect(calls.some(({ cmd, args }) => cmd === "get_feed_tag_sync" && args.accountId === "quarantined")).toBe(false);
  });

  it("opens the sync disclosure automatically when sync needs attention and keeps it closed after collapsing", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const { calls, queryClient } = setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 1 },
      }),
    });
    expect(await screen.findByText("Needs attention")).toBeVisible();
    const reason = screen.getByText(/Unmatched assignments: 1\./);
    expect(reason).toBeVisible();
    expect(screen.getByRole("button", { name: "Sync feed tags now" })).toBeVisible();

    await user.click(screen.getByText("Feed tag sync"));
    expect(reason).not.toBeVisible();

    await act(async () => {
      await queryClient.invalidateQueries();
    });
    await waitFor(() =>
      expect(calls.filter(({ cmd }) => cmd === "get_feed_tag_sync").length).toBeGreaterThanOrEqual(2),
    );
    expect(screen.getByText("Needs attention")).toBeVisible();
    expect(reason).not.toBeVisible();
  });

  it("opens the sync disclosure when a refetch changes sync from healthy to needing attention", async () => {
    await i18n.changeLanguage("en");
    let syncStatus: FeedTagSyncStatus = {
      configured: true,
      enabled: true,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    };
    const { calls, queryClient } = setupSync({ syncStatus: () => syncStatus });
    expect(await screen.findByText("On")).toBeVisible();
    expect(screen.queryByText(/Unmatched assignments: 1\./)).not.toBeInTheDocument();

    syncStatus = { ...syncStatus, report: { ...syncStatus.report, unmatched: 1 } };
    await act(async () => {
      await queryClient.invalidateQueries();
    });
    await waitFor(() =>
      expect(calls.filter(({ cmd }) => cmd === "get_feed_tag_sync").length).toBeGreaterThanOrEqual(2),
    );
    expect(screen.getByText("Needs attention")).toBeVisible();
    expect(screen.getByText(/Unmatched assignments: 1\./)).toBeVisible();
  });

  it("shows the names of held local conflicts in the sync disclosure", async () => {
    await i18n.changeLanguage("en");
    setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        changes: [],
        report: { conflicts: [], local_conflicts: ["Pick", "Archive"], unmatched: 0 },
      }),
    });
    expect(await screen.findByText("Needs attention")).toBeVisible();
    const disclosure = screen.getByText("Feed tag sync").closest("details");
    if (!disclosure) throw new Error("The feed tag sync disclosure must be rendered");
    expect(
      within(disclosure).getByText(
        "Conflicting feed tags held on this device: Pick, Archive. Change the local feed tag name to check again.",
      ),
    ).toBeVisible();
  });

  it("shows the held-inbox reason in the sync disclosure body when local-only edits pause agent intake", async () => {
    await i18n.changeLanguage("en");
    setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        inbox_folder: "urr-feed-tags-v1/fixture/agents/example-receiver",
        inbox_held: true,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      }),
    });
    expect(await screen.findByText("Needs attention")).toBeVisible();
    const disclosure = screen.getByText("Feed tag sync").closest("details");
    if (!disclosure) throw new Error("The feed tag sync disclosure must be rendered");
    expect(
      within(disclosure).getByText(
        "This device has unshared feed tag changes. Agent requests will not be applied. Manual changes and regular sync remain available.",
      ),
    ).toBeVisible();
  });
});
