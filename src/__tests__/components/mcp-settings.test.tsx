import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import { createSchemaVersionedQueryKey } from "@/api/schemas/runtime-contracts";
import { FeedTagSyncSection } from "@/components/settings/account-detail/feed-tag-sync-section";
import { McpSettings } from "@/components/settings/mcp-settings";
import { syncFeedTags } from "@/hooks/use-feed-tag-sync";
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
  initialLookup = Promise.resolve(),
  firstExchange = Promise.resolve(),
  reportExchange = false,
  copy = () => null,
  clientArgs = defaultClientArgs,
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
  let syncStatusFailed = false;
  let accessFailed = false;
  let failNextInboxChange = false;
  let accessDelay: Promise<void> | undefined = initialLookup;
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
      case "get_feed_tag_sync":
        if (syncStatusFailed) throw new Error("Sync status is temporarily unavailable");
        return {
          configured,
          reconnect_required: reconnect,
          enabled,
          changes: [],
          inbox_folder: inbox ? "fixture/inbox" : null,
          report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
        };
      case "configure_feed_tag_sync":
        if (failNextInboxChange) {
          failNextInboxChange = false;
          throw new Error("Inbox setup failed");
        }
        inbox =
          typeof args.setting === "object" &&
          args.setting !== null &&
          "action" in args.setting &&
          args.setting.action === "enable_inbox";
        disconnected = false;
        return true;
      case "run_feed_tag_sync":
        return firstExchange.then(() =>
          reportExchange ? [{ account_id: "remote", failed: false, rejected: 0, changed: false }] : [],
        );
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
        const snapshot = {
          read_granted: readGranted,
          organization_granted: organizationGranted,
          organization_status: !organizationGranted ? "disabled" : disconnected ? "unavailable" : "enabled",
          status:
            !readGranted && !organizationGranted && !inbox ? "disabled" : disconnected ? "unavailable" : "enabled",
          write_status: !enabled ? "blocked" : !inbox ? "disabled" : disconnected ? "unavailable" : "enabled",
          command: missing ? null : command,
          ...(clientArgs.length > 0 ? { client_args: clientArgs } : {}),
        };
        const delay = accessDelay;
        accessDelay = undefined;
        return delay ? delay.then(() => snapshot) : snapshot;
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
    mountLabelsSync: () => render(<FeedTagSyncSection accountId="remote" />, { wrapper }),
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
    failSyncStatus: (fail: boolean) => {
      syncStatusFailed = fail;
    },
    failInbox: () => {
      failNextInboxChange = true;
    },
    delayAccess: (until: Promise<void>) => {
      accessDelay = until;
    },
  };
}

it("preselects the eligible account and enables MCP with agent intake", async () => {
  const user = userEvent.setup();
  const { calls } = setup();
  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  expect(screen.getByRole("combobox")).toBeVisible();
  expect(await screen.findByRole("switch", { name: "Allow MCP clients to organize subscriptions" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  expect(await screen.findByText("Read subscriptions and their folders")).toBeVisible();
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync")).toBe(false);
  await user.click(intake);
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: "enable_inbox" } },
  });
  await user.click(await screen.findByRole("button", { name: "Copy connection settings" }));
  expect(await screen.findByText("Copied")).toBeVisible();
  expect(calls).toContainEqual({
    cmd: "copy_to_clipboard",
    args: { text: JSON.stringify({ mcpServers: { urr: { command, args: ["--account", "remote"] } } }) },
  });
  await user.click(intake);
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Copy connection settings" })).not.toBeInTheDocument(),
  );
  expect(useUiStore.getState().selectedAccountId).toBe("remote");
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

it.each(["retry", "revoke"])("can %s agent intake when MCP fails to start", async (action) => {
  const user = userEvent.setup();
  const { calls } = setup({ inbox: true, disconnected: true });
  await screen.findByText(/MCP service could not start/);
  expect(screen.getByText(/^Read shared feed tags/)).toBeVisible();
  const intake = screen.getByRole("switch", { name: "Agent requests" });
  expect(intake).toHaveAttribute("aria-checked", "true");
  await user.click(action === "retry" ? screen.getByRole("button", { name: "Retry" }) : intake);
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: action === "retry" ? "enable_inbox" : "disable_inbox" } },
  });
  await waitFor(() => expect(screen.queryByText(/MCP service could not start/)).not.toBeInTheDocument());
});

it("waits to enable intake until its MCP capabilities are known and allows revocation during file exchange", async () => {
  const user = userEvent.setup();
  const lookup = createDeferred<void>();
  const exchange = createDeferred<void>();
  const { calls } = setup({ initialLookup: lookup.promise, firstExchange: exchange.promise });
  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  try {
    expect(intake).toHaveAttribute("aria-disabled", "true");
    await user.click(intake);
    expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync")).toBe(false);
    await act(async () => lookup.resolve());
    expect(await screen.findByText(/Create shared feed tags/)).toBeVisible();
    await user.click(intake);
    await waitFor(() => expect(calls.some(({ cmd }) => cmd === "run_feed_tag_sync")).toBe(true));
    await user.click(intake);
    await waitFor(() => expect(intake).toHaveAttribute("aria-checked", "false"));
    expect(calls).toContainEqual({
      cmd: "configure_feed_tag_sync",
      args: { accountId: "remote", setting: { action: "disable_inbox" } },
    });
  } finally {
    await act(async () => {
      lookup.resolve();
      exchange.resolve();
    });
  }
  await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "run_feed_tag_sync")).toHaveLength(2));
  expect(intake).toHaveAttribute("aria-checked", "false");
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

it("keeps the JSON inbox available without exposing MCP on Store installations", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  const { calls } = setup();
  expect(await screen.findByRole("switch", { name: "Agent requests" })).toBeVisible();
  expect(await screen.findByText(/unavailable in this build/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Copy connection settings" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_local_mcp_access")).toBe(false);
});

it("lets the user disable agent intake while MCP status is being refreshed", async () => {
  const user = userEvent.setup();
  const { calls, delayAccess, queryClient } = setup({ inbox: true });
  await screen.findByRole("button", { name: "Copy connection settings" });
  const refresh = createDeferred<void>();
  delayAccess(refresh.promise);
  await act(async () => {
    void queryClient.refetchQueries({ queryKey: queryKeys.localMcpAccess.byAccount("remote") });
  });
  try {
    await user.click(screen.getByRole("switch", { name: "Agent requests" }));
    expect(calls).toContainEqual({
      cmd: "configure_feed_tag_sync",
      args: { accountId: "remote", setting: { action: "disable_inbox" } },
    });
  } finally {
    await act(async () => refresh.resolve());
  }
});

it("retries an MCP status error while allowing the intake to be disabled", async () => {
  const user = userEvent.setup();
  const { failAccess, queryClient } = setup({ inbox: true });
  await screen.findByRole("button", { name: "Copy connection settings" });
  failAccess(true);
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.localMcpAccess.byAccount("remote") }));
  expect(await screen.findByText(/Could not check access/)).toBeVisible();
  expect(screen.getByRole("switch", { name: "Agent requests" })).not.toHaveAttribute("aria-disabled");
  failAccess(false);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByText(/Could not check access/)).not.toBeInTheDocument());
});

it.each([
  { initiallyOn: false, action: "enable_inbox", name: "Retry enabling requests" },
  { initiallyOn: true, action: "disable_inbox", name: "Retry disabling requests" },
])("retries $action explicitly without granting MCP access", async ({ initiallyOn, action, name }) => {
  const user = userEvent.setup();
  const { calls, failInbox } = setup({ inbox: initiallyOn });

  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  failInbox();
  await user.click(intake);
  const retry = await screen.findByRole("button", { name });
  expect(intake).toHaveAttribute("aria-checked", String(initiallyOn));
  await user.click(retry);
  await waitFor(() => expect(intake).toHaveAttribute("aria-checked", String(!initiallyOn)));
  expect(calls.filter(({ cmd }) => cmd === "configure_feed_tag_sync")).toEqual(
    Array.from({ length: 2 }, () => ({
      cmd: "configure_feed_tag_sync",
      args: { accountId: "remote", setting: { action } },
    })),
  );
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
});

it("keeps cached settings and the selected account after account refresh fails", async () => {
  const { failAccounts, queryClient } = setup();

  const account = await screen.findByRole("combobox");
  const read = await screen.findByRole("switch", { name: "Agent requests" });
  failAccounts();
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.accounts.root }));
  expect(await screen.findByText(/Showing the last loaded accounts/)).toBeVisible();
  expect(account).toHaveTextContent("News");
  expect(read).toBeVisible();
  expect(screen.getByRole("switch", { name: "Agent requests" })).toBeVisible();
});

it("retains the explicit inbox enable retry through a status error and an unrelated successful exchange", async () => {
  const user = userEvent.setup();
  const { calls, failInbox, failSyncStatus, queryClient } = setup({ reportExchange: true });

  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  failInbox();
  await user.click(intake);
  await screen.findByRole("button", { name: "Retry enabling requests" });

  failSyncStatus(true);
  const queryKey = [...createSchemaVersionedQueryKey("feedTagSync"), "remote"];
  await act(() => queryClient.refetchQueries({ queryKey, exact: true }));
  expect(queryClient.getQueryState(queryKey)?.status).toBe("error");
  expect(await screen.findByRole("button", { name: "Retry enabling requests" })).toBeVisible();

  await act(() => syncFeedTags(queryClient));
  expect(queryClient.getQueryState(queryKey)?.status).toBe("error");
  expect(intake).toHaveAttribute("aria-checked", "false");
  const retry = await screen.findByRole("button", { name: "Retry enabling requests" });
  expect(calls.filter(({ cmd }) => cmd === "configure_feed_tag_sync")).toHaveLength(1);

  failSyncStatus(false);
  await user.click(retry);
  await waitFor(() => expect(intake).toHaveAttribute("aria-checked", "true"));
  expect(calls.filter(({ cmd }) => cmd === "configure_feed_tag_sync")).toEqual(
    Array.from({ length: 2 }, () => ({
      cmd: "configure_feed_tag_sync",
      args: { accountId: "remote", setting: { action: "enable_inbox" } },
    })),
  );
});

it("reports successful manual label sync while retaining the inbox setup retry only in MCP settings", async () => {
  const user = userEvent.setup();
  const { failInbox, mountLabelsSync } = setup({ reportExchange: true });

  const inbox = await screen.findByRole("switch", { name: "Agent requests" });
  failInbox();
  await user.click(inbox);
  const retry = await screen.findByRole("button", { name: "Retry enabling requests" });

  const labels = within(mountLabelsSync().container);
  const sync = await labels.findByRole("button", { name: "Sync feed tags now" });
  expect(labels.queryByRole("alert")).not.toBeInTheDocument();
  await user.click(sync);
  expect(await labels.findByRole("button", { name: "Sync completed" })).toBeVisible();
  expect(labels.queryByRole("alert")).not.toBeInTheDocument();
  expect(retry).toBeVisible();
  expect(inbox).toHaveAttribute("aria-checked", "false");
});

it("requires selecting an account again when the selected account is removed", async () => {
  const user = userEvent.setup();
  const { calls, queryClient, removeRemote } = setup({ inbox: true });

  expect(await screen.findByRole("switch", { name: "Agent requests" })).toHaveAttribute("aria-checked", "true");

  removeRemote();
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.accounts.root }));
  expect(await screen.findByText(/The selected account is no longer available/)).toBeVisible();
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
  expect(calls).not.toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });

  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "Spare" }));
  expect(await screen.findByRole("switch", { name: "Agent requests" })).toHaveAttribute("aria-checked", "false");
  expect(calls).toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });
});

it("grants and revokes local reads without creating a sync inbox", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ selected: "local", configured: false, enabled: false });
  const toggle = await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" });
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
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
  "targets the selected FreshRSS account when sync is inactive (configured=%s)",
  async (configured) => {
    const user = userEvent.setup();
    setup({ selected: "local", configured, enabled: false });
    await user.click(await screen.findByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: "News" }));
    expect(await screen.findByText(configured ? /Sync is paused/ : /No sync folder/)).toBeVisible();
    expect(screen.getByRole("switch", { name: "Agent requests" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: /Feed tags/i }));
    expect(useUiStore.getState()).toMatchObject({
      settingsCategory: "labels",
      settingsLabelsAccountId: "remote",
      settingsAccountId: null,
      selectedAccountId: "local",
    });
  },
);

it("explains a missing companion while leaving JSON intake usable", async () => {
  setup({ missing: true });
  expect(await screen.findByText(/Could not find urr-mcp/)).toBeVisible();
  expect(screen.getByRole("switch", { name: "Allow MCP clients on this device to read" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(await screen.findByRole("switch", { name: "Agent requests" })).not.toHaveAttribute("aria-disabled");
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
  expect(screen.getByRole("button", { name: "Copy connection settings" })).toBeVisible();
});

it("explains Store limitations even with only a local account", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  setup({ localOnly: true });
  expect(await screen.findByText(/JSON requests require/)).toBeVisible();
  expect(screen.getByText(/unavailable in this build/)).toBeVisible();
  expect(screen.queryByRole("switch")).toBeNull();
});

it("offers disconnect instead of resuming a previous FreshRSS identity", async () => {
  const { mountLabelsSync } = setup({ enabled: false, reconnect: true });
  expect(await screen.findByText(/This account has changed/)).toBeVisible();
  expect(screen.getByRole("switch", { name: "Agent requests" })).toHaveAttribute("aria-disabled", "true");
  const labels = within(mountLabelsSync().container);
  expect(await labels.findByRole("button", { name: "Disconnect sync" })).toBeVisible();
  expect(labels.queryByRole("button", { name: /Resume|Change folder/ })).toBeNull();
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
});
