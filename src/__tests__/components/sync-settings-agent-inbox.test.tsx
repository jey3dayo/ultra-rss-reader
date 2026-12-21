import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import { createSchemaVersionedQueryKey } from "@/api/schemas/runtime-contracts";
import { SyncSettings } from "@/components/settings/sync-settings";
import { syncFeedTags } from "@/hooks/use-feed-tag-sync";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  useUiStore.setState(useUiStore.getInitialState());
  vi.unstubAllGlobals();
});

function setup({
  inbox = false,
  configured = true,
  enabled = true,
  reconnect = false,
  disconnected = false,
  missing = false,
  unsupportedMcp = false,
  initialLookup,
  firstExchange,
  reportExchange = false,
}: {
  inbox?: boolean;
  configured?: boolean;
  enabled?: boolean;
  reconnect?: boolean;
  disconnected?: boolean;
  missing?: boolean;
  unsupportedMcp?: boolean;
  initialLookup?: Promise<void>;
  firstExchange?: Promise<void>;
  reportExchange?: boolean;
} = {}) {
  const account = {
    ...createSampleAccounts()[1],
    id: "remote",
    name: "FreshRSS fixture",
    kind: "FreshRss" as const,
    server_url: "https://reader.example.test",
  };
  let currentInbox = inbox;
  let syncStatusFailed = false;
  let failNextInboxChange = false;
  let accessFailed = false;
  let accessDelay: Promise<void> | undefined = initialLookup;
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_accounts":
        return [account];
      case "get_feed_tag_sync":
        if (syncStatusFailed) throw new Error("Sync status is temporarily unavailable");
        return {
          configured,
          reconnect_required: reconnect,
          enabled,
          changes: [],
          inbox_folder: currentInbox ? "fixture/inbox" : null,
          report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        };
      case "configure_feed_tag_sync": {
        if (failNextInboxChange) {
          failNextInboxChange = false;
          throw new Error("Inbox setup failed");
        }
        const setting = typeof args.setting === "object" && args.setting !== null ? args.setting : null;
        const action = setting && "action" in setting ? setting.action : null;
        if (action === "enable_inbox") currentInbox = true;
        if (action === "disable_inbox") currentInbox = false;
        disconnected = false;
        return true;
      }
      case "run_feed_tag_sync":
        return (firstExchange ?? Promise.resolve()).then(() =>
          reportExchange ? [{ account_id: "remote", failed: false, rejected: 0, changed: false }] : [],
        );
      case "get_local_mcp_access": {
        if (accessFailed) throw new Error("Access is temporarily unavailable");
        const snapshot = unsupportedMcp
          ? {
              read_granted: false,
              organization_granted: false,
              organization_status: "unsupported",
              status: "unsupported",
              write_status: "unsupported",
              command: null,
            }
          : {
              read_granted: false,
              organization_granted: false,
              organization_status: "disabled",
              status: !currentInbox ? "disabled" : disconnected ? "unavailable" : "enabled",
              write_status: !enabled
                ? "blocked"
                : !currentInbox
                  ? "disabled"
                  : disconnected
                    ? "unavailable"
                    : "enabled",
              command: missing ? null : "/fixture/urr-mcp",
            };
        const delay = accessDelay;
        accessDelay = undefined;
        return delay ? delay.then(() => snapshot) : snapshot;
      }
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  const { wrapper, queryClient } = createQueryWrapper();
  render(<SyncSettings />, { wrapper });
  return {
    calls: recorder.calls,
    queryClient,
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

it("toggles agent intake for the selected FreshRSS account in the sync screen", async () => {
  const user = userEvent.setup();
  const { calls } = setup();
  expect(await screen.findByRole("heading", { name: "Agent requests" })).toBeVisible();
  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  expect(screen.getByText("JSON file intake · Off")).toBeVisible();
  expect(await screen.findByText(/Create shared feed tags/)).toBeVisible();
  expect(intake).toHaveAttribute("aria-checked", "false");
  await user.click(intake);
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: "enable_inbox" } },
  });
  await waitFor(() => expect(intake).toHaveAttribute("aria-checked", "true"));
  expect(screen.getByText("fixture/inbox")).toBeInTheDocument();
  expect(screen.getByText("JSON file intake · On")).toBeVisible();
  await user.click(intake);
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: "disable_inbox" } },
  });
  await waitFor(() => expect(intake).toHaveAttribute("aria-checked", "false"));
});

it.each([
  {
    name: "no sync folder",
    status: { configured: false, enabled: false, reconnect: false },
    reason: "No sync folder is set. Choose a folder in the sync settings above.",
  },
  {
    name: "paused sync",
    status: { configured: true, enabled: false, reconnect: false },
    reason: "Sync is paused. Resume it in the sync settings above.",
  },
  {
    name: "reconnecting account",
    status: { configured: true, enabled: false, reconnect: true },
    reason:
      "This account has changed. In Settings → Sync, disconnect sync, then choose a folder for the current account again.",
  },
])("disables agent intake with guidance below the switch when $name", async ({ status, reason }) => {
  setup(status);
  const heading = await screen.findByRole("heading", { name: "Agent requests" });
  const section = heading.closest("section");
  if (!section) throw new Error("The agent requests section must be rendered");
  const intake = within(section).getByRole("switch", { name: "Agent requests" });
  expect(intake).toHaveAttribute("aria-disabled", "true");
  expect(within(section).getByText(reason)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Feed tags" })).not.toBeInTheDocument();
  if (status.reconnect) expect(screen.getByRole("button", { name: "Disconnect sync" })).toBeVisible();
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

it.each(["retry", "revoke"] as const)("can %s agent intake when MCP fails to start", async (action) => {
  const user = userEvent.setup();
  const { calls } = setup({ inbox: true, disconnected: true });
  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  expect(intake).toHaveAttribute("aria-checked", "true");
  const retry = await screen.findByRole("button", { name: "Retry" });
  await user.click(action === "retry" ? retry : intake);
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: action === "retry" ? "enable_inbox" : "disable_inbox" } },
  });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument());
});

it("lets the user disable agent intake while MCP status is being refreshed", async () => {
  const user = userEvent.setup();
  const { calls, delayAccess, queryClient } = setup({ inbox: true });
  await screen.findByText(/Create shared feed tags/);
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

it("allows disabling agent intake when MCP access fails", async () => {
  const user = userEvent.setup();
  const { calls, failAccess, queryClient } = setup({ inbox: true });
  await screen.findByText(/Create shared feed tags/);
  failAccess(true);
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.localMcpAccess.byAccount("remote") }));
  await waitFor(() => expect(screen.queryByText(/Create shared feed tags/)).not.toBeInTheDocument());
  expect(screen.getByText("Could not check access.")).toBeVisible();
  await user.click(screen.getByRole("switch", { name: "Agent requests" }));
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: "disable_inbox" } },
  });
});

it("shows the MCP access failure and retries it from the sync screen", async () => {
  const user = userEvent.setup();
  const { calls, failAccess, queryClient } = setup();
  await screen.findByText(/Create shared feed tags/);
  failAccess(true);
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.localMcpAccess.byAccount("remote") }));
  expect(await screen.findByText("Could not check access.")).toBeVisible();
  expect(screen.getByRole("switch", { name: "Agent requests" })).toHaveAttribute("aria-disabled", "true");
  const before = calls.filter(({ cmd }) => cmd === "get_local_mcp_access").length;
  failAccess(false);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "get_local_mcp_access").length).toBeGreaterThan(before));
  expect(await screen.findByText(/Create shared feed tags/)).toBeVisible();
  expect(screen.queryByText("Could not check access.")).not.toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Agent requests" })).not.toHaveAttribute("aria-disabled");
});

it.each([
  { initiallyOn: false, action: "enable_inbox", name: "Retry enabling requests" },
  { initiallyOn: true, action: "disable_inbox", name: "Retry disabling requests" },
])("retries $action explicitly without granting MCP access", async ({ initiallyOn, action, name }) => {
  const user = userEvent.setup();
  const { calls, failInbox } = setup({ inbox: initiallyOn });
  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  await screen.findByText(/Create shared feed tags/);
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

it("retains the explicit inbox enable retry through a status error and an unrelated successful exchange", async () => {
  const user = userEvent.setup();
  const { calls, failInbox, failSyncStatus, queryClient } = setup({ reportExchange: true });

  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  await screen.findByText(/Create shared feed tags/);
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

it("reports successful manual sync while retaining the inbox setup retry on the same screen", async () => {
  const user = userEvent.setup();
  const { failInbox } = setup({ reportExchange: true });

  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  await screen.findByText(/Create shared feed tags/);
  failInbox();
  await user.click(intake);
  const retry = await screen.findByRole("button", { name: "Retry enabling requests" });

  await user.click(screen.getByText("Feed tag sync"));
  const disclosure = screen.getByText("Feed tag sync").closest("details");
  if (!disclosure) throw new Error("The feed tag sync disclosure must be rendered");
  const sync = await within(disclosure).findByRole("button", { name: "Sync feed tags now" });
  expect(within(disclosure).queryByRole("alert")).not.toBeInTheDocument();
  await user.click(sync);
  expect(await within(disclosure).findByRole("button", { name: "Sync completed" })).toBeVisible();
  expect(within(disclosure).queryByRole("alert")).not.toBeInTheDocument();
  expect(retry).toBeVisible();
  expect(intake).toHaveAttribute("aria-checked", "false");
});

it("keeps agent intake available when local MCP is unsupported", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  const { calls } = setup({ unsupportedMcp: true });
  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  expect(intake).not.toHaveAttribute("aria-disabled");
  expect(screen.queryByText(/Create shared feed tags/)).not.toBeInTheDocument();
  expect(screen.getByText(/Receive JSON requests/)).toBeVisible();
  await user.click(intake);
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: "enable_inbox" } },
  });
});

it("keeps agent intake usable when the MCP companion is missing", async () => {
  const { calls } = setup({ missing: true });
  const intake = await screen.findByRole("switch", { name: "Agent requests" });
  await screen.findByText(/Create shared feed tags/);
  expect(intake).not.toHaveAttribute("aria-disabled");
  expect(calls.some(({ cmd }) => cmd === "configure_feed_tag_sync")).toBe(false);
});
