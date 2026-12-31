import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeedTagSyncStatus } from "@/api/schemas";
import { SettingsModal } from "@/components/settings/settings-modal";
import { SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS } from "@/components/settings/shared/settings-surface";
import { SyncSettings } from "@/components/settings/sync-settings";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { buildSettingsSearchItems, getSettingsSearchActionTarget } from "@/lib/settings/settings-search-catalog";
import { usePlatformStore } from "@/stores/platform-store";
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

type CredentialStorageFixture = {
  storage: "os_keychain" | "local_file";
  configurable: boolean;
  cleanup_incomplete?: boolean;
};

function setupSync({
  accounts = defaultAccounts,
  syncStatus = () => idleSyncStatus,
  settingsSyncAccountId = null,
  credentialStorage = { storage: "os_keychain", configurable: true },
  setCredentialStorage = (storage) => ({ storage, configurable: true }),
  databaseInfo = () => ({ db_size_bytes: 1024, wal_size_bytes: 0, shm_size_bytes: 0, total_size_bytes: 1024 }),
}: {
  accounts?: AccountFixture[];
  syncStatus?: () => FeedTagSyncStatus;
  settingsSyncAccountId?: string | null;
  credentialStorage?: CredentialStorageFixture;
  setCredentialStorage?: (storage: "os_keychain" | "local_file") => unknown;
  databaseInfo?: () => unknown;
} = {}) {
  const sampleAccounts = createSampleAccounts();
  const accountsData = accounts.map((fixture) => ({
    ...sampleAccounts[fixture.kind === "FreshRss" ? 1 : 0],
    id: fixture.id,
    name: fixture.name,
    kind: fixture.kind,
    server_url: fixture.serverUrl,
  }));
  const recorder = createTauriMockCallRecorder((command, args) => {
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
          read_granted: false,
          organization_granted: false,
          organization_status: "disabled",
          legacy_inbox_only: false,
          command: null,
        };
      case "get_database_info":
        return databaseInfo();
      case "get_credential_storage":
        return credentialStorage;
      case "set_credential_storage":
        return setCredentialStorage(args.storage === "local_file" ? "local_file" : "os_keychain");
      case "backup_database":
        return null;
      case "vacuum_database":
        return { db_size_bytes: 1024, wal_size_bytes: 0, shm_size_bytes: 0, total_size_bytes: 1024 };
      case "open_log_dir":
        return null;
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
    usePlatformStore.setState(usePlatformStore.getInitialState());
    await i18n.changeLanguage("en");
  });

  it("shows a single 同期とデータ navigation entry and renders the combined page", async () => {
    const user = userEvent.setup();
    useUiStore.getState().openSettings("general");

    render(<SettingsModal />, { wrapper: createWrapper() });

    const dialog = await screen.findByRole("dialog", { name: "設定" });
    const nav = within(dialog).getByRole("navigation");
    const labels = within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent);

    expect(labels).toContain("同期とデータ");
    expect(labels).not.toContain("データ");

    await user.click(within(nav).getByRole("button", { name: "同期とデータ" }));

    expect(within(dialog).getByRole("heading", { name: "同期とデータ" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "端末間の同期", level: 3 })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "バックアップ" })).toBeInTheDocument();
    expect(within(dialog).getByText("メンテナンス").closest("details")).not.toHaveAttribute("open");
    expect(within(dialog).getByText("同期フォルダとデータのバックアップ・移行を管理します。")).toBeInTheDocument();
    expect(within(dialog).queryByRole("heading", { name: "手動ファイル移行（JSON）" })).not.toBeInTheDocument();
  });

  it("uses the shared full-width content layout on the sync page", () => {
    setupSync();

    const header = screen.getByTestId("settings-content-header");
    const bodyGrid = screen.getByTestId("settings-content-scroll-area").querySelector(".grid");

    expect(header.firstElementChild).toHaveClass("px-5", "sm:px-6");
    expect(header.firstElementChild).not.toHaveClass("max-w-[820px]");
    expect(header.firstElementChild).not.toHaveClass(SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS);
    expect(bodyGrid).toHaveClass("grid", "gap-4");
    expect(bodyGrid).not.toHaveClass("max-w-[820px]");
  });

  it("uses compact padding for every flat sync section including local account sync", async () => {
    setupSync({
      accounts: [
        { id: "remote", name: "FreshRSS fixture", kind: "FreshRss", serverUrl: "https://reader.example.test" },
        { id: "local", name: "Local fixture", kind: "Local", serverUrl: null },
      ],
    });
    await screen.findByRole("heading", { name: "ローカルアカウントの同期" });

    const sections = [...screen.getByTestId("settings-content-scroll-area").querySelectorAll("section")];

    expect(sections.length).toBeGreaterThanOrEqual(4);
    for (const section of sections) {
      expect(section).toHaveClass("px-3", "py-2.5", "sm:px-4", "sm:py-3");
    }
  });

  it("renders English Sync and data heading and subtitle when selected", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    useUiStore.getState().openSettings("general");

    render(<SettingsModal />, { wrapper: createWrapper() });

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    const nav = within(dialog).getByRole("navigation");
    const labels = within(nav)
      .getAllByRole("button")
      .map((button) => button.textContent);

    expect(labels).toContain("Sync and data");
    expect(labels).not.toContain("Data");

    await user.click(within(nav).getByRole("button", { name: "Sync and data" }));

    expect(within(dialog).getByRole("heading", { name: "Sync and data" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Sync between devices", level: 3 })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Data migration" })).toBeInTheDocument();
    expect(within(dialog).getByText("Maintenance").closest("details")).not.toHaveAttribute("open");
    expect(within(dialog).getByText("Manage sync folders, backups, and data transfer.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("heading", { name: "Manual file transfer (JSON)" })).not.toBeInTheDocument();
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

    useUiStore.getState().setSettingsCategory("history_and_logs");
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
      label: "同期",
      keywords: expect.arrayContaining([
        "sync folder",
        "同期とデータ",
        "同期フォルダ",
        "feed tag sync",
        "フィードタグの同期",
        "label sync",
        "ラベル同期",
        "icloud",
      ]),
    });
    expect(items.map((item) => item.id)).not.toContain("setting:agent-inbox");
    expect(items.find((item) => item.id === "setting:settings-profile")).toEqual(
      expect.objectContaining({ label: "設定プロファイル（JSON）" }),
    );
    expect(items.find((item) => item.id === "setting:opml-transfer")).toEqual({
      id: "setting:opml-transfer",
      label: "購読リスト（OPML）",
      keywords: expect.arrayContaining(["opml", "subscription list", "購読リスト"]),
    });
    expect(items.find((item) => item.id === "setting:feed-tag-transfer")).toEqual(
      expect.objectContaining({
        label: "フィードタグ（JSON）",
        keywords: expect.arrayContaining(["フィードタグ移行"]),
      }),
    );
    expect(getSettingsSearchActionTarget("setting:opml-transfer")).toEqual({
      id: "opml-transfer",
      category: "sync",
    });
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
    const folderSection = (await screen.findByRole("heading", { name: "Sync between devices", level: 3 })).closest(
      "section",
    );
    if (!folderSection) throw new Error("expected Folder sync section");
    expect(await within(folderSection).findByText("Not set up")).toBeVisible();
    expect(within(folderSection).queryByRole("combobox", { name: "Account" })).not.toBeInTheDocument();
    expect(within(folderSection).queryByText("Local fixture")).not.toBeInTheDocument();
    expect(within(folderSection).getByText(/not encrypted/)).toBeVisible();
    expect(
      within(folderSection).getByText(
        "Syncs feed tags and their feed assignments. Does not change FreshRSS subscriptions or categories.",
      ),
    ).toBeVisible();
    expect(screen.getByText(/Import or export individual files/).closest("details")).not.toHaveAttribute("open");
    expect(calls).toContainEqual({ cmd: "get_feed_tag_sync", args: { accountId: "remote" } });
    await user.click(within(folderSection).getByRole("button", { name: "Choose folder" }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        cmd: "configure_feed_tag_sync",
        args: { accountId: "remote", setting: { action: "choose" } },
      }),
    );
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

  it("shows attention details and sync controls directly without a disclosure", async () => {
    await i18n.changeLanguage("en");
    setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 1 },
      }),
    });
    expect((await screen.findAllByText("Needs attention")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Unmatched assignments: 1\./)).toBeVisible();
    expect(screen.getByRole("button", { name: "Sync feed tags now" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Feed tag sync" })).not.toBeInTheDocument();
  });

  it("updates the sync status when a refetch changes sync from healthy to needing attention", async () => {
    await i18n.changeLanguage("en");
    let syncStatus: FeedTagSyncStatus = {
      configured: true,
      enabled: true,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    };
    const { calls, queryClient } = setupSync({ syncStatus: () => syncStatus });
    expect((await screen.findAllByText("On")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Unmatched assignments: 1\./)).not.toBeInTheDocument();

    syncStatus = { ...syncStatus, report: { ...syncStatus.report, unmatched: 1 } };
    await act(async () => {
      await queryClient.invalidateQueries();
    });
    await waitFor(() =>
      expect(calls.filter(({ cmd }) => cmd === "get_feed_tag_sync").length).toBeGreaterThanOrEqual(2),
    );
    expect((await screen.findAllByText("Needs attention")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Unmatched assignments: 1\./)).toBeVisible();
  });

  it("shows the names of held local conflicts", async () => {
    await i18n.changeLanguage("en");
    setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        changes: [],
        report: { conflicts: [], local_conflicts: ["Pick", "Archive"], unmatched: 0 },
      }),
    });
    expect(
      await screen.findByText(
        "Conflicting feed tags held on this device: Pick, Archive. Change the local feed tag name to check again.",
      ),
    ).toBeVisible();
  });

  it("shows the configured sync folder full path while paused and opens it", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const fullPath = "/Users/alice/Sync/Ultra RSS Reader/Shared Folder";
    const { calls } = setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: false,
        sync_folder_name: "Shared Folder",
        sync_folder_path: fullPath,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      }),
    });
    expect((await screen.findAllByText("Paused")).length).toBeGreaterThan(0);
    const path = await screen.findByText(fullPath);
    expect(path).not.toBeVisible();
    await user.click(screen.getByText("Sync folder details"));
    expect(path).toBeVisible();
    expect(path).toHaveClass("select-text");
    await user.click(screen.getByRole("button", { name: "Open folder" }));
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "open_sync_folder", args: { accountId: "remote" } });
    });
  });

  it("keeps folder change and disconnect inside a details element", async () => {
    await i18n.changeLanguage("en");
    setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        sync_folder_name: "Shared Folder",
        sync_folder_path: "/tmp/Shared Folder",
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      }),
    });
    const summary = await screen.findByText("Sync folder details");
    const details = summary.closest("details");
    if (!details) throw new Error("expected the folder actions to be inside details");
    expect(details).not.toHaveAttribute("open");
    expect(within(details).getByRole("button", { name: "Change folder" })).toBeInTheDocument();
    expect(within(details).getByRole("button", { name: "Disconnect sync" })).toBeInTheDocument();
  });

  it("auto-expands folder details when reconnect is required", async () => {
    await i18n.changeLanguage("en");
    setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        reconnect_required: true,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      }),
    });
    const summary = await screen.findByText("Sync folder details");
    const details = summary.closest("details");
    if (!details) throw new Error("expected the folder actions to be inside details");
    expect(details).toHaveAttribute("open");
  });

  it("keeps backup separate and reveals individual migration formats on demand", async () => {
    await i18n.changeLanguage("en");
    setupSync();
    const backup = (await screen.findByRole("heading", { name: "Backup" })).closest("section");
    if (!backup) throw new Error("expected backup section");
    const database = within(backup).getByText("Database backup");
    expect(within(backup).getByRole("button", { name: "Back up now" })).toBeVisible();
    const section = screen.getByRole("heading", { name: "Data migration" }).closest("section");
    if (!section) throw new Error("expected migration section");
    expect(within(section).getByText("Settings profile (JSON)")).not.toBeVisible();
    const user = userEvent.setup();
    const summary = within(section)
      .getByText(/Import or export individual files/)
      .closest("summary");
    if (!summary) throw new Error("expected migration disclosure");
    await user.click(summary);
    expect(summary.closest("details")).toHaveAttribute("open");
    const profile = within(section).getByText("Settings profile (JSON)");
    expect(
      within(section).getByText(
        "Transfer settings only (no articles or credentials). Contains server URLs and usernames; keep private.",
      ),
    ).toBeVisible();
    expect(
      within(section).getByText(
        "Transfer feed tags manually via JSON. Feed tag names are stored in plain text; keep the file private.",
      ),
    ).toBeVisible();
    const opml = within(section).getByRole("heading", { name: "Subscription list (OPML)" });
    const feedTags = within(section).getByText("Feed tags (JSON)");
    expect(database.compareDocumentPosition(profile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(profile.compareDocumentPosition(opml) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(opml.compareDocumentPosition(feedTags) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: "Data migration" })).toHaveLength(1);
  });
  it("runs database backup and log directory actions from Sync and data", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const { calls } = setupSync();
    await screen.findByRole("heading", { name: "Data migration" });
    await user.click(screen.getByRole("button", { name: "Back up now" }));
    await waitFor(() => expect(calls).toContainEqual({ cmd: "backup_database", args: {} }));
    expect(screen.getByText("Open log directory")).not.toBeVisible();
    await user.click(screen.getByText("Maintenance"));
    await user.click(screen.getByRole("button", { name: "Open log directory" }));
    await waitFor(() => expect(calls).toContainEqual({ cmd: "open_log_dir", args: {} }));
    expect(useUiStore.getState().toastMessage?.message).toBe("Database backed up");
  });

  it("does not start the plaintext migration until the confirmation is accepted", async () => {
    const user = userEvent.setup();
    const { calls } = setupSync();
    await user.click(screen.getByText("メンテナンス"));
    const combobox = await screen.findByRole("combobox", { name: "認証情報の保存先" });
    expect(combobox).toHaveTextContent("OS の認証情報ストア（推奨）");

    await user.click(combobox);
    await user.click(await screen.findByRole("option", { name: "ローカルファイル（暗号化なし）" }));

    const dialog = await screen.findByRole("dialog", { name: "ローカルファイル（暗号化なし）に切り替えますか？" });
    expect(dialog).toHaveTextContent("全アカウントの FreshRSS API パスワードと Cloudflare Access トークン");
    expect(dialog).toHaveTextContent("暗号化されていないローカルファイル");
    expect(dialog).toHaveTextContent("平文で読み取られる可能性");
    expect(calls.some(({ cmd }) => cmd === "set_credential_storage")).toBe(false);

    await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(calls.some(({ cmd }) => cmd === "set_credential_storage")).toBe(false);
    expect(screen.getByRole("combobox", { name: "認証情報の保存先" })).toHaveTextContent("OS の認証情報ストア（推奨）");
  });

  it("does not migrate when the plaintext confirmation is dismissed with Escape", async () => {
    const user = userEvent.setup();
    const { calls } = setupSync();
    await user.click(screen.getByText("メンテナンス"));
    const combobox = await screen.findByRole("combobox", { name: "認証情報の保存先" });

    await user.click(combobox);
    await user.click(await screen.findByRole("option", { name: "ローカルファイル（暗号化なし）" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(calls.some(({ cmd }) => cmd === "set_credential_storage")).toBe(false);
    expect(screen.getByRole("combobox", { name: "認証情報の保存先" })).toHaveTextContent("OS の認証情報ストア（推奨）");
  });

  it("migrates once when the plaintext confirmation is accepted with the keyboard", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const { calls } = setupSync();
    await user.click(screen.getByText("Maintenance"));
    const combobox = await screen.findByRole("combobox", { name: "Credential storage" });

    await user.click(combobox);
    await user.click(await screen.findByRole("option", { name: "Local file (unencrypted)" }));

    const dialog = await screen.findByRole("dialog", { name: "Switch to local file (unencrypted)?" });
    expect(dialog).toHaveTextContent("All accounts’ FreshRSS API passwords and Cloudflare Access tokens");
    expect(dialog).toHaveTextContent("unencrypted local file");
    const confirmButton = within(dialog).getByRole("button", { name: "Switch" });
    await waitFor(() => expect(confirmButton).toHaveFocus());

    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(calls.filter(({ cmd }) => cmd === "set_credential_storage")).toEqual([
        { cmd: "set_credential_storage", args: { storage: "local_file" } },
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("combobox", { name: "Credential storage" })).toHaveTextContent("Local file (unencrypted)");
  });

  it("restores the previous selection and shows the error when the plaintext migration fails", async () => {
    const user = userEvent.setup();
    const { calls } = setupSync({
      setCredentialStorage: () => {
        throw new Error("keyring unavailable");
      },
    });
    await user.click(screen.getByText("メンテナンス"));
    const combobox = await screen.findByRole("combobox", { name: "認証情報の保存先" });

    await user.click(combobox);
    await user.click(await screen.findByRole("option", { name: "ローカルファイル（暗号化なし）" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "切り替える" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("認証情報の保存先を変更できませんでした");
    expect(screen.getByRole("combobox", { name: "認証情報の保存先" })).toHaveTextContent("OS の認証情報ストア（推奨）");
    expect(calls.filter(({ cmd }) => cmd === "set_credential_storage")).toHaveLength(1);
  });

  it("keeps the cleanup warning after the plaintext migration reports incomplete cleanup", async () => {
    const user = userEvent.setup();
    setupSync({
      setCredentialStorage: (storage) => ({ storage, configurable: true, cleanup_incomplete: true }),
    });
    await user.click(screen.getByText("メンテナンス"));
    const combobox = await screen.findByRole("combobox", { name: "認証情報の保存先" });

    await user.click(combobox);
    await user.click(await screen.findByRole("option", { name: "ローカルファイル（暗号化なし）" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "切り替える" }));

    expect(
      await screen.findByText(
        "保存先を変更しましたが、以前の保存先から認証情報を削除できませんでした。再度切り替えるか手動で削除してください。",
      ),
    ).toBeVisible();
    expect(screen.getByRole("combobox", { name: "認証情報の保存先" })).toHaveTextContent(
      "ローカルファイル（暗号化なし）",
    );
    expect(useUiStore.getState().toastMessage).toEqual({
      message:
        "保存先を変更しましたが、以前の保存先から認証情報を削除できませんでした。再度切り替えるか手動で削除してください。",
      severity: "warning",
    });
  });

  it("shows the local-file credential warning only when local file storage is selected", async () => {
    await i18n.changeLanguage("en");
    setupSync({ credentialStorage: { storage: "os_keychain", configurable: true } });
    await userEvent.setup().click(screen.getByText("Maintenance"));
    await screen.findByRole("combobox", { name: "Credential storage" });
    expect(screen.queryByText(/Credentials are stored unencrypted/)).not.toBeInTheDocument();
    expect(screen.getByText("Choose where credentials for all accounts are stored.")).toBeVisible();
  });

  it("shows the local-file credential warning when local file storage is selected", async () => {
    await i18n.changeLanguage("en");
    setupSync({ credentialStorage: { storage: "local_file", configurable: true } });
    await userEvent.setup().click(screen.getByText("Maintenance"));
    await screen.findByRole("combobox", { name: "Credential storage" });
    expect(
      screen.getByText(
        "Credentials are stored unencrypted. Other apps running as your user can read them in plain text.",
      ),
    ).toBeVisible();
  });

  it.each([
    { language: "en", kind: "macos", store: "Keychain", option: "Keychain (recommended)" },
    {
      language: "en",
      kind: "windows",
      store: "Windows Credential Manager",
      option: "Windows Credential Manager (recommended)",
    },
    { language: "en", kind: "linux", store: "the OS credential store", option: "OS credential store (recommended)" },
    { language: "en", kind: "unknown", store: "the OS credential store", option: "OS credential store (recommended)" },
    { language: "ja", kind: "macos", store: "キーチェーン", option: "キーチェーン（推奨）" },
    {
      language: "ja",
      kind: "windows",
      store: "Windows 資格情報マネージャー",
      option: "Windows 資格情報マネージャー（推奨）",
    },
    { language: "ja", kind: "unknown", store: "OS の認証情報ストア", option: "OS の認証情報ストア（推奨）" },
  ] as const)(
    "opens credential storage details from the info button with the $kind recommended store ($language)",
    async ({ language, kind, store, option }) => {
      usePlatformStore.setState((state) => ({ platform: { ...state.platform, kind }, loaded: true }));
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      setupSync();
      await user.click(screen.getByText(language === "en" ? "Maintenance" : "メンテナンス"));
      const combobox = await screen.findByRole("combobox", {
        name: language === "en" ? "Credential storage" : "認証情報の保存先",
      });
      expect(combobox).toHaveTextContent(option);
      await user.click(
        screen.getByRole("button", {
          name: language === "en" ? "Show credential storage details" : "認証情報の保存先の詳細を表示",
        }),
      );
      const expected =
        language === "en"
          ? `Switching storage moves saved FreshRSS API passwords and Cloudflare Access tokens for all accounts. Local file storage avoids OS access prompts, but other apps running as your user can read them in plain text. We recommend ${store}.`
          : `保存先を切り替えると、全アカウントの FreshRSS API パスワードと Cloudflare Access トークンを移行します。「ローカルファイル」では OS のアクセス確認は出ませんが、同じユーザーで動く他のアプリからも平文で読み取れるため、通常は${store}を推奨します。`;
      expect(screen.getByText(expected)).toBeVisible();
    },
  );

  it("opens folder sync details from the heading info button", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    setupSync();
    await screen.findByRole("heading", { name: "Sync between devices", level: 3 });
    await user.click(screen.getByRole("button", { name: "Show folder sync details" }));
    expect(
      screen.getByText(
        "Choose the same folder on every device using this FreshRSS account. Syncs automatically on startup, wake from sleep, regular sync completion, subscription refresh, and feed tag edits (including via MCP). While paused, edits on this device are not exchanged with other devices.",
      ),
    ).toBeVisible();
  });

  it("opens feed tag JSON transfer details from the heading info button", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    setupSync();
    await user.click(screen.getByText(/Import or export individual files/));
    await screen.findByRole("heading", { name: "Feed tags (JSON)" });
    await user.click(screen.getByRole("button", { name: "Show feed tag JSON transfer details" }));
    expect(
      screen.getByText(
        /For one-off manual transfers separate from folder sync\. Includes feed tags with no subscriptions\./,
      ),
    ).toBeVisible();
  });

  it("keeps the sync folder full path in the settings status and out of calls and logs", async () => {
    await i18n.changeLanguage("en");
    const fullPath = "/Users/alice/Private Sync Location";
    const { calls } = setupSync({
      syncStatus: () => ({
        configured: true,
        enabled: true,
        sync_folder_name: "Private Sync Location",
        sync_folder_path: fullPath,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      }),
    });
    expect((await screen.findAllByText("On")).length).toBeGreaterThan(0);
    expect(JSON.stringify(calls)).not.toContain(fullPath);
    expect(await screen.findByText(fullPath)).not.toBeVisible();
    await userEvent.setup().click(screen.getByText("Sync folder details"));
    expect(screen.getByText(fullPath)).toBeVisible();
  });

  it("shows migration-specific empty states when there are no accounts", async () => {
    await i18n.changeLanguage("en");
    setupSync({ accounts: [] });
    expect(await screen.findByText(i18n.t("settings:data.opml_no_account"))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("settings:data.feed_tag_transfer_no_account"))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("settings:labels.no_account"))).not.toBeInTheDocument();
  });

  it("explains an unavailable database size in the optimization description without repeating the status", async () => {
    await i18n.changeLanguage("en");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      setupSync({
        databaseInfo: () => {
          throw new Error("database info unavailable");
        },
      });
      await userEvent.setup().click(screen.getByText("Maintenance"));
      expect(await screen.findByText(i18n.t("settings:data.vacuum_size_unavailable"))).toBeVisible();
      expect(screen.getByText(i18n.t("settings:data.database_size_error"))).toBeVisible();
    } finally {
      consoleError.mockRestore();
    }
  });
});
