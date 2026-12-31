import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vite-plus/test";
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
  missing = false,
  localOnly = false,
  freshRssOnly = false,
  noAccounts = false,
  accountsPending = false,
  serverUrl = "https://reader.example.test",
  saveFailed = false,
  selected = "remote",
  disconnected = false,
  multiple = false,
  legacyInboxOnly = false,
  initialReadGranted = false,
  initialOrganizationGranted = false,
  copy = () => null,
  clientArgs = defaultClientArgs,
}: {
  missing?: boolean;
  localOnly?: boolean;
  freshRssOnly?: boolean;
  noAccounts?: boolean;
  accountsPending?: boolean;
  serverUrl?: string;
  saveFailed?: boolean;
  selected?: string;
  disconnected?: boolean;
  multiple?: boolean;
  legacyInboxOnly?: boolean;
  initialReadGranted?: boolean;
  initialOrganizationGranted?: boolean;
  copy?: () => unknown;
  clientArgs?: readonly string[];
} = {}) {
  const sampleAccounts = createSampleAccounts();
  const accounts = noAccounts
    ? []
    : freshRssOnly
      ? [
          {
            ...sampleAccounts[1],
            id: "remote",
            name: "News",
            kind: "FreshRss" as const,
            server_url: serverUrl,
          },
        ]
      : sampleAccounts.slice(0, localOnly ? 1 : 2).map((account, i) => ({
          ...account,
          id: i ? "remote" : "local",
          name: i ? "News" : "Local fixture",
          kind: i || multiple ? "FreshRss" : "Local",
          server_url: i || multiple ? serverUrl : null,
        }));
  let readGranted = initialReadGranted;
  let organizationGranted = initialOrganizationGranted;
  let accountsFailed = false;
  let remoteRemoved = false;
  let accessFailed = false;
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_accounts":
        if (accountsPending) return new Promise(() => {});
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
        const hasAccess = readGranted || organizationGranted;
        return {
          read_granted: readGranted,
          organization_granted: organizationGranted,
          organization_status: !organizationGranted ? "disabled" : disconnected ? "unavailable" : "enabled",
          status: !hasAccess ? "disabled" : disconnected ? "unavailable" : "enabled",
          legacy_inbox_only: legacyInboxOnly && !(readGranted && organizationGranted),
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
    },
    failAccounts: () => {
      accountsFailed = true;
    },
    failAccess: (fail: boolean) => {
      accessFailed = fail;
    },
  };
}

it("preselects the eligible account without rendering agent request controls", async () => {
  const { calls } = setup();
  expect(await screen.findByRole("combobox")).toBeVisible();
  const headerContent = screen.getByTestId("settings-content-header").firstElementChild;
  expect(headerContent).toHaveClass("px-5", "sm:px-6");
  expect(headerContent).not.toHaveClass("max-w-[640px]");
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
  expect(screen.queryByText(/JSON file intake/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /sync settings/i })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync" || cmd === "configure_feed_tag_sync")).toBe(false);
});

it("shows a read-only migration hint to old-intake-only users naming both separate permissions without granting access", async () => {
  const { calls } = setup({ legacyInboxOnly: true });
  const hint = await screen.findByRole("note");
  expect(hint).toHaveTextContent(/do not grant MCP access automatically/);
  expect(hint).toHaveTextContent(/Allow MCP clients on this device to read/);
  expect(hint).toHaveTextContent(/Allow MCP clients to organize subscriptions/);
  expect(hint).toHaveTextContent(/older version on another device/);
  expect(screen.getByRole("switch", { name: "Allow MCP clients on this device to read" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  expect(screen.getByRole("switch", { name: organize })).toHaveAttribute("aria-checked", "false");
  expect(
    calls.some(({ cmd }) => cmd === "set_local_mcp_read_access" || cmd === "set_local_mcp_organization_access"),
  ).toBe(false);
});

it("tells explicit-read plus old-intake users that organize permission is still needed for write actions", async () => {
  const { calls } = setup({ legacyInboxOnly: true, initialReadGranted: true });
  const hint = await screen.findByRole("note");
  expect(hint).toHaveTextContent(/Reading now uses local data because read access is on/);
  expect(hint).toHaveTextContent(/require “Allow MCP clients to organize subscriptions”/);
  expect(hint).not.toHaveTextContent(/for read operations/);
  expect(screen.getByRole("switch", { name: organize })).toHaveAttribute("aria-checked", "false");
  expect(
    calls.some(({ cmd }) => cmd === "set_local_mcp_read_access" || cmd === "set_local_mcp_organization_access"),
  ).toBe(false);
});

it("tells organize-only plus old-intake users that explicit read permission is still needed for read-only operations", async () => {
  const { calls } = setup({ legacyInboxOnly: true, initialOrganizationGranted: true });
  const hint = await screen.findByRole("note");
  expect(hint).toHaveTextContent(/read-only operations such as starred articles and mute keywords require/);
  expect(hint).toHaveTextContent(/Allow MCP clients on this device to read/);
  expect(screen.getByRole("switch", { name: "Allow MCP clients on this device to read" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  expect(
    calls.some(({ cmd }) => cmd === "set_local_mcp_read_access" || cmd === "set_local_mcp_organization_access"),
  ).toBe(false);
});

it("hides the legacy migration hint once both explicit permissions are present", async () => {
  setup({ legacyInboxOnly: true, initialReadGranted: true, initialOrganizationGranted: true });
  await screen.findByRole("button", { name: "Copy connection settings" });
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
});

it("copies the selected account route when more than one account has access", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ initialReadGranted: true, multiple: true });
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
  const { calls } = setup({ initialReadGranted: true, clientArgs });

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
  const { calls } = setup({ copy, initialReadGranted: true });

  const button = await screen.findByRole("button", { name: "Copy connection settings" });
  await user.click(button);
  expect(await screen.findByText("Copy failed. Copy the settings below manually.")).toBeVisible();
  expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  const manualConfigRegion = screen.getByRole("region", { name: "MCP connection settings" });
  expect(manualConfigRegion).toHaveClass(
    "overflow-x-auto",
    "border",
    "focus-visible:ring-2",
    "focus-visible:ring-focus-ring",
  );
  expect(manualConfigRegion).toHaveAttribute("tabindex", "0");
  expect(within(manualConfigRegion).getByText(/"mcpServers"/)).toBeVisible();
  expect(within(manualConfigRegion).getByText(/"mcpServers"/)).toHaveClass("whitespace-pre");
  expect(button).toHaveAttribute("data-copy-state", "failed");

  await user.click(button);
  expect(await screen.findByText("Copied")).toBeVisible();
  expect(button).toHaveAttribute("data-copy-state", "copied");
  expect(button.querySelector(".lucide-check")).not.toBeNull();
  const attempts = calls.filter(({ cmd }) => cmd === "copy_to_clipboard");
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
});

it("clears the transient copied check and status after a short delay", async () => {
  const { calls } = setup({ initialReadGranted: true });
  const button = await screen.findByRole("button", { name: "Copy connection settings" });
  vi.useFakeTimers();
  try {
    await act(async () => {
      fireEvent.click(button);
    });
    expect(screen.getByText("Copied")).toBeVisible();
    expect(button).toHaveAttribute("data-copy-state", "copied");
    expect(button.querySelector(".lucide-check")).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
    expect(button).toHaveAttribute("data-copy-state", "idle");
    expect(button.querySelector(".lucide-copy")).not.toBeNull();
    expect(calls.some(({ cmd }) => cmd === "copy_to_clipboard")).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it("renders the normal account picker, switches, and copy controls on Store installations", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  const { calls } = setup({ initialReadGranted: true });
  expect(await screen.findByRole("heading", { name: "MCP" })).toHaveAttribute("data-settings-control", "mcp-account");
  expect(await screen.findByRole("combobox")).toBeVisible();
  expect(screen.getByRole("switch", { name: "Allow MCP clients on this device to read" })).toBeVisible();
  expect(screen.getByRole("switch", { name: organize })).toBeVisible();
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(calls.some(({ cmd }) => cmd === "list_accounts")).toBe(true);
  expect(calls.some(({ cmd }) => cmd === "get_local_mcp_access")).toBe(true);
});

it("renders the normal local MCP controls on Store installations with only a local account", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  const { calls } = setup({ localOnly: true });
  expect(await screen.findByRole("heading", { name: "MCP" })).toHaveAttribute("data-settings-control", "mcp-account");
  expect(await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" })).toBeVisible();
  expect(screen.getByRole("switch", { name: organize })).toBeVisible();
  expect(screen.queryByText(/Microsoft Store version does not support local MCP/)).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "list_accounts")).toBe(true);
  expect(calls.some(({ cmd }) => cmd === "get_local_mcp_access")).toBe(true);
});

it("retries an MCP status error on the MCP screen", async () => {
  const user = userEvent.setup();
  const { failAccess, queryClient } = setup({ initialReadGranted: true });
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
});

it("requires selecting an account again when the selected account is removed", async () => {
  const user = userEvent.setup();
  const { calls, queryClient, removeRemote } = setup({ initialReadGranted: true });
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();

  removeRemote();
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.accounts.root }));
  expect(await screen.findByText(/The selected account is no longer available/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Copy connection settings" })).not.toBeInTheDocument();
  expect(calls).not.toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });

  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "Spare" }));
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(calls).toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });
});

it("grants and revokes local reads without touching sync settings", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ selected: "local" });
  const toggle = await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" });
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_read_access")).toBe(false);
  await user.click(toggle);
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  expect(calls.filter(({ cmd }) => cmd === "set_local_mcp_read_access")).toEqual(
    [true, false].map((enabled) => ({ cmd: "set_local_mcp_read_access", args: { accountId: "local", enabled } })),
  );
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync" || cmd === "get_feed_tag_sync")).toBe(false);
});

it("explains a missing companion while keeping the read permission visible", async () => {
  setup({ missing: true });
  expect(await screen.findByText(/Could not find urr-mcp/)).toBeVisible();
  expect(screen.getByRole("switch", { name: "Allow MCP clients on this device to read" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(screen.queryByRole("switch", { name: "Agent requests" })).not.toBeInTheDocument();
});

it("shows the normal account prompt on Store installations when no MCP account exists", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  const { calls } = setup({ noAccounts: true });
  expect(await screen.findByText("Add a FreshRSS or Local account to use local MCP.")).toBeVisible();
  expect(screen.getByRole("heading", { name: "MCP" })).toHaveAttribute("data-settings-control", "mcp-account");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  expect(screen.queryByText(/Microsoft Store version does not support local MCP/)).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "list_accounts")).toBe(true);
});

it.each([
  { label: "Local only", options: { localOnly: true } },
  { label: "FreshRSS only", options: { freshRssOnly: true } },
] as const)("keeps the MCP heading as the search target for $label", async ({ options }) => {
  setup(options);
  const heading = await screen.findByRole("heading", { name: "MCP" });
  expect(heading).toHaveAttribute("data-settings-control", "mcp-account");
  expect(heading).toHaveClass("focus:ring-2", "focus:ring-focus-ring");
  expect(screen.queryByRole("combobox", { name: "Account" })).not.toBeInTheDocument();
  expect(await screen.findByRole("switch", { name: "Allow MCP clients on this device to read" })).toBeVisible();
});

it("explains how to add an account when no MCP target exists and keeps the heading focusable", async () => {
  setup({ noAccounts: true });
  expect(await screen.findByText("Add a FreshRSS or Local account to use local MCP.")).toBeVisible();
  expect(screen.getByRole("heading", { name: "MCP" })).toHaveAttribute("data-settings-control", "mcp-account");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it("shows the loading status while accounts are pending and keeps the heading focusable", async () => {
  setup({ accountsPending: true });
  expect(await screen.findByRole("status")).toHaveTextContent("Checking accounts…");
  expect(screen.getByRole("heading", { name: "MCP" })).toHaveAttribute("data-settings-control", "mcp-account");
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
  const { calls } = setup({ selected: "local" });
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

it("preserves read access when revoking organization on FreshRSS", async () => {
  const user = userEvent.setup();
  const { calls } = setup({ initialReadGranted: true, initialOrganizationGranted: true });
  const toggle = await screen.findByRole("switch", { name: organize });
  expect(await screen.findByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(screen.getByText(/on the FreshRSS server/)).toBeVisible();
  expect(screen.getByText(/including unshared changes/)).toBeVisible();
  expect(toggle).toHaveAttribute("aria-checked", "true");
  await user.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
  expect(screen.getByRole("button", { name: "Copy connection settings" })).toBeVisible();
  expect(screen.queryByText(/Organizing subscriptions allows reading/)).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_read_access")).toBe(false);
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync")).toBe(false);
});

it("offers local tag edits without promising a FreshRSS move when the server URL is missing", async () => {
  setup({ serverUrl: "" });
  expect(await screen.findByRole("switch", { name: organize })).not.toHaveAttribute("aria-disabled");
  expect(screen.getByText(/folder changes and moving subscriptions require a FreshRSS server URL/)).toBeVisible();
  expect(screen.queryByRole("switch", { name: "Agent requests" })).toBeNull();
  expect(screen.queryByText(/JSON file intake/)).not.toBeInTheDocument();
  expect(screen.queryByText(/To sync feed tags, enter the FreshRSS server URL/)).not.toBeInTheDocument();
});
