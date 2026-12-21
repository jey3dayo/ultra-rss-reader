import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import { McpSettings } from "@/components/settings/mcp-settings";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  useUiStore.setState(useUiStore.getInitialState());
  vi.unstubAllGlobals();
});

const command = String.raw`D:\Applications\RSS リーダー\urr-mcp.exe`;

const defaultClientArgs: readonly string[] = [];

function setup({
  inbox = false,
  missing = false,
  localOnly = false,
  serverUrl = "https://reader.example.test",
  reconnect = false,
  saveFailed = false,
  selected = "remote",
  configured = true,
  enabled = true,
  disconnected = false,
  multiple = false,
  inboxHeld = false,
  syncFailed = false,
  syncLookup,
  copy = () => null,
  clientArgs = defaultClientArgs,
}: {
  inbox?: boolean;
  missing?: boolean;
  localOnly?: boolean;
  serverUrl?: string;
  reconnect?: boolean;
  saveFailed?: boolean;
  selected?: string;
  configured?: boolean;
  enabled?: boolean;
  disconnected?: boolean;
  multiple?: boolean;
  inboxHeld?: boolean;
  syncFailed?: boolean;
  syncLookup?: Promise<void>;
  copy?: () => unknown;
  clientArgs?: readonly string[];
} = {}) {
  const accounts = createSampleAccounts()
    .slice(0, localOnly ? 1 : 2)
    .map((account, i) => ({
      ...account,
      id: i ? "remote" : "local",
      name: i ? "News" : "Local fixture",
      kind: i || multiple ? "FreshRss" : "Local",
      server_url: i || multiple ? serverUrl : null,
    }));
  let readGranted = false;
  let organizationGranted = false;
  let accountsFailed = false;
  let remoteRemoved = false;
  let accessFailed = false;
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_accounts":
        if (accountsFailed) throw new Error("Accounts are temporarily unavailable");
        return remoteRemoved
          ? accounts
              .filter(({ id }) => id !== "remote")
              .map((account) => ({
                ...account,
                kind: "FreshRss",
                server_url: "https://spare.example.test",
                name: "Spare",
              }))
          : accounts;
      case "get_feed_tag_sync": {
        if (syncFailed) throw new Error("Sync status is temporarily unavailable");
        const status = {
          configured,
          reconnect_required: reconnect,
          enabled,
          changes: [],
          inbox_folder: inbox ? "fixture/inbox" : null,
          inbox_held: inboxHeld,
          report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        };
        return syncLookup ? syncLookup.then(() => status) : status;
      }
      case "set_local_mcp_organization_access":
        if (saveFailed) throw new Error("Grant could not be saved");
        if (organizationGranted) disconnected = false;
        organizationGranted = args.enabled === true;
        return null;
      case "set_local_mcp_read_access":
        if (saveFailed) throw new Error("Grant could not be saved");
        if (readGranted) disconnected = false;
        readGranted = args.enabled === true;
        return null;
      case "get_local_mcp_access": {
        if (accessFailed) throw new Error("Access is temporarily unavailable");
        return {
          read_granted: readGranted,
          organization_granted: organizationGranted,
          organization_status: !organizationGranted ? "disabled" : disconnected ? "unavailable" : "enabled",
          status:
            !readGranted && !organizationGranted && !inbox ? "disabled" : disconnected ? "unavailable" : "enabled",
          write_status: !enabled ? "blocked" : !inbox ? "disabled" : disconnected ? "unavailable" : "enabled",
          command: missing ? null : command,
          ...(clientArgs.length > 0 ? { client_args: clientArgs } : {}),
        };
      }
      case "copy_to_clipboard":
        return copy();
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  useUiStore.setState({ selectedAccountId: multiple ? "local" : selected });
  const { wrapper, queryClient } = createQueryWrapper();
  render(<McpSettings />, { wrapper });
  return {
    calls: recorder.calls,
    queryClient,
    removeRemote: () => {
      remoteRemoved = true;
      disconnected = false;
      inbox = false;
    },
    failAccounts: () => {
      accountsFailed = true;
    },
    failAccess: (fail: boolean) => {
      accessFailed = fail;
    },
  };
}

it("preselects the eligible account and links to agent inbox settings", async () => {
  const user = userEvent.setup();
  const { calls } = setup();
  expect(await screen.findByRole("combobox")).toBeVisible();
  expect(await screen.findByText("JSON file intake: Off (set in Sync)")).toBeVisible();
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync")).toBe(false);
  await user.click(screen.getByRole("button", { name: "Open sync settings" }));
  expect(useUiStore.getState()).toMatchObject({
    settingsCategory: "sync",
    settingsSyncAccountId: "remote",
  });
});

it("shows checking instead of off while sync status is loading", async () => {
  const lookup = createDeferred<void>();
  try {
    setup({ syncLookup: lookup.promise });
    expect(await screen.findByRole("combobox")).toBeVisible();
    expect(await screen.findByText("JSON file intake: Checking (set in Sync)")).toBeVisible();
    expect(screen.queryByText("JSON file intake: Off (set in Sync)")).not.toBeInTheDocument();
  } finally {
    await act(async () => lookup.resolve());
  }
});

it("shows needs attention instead of off when sync status fails", async () => {
  setup({ syncFailed: true });
  expect(await screen.findByText("JSON file intake: Needs attention (set in Sync)")).toBeVisible();
  expect(screen.queryByText("JSON file intake: Off (set in Sync)")).not.toBeInTheDocument();
});

it("does not report a held inbox as on", async () => {
  setup({ inbox: true, inboxHeld: true });
  expect(await screen.findByText("JSON file intake: Paused (set in Sync)")).toBeVisible();
  expect(screen.queryByText("JSON file intake: On (set in Sync)")).not.toBeInTheDocument();
});

it("copies the selected account route when more than one account is accepting requests", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ inbox: true, multiple: true });
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "News" }));
  await user.click(await screen.findByRole("button", { name: "Copy connection settings" }));
  expect(calls).toContainEqual({
    cmd: "copy_to_clipboard",
    args: { text: JSON.stringify({ mcpServers: { urr: { command, args: ["--account", "remote"] } } }) },
  });
  expect(useUiStore.getState().selectedAccountId).toBe("local");
});

it("copies the debug pairing directory with the account without including a secret", async () => {
  const user = userEvent.setup();
  const clientArgs = ["--dev-pairing-dir", "/Users/test/Library/Application Support/test/mcp-preview-pairing"];
  const { calls } = setup({ inbox: true, clientArgs });

  await user.click(await screen.findByRole("button", { name: "Copy connection settings" }));
  expect(calls).toContainEqual({
    cmd: "copy_to_clipboard",
    args: { text: JSON.stringify({ mcpServers: { urr: { command, args: ["--account", "remote", ...clientArgs] } } }) },
  });
});

it("reports a clipboard rejection and allows retrying the same client configuration", async () => {
  const user = userEvent.setup();
  const copy = vi
    .fn(() => null)
    .mockImplementationOnce(() => {
      throw new Error("Clipboard is unavailable");
    });
  const { calls } = setup({ copy, inbox: true });

  const button = await screen.findByRole("button", { name: "Copy connection settings" });
  await user.click(button);
  expect(await screen.findByText("Copy failed. Copy the settings below manually.")).toBeVisible();
  expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  expect(screen.getByText(/"mcpServers"/)).toBeVisible();

  await user.click(button);
  expect(await screen.findByText("Copied")).toBeVisible();
  const attempts = calls.filter(({ cmd }) => cmd === "copy_to_clipboard");
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
});

it("shows JSON file intake status without exposing MCP on Store installations", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  const { calls } = setup();
  expect(await screen.findByText("JSON file intake: Off (set in Sync)")).toBeVisible();
  expect(screen.getByRole("button", { name: "Open sync settings" })).toBeVisible();
  expect(await screen.findByText(/unavailable in this build/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Copy connection settings" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_local_mcp_access")).toBe(false);
});

it("retries an MCP status error on the MCP screen", async () => {
  const user = userEvent.setup();
  const { failAccess, queryClient } = setup({ inbox: true });
  await screen.findByRole("button", { name: "Copy connection settings" });
  failAccess(true);
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.localMcpAccess.byAccount("remote") }));
  expect(await screen.findByText(/Could not check access/)).toBeVisible();
  failAccess(false);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByText(/Could not check access/)).not.toBeInTheDocument());
});

it("keeps cached settings and the selected account after account refresh fails", async () => {
  const { failAccounts, queryClient } = setup();

  const account = await screen.findByRole("combobox");
  const read = await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" });
  failAccounts();
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.accounts.root }));
  expect(await screen.findByText(/Showing the last loaded accounts/)).toBeVisible();
  expect(account).toHaveTextContent("News");
  expect(read).toBeVisible();
  expect(screen.getByText("JSON file intake: Off (set in Sync)")).toBeVisible();
});

it("requires selecting an account again when the selected account is removed", async () => {
  const user = userEvent.setup();
  const { calls, queryClient, removeRemote } = setup({ inbox: true });

  expect(await screen.findByText("JSON file intake: On (set in Sync)")).toBeVisible();

  removeRemote();
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.accounts.root }));
  expect(await screen.findByText(/The selected account is no longer available/)).toBeVisible();
  expect(screen.queryByText(/JSON file intake:/)).not.toBeInTheDocument();
  expect(calls).not.toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });

  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "Spare" }));
  expect(await screen.findByText("JSON file intake: Off (set in Sync)")).toBeVisible();
  expect(calls).toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });
});

it("grants and revokes local reads without creating a sync inbox", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ selected: "local", configured: false, enabled: false });
  const toggle = await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" });
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
  expect(screen.queryByText(/JSON file intake:/)).not.toBeInTheDocument();
  expect(screen.getByText("Read subscriptions and feed tags")).toBeVisible();
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_read_access")).toBe(false);
  await user.click(toggle);
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(screen.queryByText("Read subscriptions and feed tags")).toBeNull();
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  expect(calls.filter(({ cmd }) => cmd === "set_local_mcp_read_access")).toEqual(
    [true, false].map((enabled) => ({ cmd: "set_local_mcp_read_access", args: { accountId: "local", enabled } })),
  );
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync" || cmd === "get_feed_tag_sync")).toBe(false);
});

it.each([false, true])(
  "links the selected FreshRSS account to sync when agent inbox is inactive (configured=%s)",
  async (configured) => {
    const user = userEvent.setup();
    setup({ selected: "local", configured, enabled: false });
    await user.click(await screen.findByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: "News" }));
    expect(await screen.findByText("JSON file intake: Off (set in Sync)")).toBeVisible();
    expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open sync settings" }));
    expect(useUiStore.getState()).toMatchObject({
      settingsCategory: "sync",
      settingsSyncAccountId: "remote",
      settingsLabelsAccountId: null,
      settingsAccountId: null,
      selectedAccountId: "local",
    });
  },
);

it("explains a missing companion while keeping the inbox status link", async () => {
  setup({ missing: true });
  expect(await screen.findByText(/Could not find urr-mcp/)).toBeVisible();
  expect(screen.getByRole("switch", { name: "Allow MCP clients on this device to read" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(screen.getByText("JSON file intake: Off (set in Sync)")).toBeVisible();
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
});

it("keeps inbox access visible when the independent permission is revoked", async () => {
  const user = userEvent.setup();
  setup({ inbox: true });
  const toggle = await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" });
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
  expect(screen.getByText(/^Read shared feed tags/)).toBeVisible();
  expect(screen.queryByText("Read subscriptions and their folders")).not.toBeInTheDocument();
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  expect(screen.getByText(/Agent requests allow MCP reads/)).toBeVisible();
  expect(screen.getByText("JSON file intake: On (set in Sync)")).toBeVisible();
  expect(screen.getByRole("button", { name: "Copy connection settings" })).toBeVisible();
});

it("explains Store limitations even with only a local account", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  setup({ localOnly: true });
  expect(await screen.findByText(/JSON requests require/)).toBeVisible();
  expect(screen.getByText(/unavailable in this build/)).toBeVisible();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByText(/JSON file intake:/)).not.toBeInTheDocument();
});

it("retries startup without losing the saved permission", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ selected: "local", disconnected: true });
  const toggle = await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" });
  await user.click(toggle);
  expect(await screen.findByText(/MCP service could not start/)).toBeVisible();
  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(screen.queryByText(/Could not change read access/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync")).toBe(false);
});

it("shows a failed permission save with the switch still off", async () => {
  const user = userEvent.setup();
  setup({ selected: "local", saveFailed: true });
  const toggle = await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" });
  await user.click(toggle);
  expect(await screen.findByText(/Could not change read access/)).toBeVisible();
  expect(toggle).toHaveAttribute("aria-checked", "false");
});

const organize = "Allow MCP clients to organize subscriptions";

it("organizes a local account without enabling other permissions, then revokes all access", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ selected: "local", configured: false, enabled: false });
  const toggle = await screen.findByRole("switch", { name: organize });
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(screen.queryByText(/on the FreshRSS server/)).toBeNull();
  await user.click(toggle);
  expect(await screen.findByText(/Organizing subscriptions allows reading/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Copy connection settings" })).toBeVisible();
  await user.click(toggle);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Copy connection settings" })).toBeNull());
  expect(calls.filter(({ cmd }) => cmd.startsWith("set_local_mcp_") || cmd === "configure_feed_tag_sync")).toEqual(
    [true, false].map((enabled) => ({
      cmd: "set_local_mcp_organization_access",
      args: { accountId: "local", enabled },
    })),
  );
});

it.each(["read", "inbox"])("preserves %s access when revoking organization on FreshRSS", async (source) => {
  const user = userEvent.setup();
  const { calls } = setup({ inbox: source === "inbox", enabled: source === "inbox" });
  const toggle = await screen.findByRole("switch", { name: organize });
  if (source === "read")
    await user.click(screen.getByRole("switch", { name: "Allow MCP clients on this device to read" }));
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(screen.getByText(/on the FreshRSS server/)).toBeVisible();
  expect(screen.getByText(/including unshared changes/)).toBeVisible();
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_organization_access")).toBe(false);
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
  expect(screen.getByText("Read subscriptions and their folders")).toBeVisible();
  expect(screen.queryByText(/^Read shared feed tags/)).toBeNull();
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  expect(screen.getByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync")).toBe(false);
  if (source === "inbox") {
    expect(screen.getByText(/Agent requests allow MCP reads/)).toBeVisible();
    expect(screen.getByText(/^Read shared feed tags/)).toBeVisible();
  }
});

it("offers local tag edits without promising a FreshRSS move when the server URL is missing", async () => {
  setup({ serverUrl: "" });
  expect(await screen.findByRole("switch", { name: organize })).not.toHaveAttribute("aria-disabled");
  expect(screen.getByText(/Moving subscriptions requires/)).toBeVisible();
  expect(screen.queryByRole("switch", { name: "Agent requests" })).toBeNull();
  expect(screen.getByText("JSON file intake: Off (set in Sync)")).toBeVisible();
});
