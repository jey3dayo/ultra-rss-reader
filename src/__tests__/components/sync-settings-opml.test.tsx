import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import "@tests/helpers/i18n-setup";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeedTagSyncStatus } from "@/api/schemas";
import { SyncSettings } from "@/components/settings/sync-settings";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

const { showSaveDialogMock } = vi.hoisted(() => ({ showSaveDialogMock: vi.fn() }));
vi.mock("@/lib/platform/save-dialog", () => ({ showSaveDialog: showSaveDialogMock }));

const idleSyncStatus: FeedTagSyncStatus = {
  configured: false,
  enabled: false,
  changes: [],
  report: { conflicts: [], local_conflicts: [], unmatched: 0 },
};

type AccountFixture = { id: string; name: string; kind: string; serverUrl: string | null };

const accountsFixture: AccountFixture[] = [
  { id: "local", name: "Local fixture", kind: "Local", serverUrl: null },
  { id: "remote", name: "FreshRSS fixture", kind: "FreshRss", serverUrl: "https://reader.example.test" },
];

function setupSync({
  accounts = accountsFixture,
  importOpml = () => ({ feeds: [sampleFeeds[0]], duplicate_count: 2 }),
  exportOpml = () => ({ file_name: "Local-feeds.opml", export_id: "de305d54-75b4-431b-adb2-eb6b9e546014" }),
}: {
  accounts?: AccountFixture[];
  importOpml?: () => unknown;
  exportOpml?: () => unknown;
} = {}) {
  const sampleAccounts = createSampleAccounts();
  const accountsData = accounts.map((fixture) => ({
    ...sampleAccounts[fixture.kind === "FreshRss" ? 1 : 0],
    id: fixture.id,
    name: fixture.name,
    kind: fixture.kind,
    server_url: fixture.serverUrl,
  }));
  const recorder = createTauriMockCallRecorder((cmd) => {
    switch (cmd) {
      case "list_accounts":
        return accountsData;
      case "get_feed_tag_sync":
        return idleSyncStatus;
      case "get_database_info":
        return { db_size_bytes: 1024, wal_size_bytes: 0, shm_size_bytes: 0, total_size_bytes: 1024 };
      case "get_credential_storage":
        return { storage: "os_keychain", configurable: true };
      case "import_opml":
        return importOpml();
      case "export_opml_to_file":
        return exportOpml();
      case "record_notification_history_entry":
        return null;
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  const { wrapper } = createQueryWrapper();
  const firstRun = useUiStore.getState().settingsFirstRunIntent;
  render(<SyncSettings />, { wrapper });
  if (!firstRun) fireEvent.click(screen.getByText(/Import or export individual files/));
  return { calls: recorder.calls };
}

function getIndividualFormats(): HTMLElement {
  const details = screen.getByText(/Import or export individual files/).closest("details");
  if (!details) throw new Error("expected individual file disclosure");
  return details;
}

afterEach(() => {
  teardownTauriMocks();
  useUiStore.setState(useUiStore.getInitialState());
  vi.restoreAllMocks();
});

describe("SyncSettings OPML transfer", () => {
  it("imports an OPML file into the selected Local account and shows the result in the row", async () => {
    const user = userEvent.setup();
    const { calls } = setupSync();
    const section = getIndividualFormats();
    const input = await within(section).findByTestId("opml-import-input");
    expect(input).toHaveAttribute("tabindex", "-1");
    const file = new File(['<opml version="2.0"><body /></opml>'], "feeds.opml", { type: "text/xml" });

    await user.upload(input, file);

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "import_opml",
        args: { accountId: "local", opmlContent: '<opml version="2.0"><body /></opml>' },
      });
    });
    expect(await within(section).findByRole("status")).toHaveTextContent("1 added, 2 duplicates skipped");
    expect(useUiStore.getState().settingsOpen).toBe(false);
  });

  it("exports the selected FreshRSS account through the save dialog", async () => {
    const user = userEvent.setup();
    showSaveDialogMock.mockResolvedValue("/tmp/FreshRSS-feeds.opml");
    const { calls } = setupSync();
    const section = getIndividualFormats();

    await user.click(await within(section).findByRole("combobox", { name: "Subscription list account" }));
    await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
    await user.click(within(section).getByRole("button", { name: "Export OPML" }));

    await waitFor(() => {
      expect(showSaveDialogMock).toHaveBeenCalledWith({
        defaultPath: "FreshRSS fixture-feeds.opml",
        filters: [{ name: "OPML", extensions: ["opml"] }],
      });
      expect(calls).toContainEqual({
        cmd: "export_opml_to_file",
        args: { accountId: "remote", path: "/tmp/FreshRSS-feeds.opml" },
      });
    });
  });

  it("shows an OPML import failure as an alert in the row", async () => {
    const user = userEvent.setup();
    setupSync({
      importOpml: () => {
        throw { type: "UserVisible", message: "Invalid OPML" };
      },
    });
    const section = getIndividualFormats();
    const file = new File(["not opml"], "broken.opml", { type: "text/xml" });

    await user.upload(await within(section).findByTestId("opml-import-input"), file);

    expect(await within(section).findByRole("alert")).toHaveTextContent("Failed to import OPML: Invalid OPML");
  });

  it("disables the account picker and both OPML buttons while an import is in flight", async () => {
    const user = userEvent.setup();
    const pending = createDeferred<unknown>();
    setupSync({ importOpml: () => pending.promise });
    const section = getIndividualFormats();
    const picker = await within(section).findByRole("combobox", { name: "Subscription list account" });
    const file = new File(["<opml />"], "feeds.opml", { type: "text/xml" });

    await user.upload(await within(section).findByTestId("opml-import-input"), file);

    await waitFor(() => expect(picker).toBeDisabled());
    expect(within(section).getByRole("button", { name: "Importing OPML…" })).toBeDisabled();
    expect(within(section).getByRole("button", { name: "Export OPML" })).toBeDisabled();

    pending.resolve({ feeds: [], duplicate_count: 0 });
    await waitFor(() => expect(picker).toBeEnabled());
  });

  it("selects the account from a first-run OPML focus request and focuses the import button", async () => {
    useUiStore.setState({
      settingsSyncAccountId: "remote",
      settingsFirstRunIntent: { phase: "focus-opml", accountId: "local" },
    });
    const { calls } = setupSync();

    const section = getIndividualFormats();
    await waitFor(() => expect(useUiStore.getState().settingsFirstRunIntent).toBeNull());
    expect(await within(section).findByRole("combobox", { name: "Subscription list account" })).toHaveTextContent(
      "Local fixture",
    );
    await waitFor(() => expect(within(section).getByRole("button", { name: "Import OPML" })).toHaveFocus());
    expect(within(section).getByRole("button", { name: "Import OPML" })).toBeVisible();
    expect(calls.some(({ cmd }) => cmd === "import_opml")).toBe(false);
  });
});
