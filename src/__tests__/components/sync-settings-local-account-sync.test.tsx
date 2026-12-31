import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import "@tests/helpers/i18n-setup";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeedTagSyncStatus } from "@/api/schemas";
import { SyncSettings } from "@/components/settings/sync-settings";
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

const disabledMcpAccess = {
  status: "disabled",
  read_granted: false,
  organization_granted: false,
  organization_status: "disabled",
  legacy_inbox_only: false,
  command: null,
};

const importReport = {
  loaded_operations: 0,
  foreign_operations_skipped: 0,
  applied_operations: 0,
  rejected_operations: 0,
  rejected_files: 0,
  conflicted_candidates: 0,
  applied: true,
  folders_upserted: 0,
  feeds_upserted: 0,
  article_states_applied: 0,
  tags_upserted: 0,
  tags_removed: 0,
  article_tags_added: 0,
  article_tags_removed: 0,
  mute_keywords_upserted: 0,
  mute_keywords_removed: 0,
  unmatched_article_keys: 0,
  skipped_removed_tags: 0,
  conflict_count: 0,
};

type AccountFixture = {
  id: string;
  name: string;
  kind: string;
  serverUrl: string | null;
};

type LocalSyncSettings = {
  account_id: string;
  sync_folder_name: string;
  sync_folder_path: string;
  sync_account_id: string;
  device_id: string;
  enabled: boolean;
  last_sync_at?: string | null;
  outbox_count?: number | null;
};

const defaultAccounts: AccountFixture[] = [
  { id: "local", name: "Local fixture", kind: "Local", serverUrl: null },
  { id: "remote", name: "FreshRSS fixture", kind: "FreshRss", serverUrl: "https://reader.example.test" },
];

function createAccountsData(accounts: AccountFixture[]) {
  const sampleAccounts = createSampleAccounts();
  return accounts.map((fixture) => ({
    ...sampleAccounts[0],
    id: fixture.id,
    name: fixture.name,
    kind: fixture.kind,
    server_url: fixture.serverUrl,
  }));
}

function syncFolderName(path: string): string {
  const trimmed = path.trim().replace(/\/+$/u, "");
  return trimmed.split("/").at(-1) || path;
}

function createLocalSyncSettings(accountId: string, overrides: Partial<LocalSyncSettings> = {}): LocalSyncSettings {
  const syncFolderPath = overrides.sync_folder_path ?? "/tmp/UltraRSSReader";
  return {
    account_id: accountId,
    sync_folder_name: syncFolderName(syncFolderPath),
    sync_folder_path: syncFolderPath,
    sync_account_id: `sync-${accountId}`,
    device_id: "device-1",
    enabled: true,
    ...overrides,
  };
}

function setupSync({
  accounts = defaultAccounts,
  listAccounts = () => createAccountsData(accounts),
  getLocalSyncSettings = (accountId: string) => createLocalSyncSettings(accountId),
  setLocalSyncSettings = (accountId: string, syncFolderPath: string, enabled: boolean) =>
    createLocalSyncSettings(accountId, { sync_folder_path: syncFolderPath, enabled }),
  exportLocalSyncOperations = () => ({ operations_written: 0 }),
  importLocalSyncOperations = () => importReport,
  settingsSyncAccountId = null,
}: {
  accounts?: AccountFixture[];
  listAccounts?: () => unknown;
  getLocalSyncSettings?: (accountId: string) => unknown;
  setLocalSyncSettings?: (accountId: string, syncFolderPath: string, enabled: boolean) => unknown;
  exportLocalSyncOperations?: (accountId: string) => unknown;
  importLocalSyncOperations?: (accountId: string) => unknown;
  settingsSyncAccountId?: string | null;
} = {}) {
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_accounts":
        return listAccounts();
      case "get_feed_tag_sync":
        return idleSyncStatus;
      case "configure_feed_tag_sync":
        return true;
      case "run_feed_tag_sync":
        return [];
      case "get_local_mcp_access":
        return disabledMcpAccess;
      case "get_database_info":
        return { db_size_bytes: 1024, wal_size_bytes: 0, shm_size_bytes: 0, total_size_bytes: 1024 };
      case "get_credential_storage":
        return { storage: "os_keychain", configurable: true };
      case "get_local_account_sync_settings":
        return getLocalSyncSettings(String(args.accountId));
      case "set_local_account_sync_settings":
        return setLocalSyncSettings(String(args.accountId), String(args.syncFolderPath), args.enabled !== false);
      case "export_local_account_sync_operations":
        return exportLocalSyncOperations(String(args.accountId));
      case "import_local_account_sync_operations":
        return importLocalSyncOperations(String(args.accountId));
      case "open_sync_folder":
        return null;
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  if (settingsSyncAccountId) useUiStore.setState({ settingsSyncAccountId });
  const { wrapper } = createQueryWrapper();
  render(<SyncSettings />, { wrapper });
  return { calls: recorder.calls };
}

function getSection(heading: string): HTMLElement {
  const section = screen.getByRole("heading", { name: heading }).closest("section");
  if (!section) {
    throw new Error(`expected heading "${heading}" to be inside a section`);
  }

  return section;
}

afterEach(() => {
  teardownTauriMocks();
  useUiStore.setState(useUiStore.getInitialState());
  vi.restoreAllMocks();
});

describe("SyncSettings local account folder sync", () => {
  it("shows the local account section after folder sync and before backup and transfer with the separate folder warning", async () => {
    const { calls } = setupSync();

    const syncHeading = await screen.findByRole("heading", { name: "Sync between devices", level: 3 });
    const heading = await screen.findByRole("heading", { name: "Local account sync" });
    const backupHeading = screen.getByRole("heading", { name: "Backup" });
    expect(
      screen.getByText(
        "Sync subscriptions and article state with operation files. Use a separate folder from feed tag sync.",
      ),
    ).toBeVisible();

    expect(syncHeading.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.compareDocumentPosition(backupHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const localSection = getSection("Local account sync");
    expect(await within(localSection).findByText("Local fixture")).toBeVisible();
    expect(within(localSection).queryByRole("combobox", { name: "Account" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Local account sync" })).toBeVisible();
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "get_local_account_sync_settings", args: { accountId: "local" } });
    });
  });

  it("hides the local account section when no local account exists", async () => {
    const { calls } = setupSync({
      accounts: [
        { id: "remote", name: "FreshRSS fixture", kind: "FreshRss", serverUrl: "https://reader.example.test" },
      ],
    });

    expect(await screen.findByRole("heading", { name: "Sync between devices", level: 3 })).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Local account sync" })).not.toBeInTheDocument();
    });
    expect(calls.some(({ cmd }) => cmd === "get_local_account_sync_settings")).toBe(false);
  });

  it("shows an account picker for multiple local accounts and loads the linked account first", async () => {
    const user = userEvent.setup();
    const { calls } = setupSync({
      accounts: [
        { id: "local-a", name: "Local A", kind: "Local", serverUrl: null },
        { id: "local-b", name: "Local B", kind: "Local", serverUrl: null },
      ],
      settingsSyncAccountId: "local-b",
      getLocalSyncSettings: (accountId) =>
        accountId === "local-b"
          ? createLocalSyncSettings(accountId, { sync_folder_path: "/tmp/b", enabled: true })
          : createLocalSyncSettings(accountId, { sync_folder_path: "/tmp/a", enabled: false }),
    });

    await screen.findByRole("combobox", { name: "Account" });
    const section = getSection("Local account sync");
    const picker = within(section).getByRole("combobox", { name: "Account" });
    expect(picker).toHaveTextContent("Local B");
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "get_local_account_sync_settings", args: { accountId: "local-b" } });
    });
    expect(
      calls.some(({ cmd, args }) => cmd === "get_local_account_sync_settings" && args.accountId === "local-a"),
    ).toBe(false);

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Local A" }));

    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "get_local_account_sync_settings", args: { accountId: "local-a" } });
    });
    await user.click(await screen.findByText("Folder and manual sync"));
    expect(await within(getSection("Local account sync")).findByDisplayValue("/tmp/a")).toBeVisible();
  });

  it("reuses the local sync toggle, help popovers, and folder actions in the sync screen", async () => {
    const user = userEvent.setup();
    let currentPath = "/tmp/UltraRSSReader";
    let currentEnabled = true;
    const { calls } = setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
      getLocalSyncSettings: (accountId) =>
        createLocalSyncSettings(accountId, { sync_folder_path: currentPath, enabled: currentEnabled }),
      setLocalSyncSettings: (accountId, syncFolderPath, enabled) => {
        currentPath = syncFolderPath;
        currentEnabled = enabled;
        return createLocalSyncSettings(accountId, { sync_folder_path: syncFolderPath, enabled });
      },
    });
    const toggle = await screen.findByRole("switch", { name: "Sync automatically" });
    const section = getSection("Local account sync");
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(within(section).getByRole("status")).toHaveTextContent("On");
    expect(
      within(section).getByText(
        "Sync subscriptions and article state with operation files. Use a separate folder from feed tag sync.",
      ),
    ).toBeVisible();
    expect(within(section).queryByText(/It stores Ultra RSS Reader operation files/)).not.toBeInTheDocument();

    await user.click(within(section).getByRole("button", { name: "Show local sync folder details" }));
    expect(screen.getByText(/It stores Ultra RSS Reader operation files/)).toBeVisible();
    expect(screen.queryByText(/Automatically writes and reads operation files/)).not.toBeInTheDocument();

    await user.click(within(section).getByRole("button", { name: "Show automatic sync details" }));
    expect(screen.getByText(/Automatically writes and reads operation files/)).toBeVisible();

    await user.click(toggle);
    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "set_local_account_sync_settings",
        args: { accountId: "local", syncFolderPath: "/tmp/UltraRSSReader", enabled: false },
      });
    });
    expect(within(section).getByRole("status")).toHaveTextContent("Paused");

    await user.click(await screen.findByText("Folder and manual sync"));
    const folderInput = within(section).getByLabelText("Folder path");
    await user.clear(folderInput);
    await user.type(folderInput, "/tmp/NewFolder");
    await user.click(within(section).getByRole("button", { name: "Save folder" }));
    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "set_local_account_sync_settings",
        args: { accountId: "local", syncFolderPath: "/tmp/NewFolder", enabled: false },
      });
    });

    await waitFor(() => expect(within(section).getByRole("button", { name: "Write operations" })).toBeEnabled());
    await user.click(within(section).getByRole("button", { name: "Write operations" }));
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "export_local_account_sync_operations", args: { accountId: "local" } });
    });

    await waitFor(() => expect(within(section).getByRole("button", { name: "Read operations" })).toBeEnabled());
    await user.click(within(section).getByRole("button", { name: "Read operations" }));
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "import_local_account_sync_operations", args: { accountId: "local" } });
    });
  });

  it("shows local sync loading as status instead of an empty folder or off switch", async () => {
    const pending = createDeferred<LocalSyncSettings | null>();
    setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
      getLocalSyncSettings: () => pending.promise,
    });
    await screen.findAllByText("Local fixture");
    const section = getSection("Local account sync");

    expect(within(section).getByRole("status")).toHaveTextContent("Loading…");
    expect(within(section).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(section).queryByLabelText("Folder path")).not.toBeInTheDocument();

    await act(async () => {
      pending.resolve(null);
    });

    expect(await within(section).findByRole("switch", { name: "Sync automatically" })).toBeVisible();
    expect(within(section).getByRole("status")).toHaveTextContent("Not set up");
  });

  it("shows a local sync load failure as an error status instead of unset or off", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
      getLocalSyncSettings: () => Promise.reject(new Error("settings unavailable")),
    });
    await screen.findAllByText("Local fixture");
    const section = getSection("Local account sync");

    expect(await within(section).findByRole("alert")).toHaveTextContent(
      "Failed to save local sync folder: settings unavailable",
    );
    expect(within(section).getByRole("status")).toHaveTextContent("Needs attention");
    expect(within(section).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(section).queryByLabelText("Folder path")).not.toBeInTheDocument();
  });

  it("shows the saved folder full path while paused and opens the local sync folder", async () => {
    const user = userEvent.setup();
    const fullPath = "/Users/alice/Sync/UltraRSSReader/Shared";
    const { calls } = setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
      getLocalSyncSettings: (accountId) =>
        createLocalSyncSettings(accountId, { sync_folder_path: fullPath, enabled: false }),
    });
    await screen.findAllByText("Local fixture");
    const section = getSection("Local account sync");
    const path = await within(section).findByText(fullPath);
    expect(path).not.toBeVisible();
    await user.click(await screen.findByText("Folder and manual sync"));
    expect(path).toBeVisible();
    expect(path).toHaveClass("select-text");
    expect(within(section).getByRole("status")).toHaveTextContent("Paused");
    await user.click(within(section).getByRole("button", { name: "Open folder" }));
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "open_sync_folder", args: { accountId: "local" } });
    });
  });

  it("shows the local sync last sync time and the pending outbox count", async () => {
    setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
      getLocalSyncSettings: (accountId) =>
        createLocalSyncSettings(accountId, { last_sync_at: "2026-12-20T12:34:00Z", outbox_count: 2 }),
    });
    await screen.findAllByText("Local fixture");
    const section = getSection("Local account sync");

    expect(await within(section).findByText("Last synced")).toBeVisible();
    expect(within(section).getByText("Unsent")).toBeVisible();
    expect(within(section).getByText("2 items")).toBeVisible();
  });

  it("shows an unknown outbox count when the count is unavailable", async () => {
    setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
      getLocalSyncSettings: (accountId) =>
        createLocalSyncSettings(accountId, { last_sync_at: null, outbox_count: null }),
    });
    await screen.findAllByText("Local fixture");
    const section = getSection("Local account sync");

    expect(await within(section).findByText("Unknown")).toBeVisible();
  });

  it("disables manual operations and the auto-sync switch while the folder path is unsaved", async () => {
    const user = userEvent.setup();
    setupSync({
      accounts: [{ id: "local", name: "Local fixture", kind: "Local", serverUrl: null }],
    });
    await screen.findAllByText("Local fixture");
    const section = getSection("Local account sync");
    await user.click(await screen.findByText("Folder and manual sync"));
    const folderInput = await within(section).findByLabelText("Folder path");
    await user.clear(folderInput);
    await user.type(folderInput, "/tmp/UnsavedFolder");

    expect(within(section).getByText("Save the changed folder first.")).toBeVisible();
    expect(within(section).getByRole("button", { name: "Write operations" })).toBeDisabled();
    expect(within(section).getByRole("button", { name: "Read operations" })).toBeDisabled();
    expect(within(section).getByRole("switch", { name: "Sync automatically" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(within(section).getByRole("button", { name: "Save folder" })).toBeEnabled();
  });

  it("disables the local account selector while a local sync operation is running", async () => {
    const user = userEvent.setup();
    const pendingSave = createDeferred<LocalSyncSettings>();
    setupSync({
      accounts: [
        { id: "local-a", name: "Local A", kind: "Local", serverUrl: null },
        { id: "local-b", name: "Local B", kind: "Local", serverUrl: null },
      ],
      setLocalSyncSettings: () => pendingSave.promise,
    });
    await screen.findByRole("combobox", { name: "Account" });
    const section = getSection("Local account sync");
    const picker = within(section).getByRole("combobox", { name: "Account" });
    await waitFor(() => expect(picker).toBeEnabled());

    await user.click(await screen.findByText("Folder and manual sync"));
    await user.click(await within(section).findByRole("button", { name: "Save folder" }));

    await waitFor(() => expect(within(section).getByRole("combobox", { name: "Account" })).toBeDisabled());
    await act(async () => {
      pendingSave.resolve(createLocalSyncSettings("local-a"));
    });
    await waitFor(() => expect(within(section).getByRole("combobox", { name: "Account" })).toBeEnabled());
  });

  it("disables local sync actions while the selected account is syncing and re-enables on another account", async () => {
    const user = userEvent.setup();
    useUiStore.setState({
      syncProgress: {
        status: "running",
        sessionId: 2,
        kind: "manual_account",
        stage: "account_started",
        total: 1,
        completed: 0,
        currentAccountName: "Local A",
        activeAccountIds: new Set(["local-a"]),
        lastSettledSessionId: 0,
      },
    });
    setupSync({
      accounts: [
        { id: "local-a", name: "Local A", kind: "Local", serverUrl: null },
        { id: "local-b", name: "Local B", kind: "Local", serverUrl: null },
      ],
      settingsSyncAccountId: "local-a",
    });
    await user.click(await screen.findByText("Folder and manual sync"));
    await screen.findByRole("button", { name: "Save folder" });
    const section = getSection("Local account sync");

    expect(within(section).getByRole("button", { name: "Save folder" })).toBeDisabled();
    expect(within(section).getByRole("button", { name: "Write operations" })).toBeDisabled();
    expect(within(section).getByRole("button", { name: "Read operations" })).toBeDisabled();
    expect(within(section).getByRole("switch", { name: "Sync automatically" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(within(section).getByLabelText("Folder path")).toBeDisabled();

    await user.click(within(section).getByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: "Local B" }));

    await user.click(await screen.findByText("Folder and manual sync"));
    await waitFor(() => {
      expect(within(getSection("Local account sync")).getByRole("button", { name: "Save folder" })).toBeEnabled();
    });
  });
});
