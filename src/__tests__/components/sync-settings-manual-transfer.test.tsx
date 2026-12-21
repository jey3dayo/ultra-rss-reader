import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import "@tests/helpers/i18n-setup";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeedTagSyncStatus } from "@/api/schemas";
import { SyncSettings } from "@/components/settings/sync-settings";
import { queryKeys } from "@/lib/query/query-invalidation";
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

const preview = {
  revision: "b".repeat(64),
  rows: [{ name: "Comic", status: "add", links: { add: 1, existing: 0, unmatched: 0, conflict: 0 } }],
};

type AccountFixture = {
  id: string;
  name: string;
  kind: string;
  serverUrl: string | null;
};

const accountsFixture: AccountFixture[] = [
  { id: "local", name: "Local fixture", kind: "Local", serverUrl: null },
  { id: "remote-a", name: "First FreshRSS", kind: "FreshRss", serverUrl: "https://first.example.test" },
  { id: "remote-b", name: "Second FreshRSS", kind: "FreshRss", serverUrl: "https://second.example.test" },
  { id: "other", name: "Other fixture", kind: "Other", serverUrl: null },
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

function setupSync({
  accounts = accountsFixture,
  listAccounts = () => createAccountsData(accounts),
  previewImport = () => preview,
  importTags = () => true,
  settingsSyncAccountId = null,
}: {
  accounts?: AccountFixture[];
  listAccounts?: () => unknown;
  previewImport?: (accountId: string) => unknown;
  importTags?: (accountId: string) => unknown;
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
        return {
          status: "disabled",
          write_status: "disabled",
          read_granted: false,
          organization_granted: false,
          organization_status: "disabled",
          command: null,
        };
      case "preview_feed_tag_import":
        return previewImport(args.accountId);
      case "import_feed_tags":
        return importTags(args.accountId);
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

describe("SyncSettings manual JSON transfer", () => {
  it("shows the manual transfer lead and lists Local and FreshRSS accounts as transfer targets", async () => {
    setupSync();

    expect(await screen.findByRole("heading", { name: "Manual file transfer (JSON)" })).toBeVisible();
    expect(
      screen.getByText(
        "Use the sync folder above for everyday sync between devices. Use the JSON files below to move to another account or for one-off backups.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "Settings profile" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Transfer feed tags" })).toBeVisible();

    const picker = await screen.findByRole("combobox", { name: "Target account" });
    await userEvent.setup().click(picker);

    expect(await screen.findByRole("option", { name: "Local fixture" })).toBeVisible();
    expect(screen.getByRole("option", { name: "First FreshRSS" })).toBeVisible();
    expect(screen.getByRole("option", { name: "Second FreshRSS" })).toBeVisible();
    expect(screen.queryByRole("option", { name: "Other fixture" })).not.toBeInTheDocument();
  });

  it("previews and applies additions only for the selected target account through the sync screen", async () => {
    const user = userEvent.setup();
    const { calls, queryClient } = setupSync();
    const accountKey = queryKeys.feedTags.byAccount("local");
    queryClient.setQueryData(accountKey, []);
    const file = new File([JSON.stringify({ version: 1, tags: [], assignments: [] })], "tags.json", {
      type: "application/json",
    });

    await screen.findByRole("heading", { name: "Transfer feed tags" });
    await screen.findByRole("combobox", { name: "Target account" });
    const section = getSection("Transfer feed tags");
    await user.upload(within(section).getByLabelText("Import JSON…"), file);

    expect(await within(section).findByText("Review additions")).toBeVisible();
    expect(calls).toContainEqual({
      cmd: "preview_feed_tag_import",
      args: { accountId: "local", tagJson: '{"version":1,"tags":[],"assignments":[]}' },
    });

    await user.click(within(section).getByRole("button", { name: "Apply additions only" }));

    expect(await within(section).findByText("Additions applied.")).toBeVisible();
    expect(calls).toContainEqual({
      cmd: "import_feed_tags",
      args: {
        accountId: "local",
        tagJson: '{"version":1,"tags":[],"assignments":[]}',
        revision: preview.revision,
      },
    });
    expect(queryClient.getQueryState(accountKey)?.isInvalidated).toBe(true);
  });

  it("drops the previous account's preview when the transfer target changes", async () => {
    const user = userEvent.setup();
    setupSync();
    const file = new File([JSON.stringify({ version: 1, tags: [], assignments: [] })], "tags.json", {
      type: "application/json",
    });
    const picker = await screen.findByRole("combobox", { name: "Target account" });

    await user.upload(screen.getByLabelText("Import JSON…"), file);
    expect(await screen.findByText("Review additions")).toBeVisible();

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "First FreshRSS" }));

    await waitFor(() => expect(screen.queryByText("Review additions")).not.toBeInTheDocument());
    expect(screen.getByRole("combobox", { name: "Target account" })).toHaveTextContent("First FreshRSS");
  });

  it("initializes the transfer target from the linked account when eligible", async () => {
    const user = userEvent.setup();
    const { calls } = setupSync({ settingsSyncAccountId: "remote-b" });
    const file = new File([JSON.stringify({ version: 1, tags: [], assignments: [] })], "tags.json", {
      type: "application/json",
    });

    expect(await screen.findByRole("combobox", { name: "Target account" })).toHaveTextContent("Second FreshRSS");

    await user.upload(screen.getByLabelText("Import JSON…"), file);

    expect(await screen.findByText("Review additions")).toBeVisible();
    expect(calls).toContainEqual({
      cmd: "preview_feed_tag_import",
      args: { accountId: "remote-b", tagJson: '{"version":1,"tags":[],"assignments":[]}' },
    });
  });

  it("disables the target account selector while a transfer is pending", async () => {
    const user = userEvent.setup();
    const pending = createDeferred<typeof preview>();
    setupSync({ previewImport: () => pending.promise });
    const file = new File([JSON.stringify({ version: 1, tags: [], assignments: [] })], "tags.json", {
      type: "application/json",
    });
    const picker = await screen.findByRole("combobox", { name: "Target account" });
    expect(picker).toBeEnabled();

    await user.upload(screen.getByLabelText("Import JSON…"), file);

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Target account" })).toBeDisabled());
    await act(async () => {
      pending.resolve(preview);
    });
    expect(await screen.findByText("Review additions")).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Target account" })).toBeEnabled();
  });

  it("disables feed tag transfer actions while the target account is syncing", async () => {
    const user = userEvent.setup();
    useUiStore.setState({
      syncProgress: {
        active: true,
        sessionId: 2,
        kind: "manual_account",
        stage: "account_started",
        total: 1,
        completed: 0,
        currentAccountName: "First FreshRSS",
        activeAccountIds: new Set(["remote-a"]),
        lastSettledSessionId: 0,
      },
    });
    setupSync({ settingsSyncAccountId: "remote-a" });
    await screen.findByRole("combobox", { name: "Target account" });
    const section = getSection("Transfer feed tags");

    expect(within(section).getByRole("button", { name: "Import JSON…" })).toHaveAttribute("aria-disabled", "true");
    expect(within(section).getByRole("button", { name: "Export JSON…" })).toHaveAttribute("aria-disabled", "true");
    const picker = screen.getByRole("combobox", { name: "Target account" });
    expect(picker).toBeEnabled();

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Local fixture" }));

    expect(
      await within(getSection("Transfer feed tags")).findByRole("button", { name: "Import JSON…" }),
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  it("shows loading and account-fetch failure as status instead of an empty or off state", async () => {
    let resolveAccounts: (value: unknown) => void = () => undefined;
    const pending = new Promise((resolve) => {
      resolveAccounts = resolve;
    });
    setupSync({ listAccounts: () => pending });

    expect(screen.getByRole("heading", { name: "Transfer feed tags" })).toBeVisible();
    expect(within(getSection("Transfer feed tags")).getByRole("status")).toHaveTextContent("Loading…");
    expect(within(getSection("Transfer feed tags")).queryByText(/Add an account/)).not.toBeInTheDocument();

    resolveAccounts(createAccountsData(accountsFixture));
    expect(await screen.findByRole("combobox", { name: "Target account" })).toBeVisible();
  });

  it("shows a failed account fetch as an error status rather than no accounts", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    setupSync({
      listAccounts: () => Promise.reject(new Error("accounts unavailable")),
    });

    expect(screen.getByRole("heading", { name: "Transfer feed tags" })).toBeVisible();
    expect(await within(getSection("Transfer feed tags")).findByText("Could not load accounts.")).toBeVisible();
    expect(within(getSection("Transfer feed tags")).queryByText(/Add an account/)).not.toBeInTheDocument();
    expect(
      within(getSection("Transfer feed tags")).queryByRole("button", { name: "Import JSON…" }),
    ).not.toBeInTheDocument();
  });

  it("shows guidance when no Local or FreshRSS account exists for transfer", async () => {
    setupSync({ accounts: [{ id: "other", name: "Other fixture", kind: "Other", serverUrl: null }] });

    expect(screen.getByRole("heading", { name: "Transfer feed tags" })).toBeVisible();
    expect(
      await within(getSection("Transfer feed tags")).findByText("Add an account to manage its feed tags."),
    ).toBeVisible();
  });
});
