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

function setup({
  inbox = false,
  read = false,
  disconnected = false,
  paired = true,
  reportExchange = false,
  copy = () => null,
} = {}) {
  const accounts = createSampleAccounts()
    .slice(0, 2)
    .map((account, i) => ({
      ...account,
      id: i ? "remote" : "local",
      name: i ? "News" : "Local fixture",
      kind: i ? "FreshRss" : "Local",
      server_url: i ? "https://reader.example.test" : null,
    }));
  let accountsFailed = false;
  let remoteRemoved = false;
  let syncStatusFailed = false;
  let accessFailed = false;
  let failNextInboxChange = false;
  let accessDelay: Promise<void> | undefined;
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
          configured: true,
          enabled: true,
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
        read = false;
        return true;
      case "run_feed_tag_sync":
        return reportExchange ? [{ account_id: "remote", failed: false, rejected: 0, changed: false }] : [];
      case "get_local_mcp_access": {
        if (accessFailed) throw new Error("Access is temporarily unavailable");
        const snapshot = {
          status: !inbox ? "blocked" : !read ? "disabled" : disconnected ? "read_unavailable" : "enabled",
          paired: read && paired,
          command,
        };
        const delay = accessDelay;
        accessDelay = undefined;
        return delay ? delay.then(() => snapshot) : snapshot;
      }
      case "set_local_mcp_access":
        disconnected = false;
        read = args.enabled === true;
        return read ? "enabled" : "disabled";
      case "copy_to_clipboard":
        return copy();
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  useUiStore.setState({ selectedAccountId: "local" });
  const { wrapper, queryClient } = createQueryWrapper();
  render(<McpSettings />, { wrapper });
  return {
    calls: recorder.calls,
    queryClient,
    mountLabelsSync: () => render(<FeedTagSyncSection accountId="remote" />, { wrapper }),
    removeRemote: () => {
      remoteRemoved = true;
      read = false;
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

it("scopes both permissions to the chosen FreshRSS account and copies only the client configuration", async () => {
  const user = userEvent.setup();
  const { calls } = setup();
  expect(await screen.findByText(/Local accounts are not supported/)).toBeVisible();
  expect(calls.some(({ cmd }) => cmd === "get_local_mcp_access")).toBe(false);
  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "News" }));
  const read = await screen.findByRole("switch", { name: "Allow read access" });
  expect(read).toHaveAttribute("aria-disabled", "true");
  const intake = await screen.findByRole("switch", { name: /requests from agents/ });
  await user.click(intake);
  await waitFor(() => expect(read).not.toHaveAttribute("aria-disabled"));
  expect(calls).toContainEqual({
    cmd: "configure_feed_tag_sync",
    args: { accountId: "remote", setting: { action: "enable_inbox" } },
  });
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_access")).toBe(false);
  await user.click(read);
  expect(await screen.findByText("Read access approved")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Copy settings JSON" }));
  expect(await screen.findByText("Copied")).toBeVisible();
  expect(calls).toContainEqual({
    cmd: "copy_to_clipboard",
    args: { text: JSON.stringify({ mcpServers: { urr: { command, args: [] } } }) },
  });
  await user.click(intake);
  await waitFor(() => expect(read).toHaveAttribute("aria-checked", "false"));
  expect(screen.queryByText("Read access approved")).not.toBeInTheDocument();
  expect(useUiStore.getState().selectedAccountId).toBe("local");
});

it.each(["retry", "revoke"])("can %s a saved read grant when MCP fails to start", async (action) => {
  const user = userEvent.setup();
  const { calls } = setup({ inbox: true, read: true, disconnected: true });
  await selectNews(user);
  expect(await screen.findByText(/MCP service could not start/)).toBeVisible();
  const read = screen.getByRole("switch", { name: "Allow read access" });
  expect(read).toHaveAttribute("aria-checked", "true");
  expect(screen.getByRole("switch", { name: "Allow write access" })).toHaveAttribute("aria-disabled", "true");
  await user.click(action === "retry" ? screen.getByRole("button", { name: "Retry" }) : read);
  expect(calls).toContainEqual({
    cmd: "set_local_mcp_access",
    args: { accountId: "remote", enabled: action === "retry" },
  });
  await waitFor(() => expect(screen.queryByText(/MCP service could not start/)).not.toBeInTheDocument());
});

it("reports a clipboard rejection and allows retrying the same client configuration", async () => {
  const user = userEvent.setup();
  const copy = vi
    .fn(() => null)
    .mockImplementationOnce(() => {
      throw new Error("Clipboard is unavailable");
    });
  const { calls } = setup({ copy });
  await selectNews(user);
  const button = await screen.findByRole("button", { name: "Copy settings JSON" });
  await user.click(button);
  expect(await screen.findByText("Copy failed. Select the JSON above and copy it manually.")).toBeVisible();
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
  const user = userEvent.setup();
  const { calls } = setup();
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "News" }));
  expect(await screen.findByRole("switch", { name: /requests from agents/ })).toBeVisible();
  expect(await screen.findByText(/unavailable in this build/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Copy settings JSON" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_local_mcp_access")).toBe(false);
});

async function selectNews(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "News" }));
}

it("allows revoking read access while the access status is being refreshed", async () => {
  const user = userEvent.setup();
  const { calls, delayAccess, queryClient } = setup({ inbox: true, read: true, paired: false });
  await selectNews(user);
  expect(await screen.findByText("Read access approved")).toBeVisible();
  const read = screen.getByRole("switch", { name: "Allow read access" });
  const refresh = createDeferred<void>();
  const queryKey = queryKeys.localMcpAccess.byAccount("remote");
  delayAccess(refresh.promise);
  await act(async () => {
    void queryClient.refetchQueries({ queryKey });
  });
  try {
    expect(queryClient.getQueryState(queryKey)?.fetchStatus).toBe("fetching");
    await user.click(read);
    expect(calls).toContainEqual({ cmd: "set_local_mcp_access", args: { accountId: "remote", enabled: false } });
    await waitFor(() => expect(read).toHaveAttribute("aria-checked", "false"));
  } finally {
    await act(async () => refresh.resolve());
  }
});

it("keeps the switches and JSON visible after an access refresh fails, without allowing new approvals", async () => {
  const user = userEvent.setup();
  const { calls, failAccess, queryClient } = setup({ inbox: true, read: true, paired: false });
  await selectNews(user);
  expect(await screen.findByText("Read access approved")).toBeVisible();
  const read = screen.getByRole("switch", { name: "Allow read access" });
  failAccess(true);
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.localMcpAccess.byAccount("remote") }));
  expect(await screen.findByText(/Could not refresh MCP access/)).toBeVisible();
  expect(screen.queryByText(/Read access approved/)).not.toBeInTheDocument();
  expect(read).toBeVisible();
  expect(read).toHaveAttribute("aria-checked", "true");
  const write = screen.getByRole("switch", { name: "Allow write access" });
  expect(write).toHaveAttribute("aria-disabled", "true");
  await user.click(write);
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_access")).toBe(false);
  expect(screen.getByRole("button", { name: "Copy settings JSON" })).toBeVisible();
  expect(read).not.toHaveAttribute("aria-disabled");
  failAccess(false);
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(write).not.toHaveAttribute("aria-disabled"));
  expect(screen.queryByText(/Could not refresh MCP access/)).not.toBeInTheDocument();
});

it.each([
  { initiallyOn: false, action: "enable_inbox", name: "Retry enabling requests" },
  { initiallyOn: true, action: "disable_inbox", name: "Retry disabling requests" },
])("retries $action explicitly without granting MCP access", async ({ initiallyOn, action, name }) => {
  const user = userEvent.setup();
  const { calls, failInbox } = setup({ inbox: initiallyOn });
  await selectNews(user);
  const intake = await screen.findByRole("switch", { name: /requests from agents/ });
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
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_access")).toBe(false);
});

it("keeps cached settings and the selected account after account refresh fails", async () => {
  const user = userEvent.setup();
  const { failAccounts, queryClient } = setup();
  await selectNews(user);
  const account = screen.getByRole("combobox", { name: "Account" });
  const read = await screen.findByRole("switch", { name: "Allow read access" });
  failAccounts();
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.accounts.root }));
  expect(await screen.findByText(/Showing the last loaded accounts/)).toBeVisible();
  expect(account).toHaveTextContent("News");
  expect(read).toBeVisible();
  expect(screen.getByRole("switch", { name: /requests from agents/ })).toBeVisible();
});

it("retains the explicit inbox enable retry through a status error and an unrelated successful exchange", async () => {
  const user = userEvent.setup();
  const { calls, failInbox, failSyncStatus, queryClient } = setup({ reportExchange: true });
  await selectNews(user);
  const intake = await screen.findByRole("switch", { name: /requests from agents/ });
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
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_access")).toBe(false);
});

it("reports successful manual label sync while retaining the inbox setup retry only in MCP settings", async () => {
  const user = userEvent.setup();
  const { failInbox, mountLabelsSync } = setup({ reportExchange: true });
  await selectNews(user);
  const inbox = await screen.findByRole("switch", { name: /requests from agents/ });
  failInbox();
  await user.click(inbox);
  const retry = await screen.findByRole("button", { name: "Retry enabling requests" });

  const labels = within(mountLabelsSync().container);
  const sync = await labels.findByRole("button", { name: "Sync labels now" });
  expect(labels.queryByRole("alert")).not.toBeInTheDocument();
  await user.click(sync);
  expect(await labels.findByRole("button", { name: "Sync completed" })).toBeVisible();
  expect(labels.queryByRole("alert")).not.toBeInTheDocument();
  expect(retry).toBeVisible();
  expect(inbox).toHaveAttribute("aria-checked", "false");
});

it("requires selecting an account again when the selected account is removed", async () => {
  const user = userEvent.setup();
  const { calls, queryClient, removeRemote } = setup({ inbox: true, read: true });
  await selectNews(user);
  expect(await screen.findByRole("switch", { name: "Allow read access" })).toHaveAttribute("aria-checked", "true");

  removeRemote();
  await act(() => queryClient.refetchQueries({ queryKey: queryKeys.accounts.root }));
  expect(await screen.findByText(/The selected account is no longer available/)).toBeVisible();
  expect(screen.queryByRole("switch", { name: "Allow read access" })).not.toBeInTheDocument();
  expect(screen.queryByRole("switch", { name: /requests from agents/ })).not.toBeInTheDocument();
  expect(calls).not.toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });

  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "Spare" }));
  expect(await screen.findByRole("switch", { name: "Allow read access" })).toHaveAttribute("aria-checked", "false");
  expect(calls).toContainEqual({ cmd: "get_local_mcp_access", args: { accountId: "local" } });
  expect(calls.some(({ cmd }) => cmd === "set_local_mcp_access")).toBe(false);
});
