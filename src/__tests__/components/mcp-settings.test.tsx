import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import { McpSettings } from "@/components/settings/mcp-settings";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  useUiStore.setState(useUiStore.getInitialState());
  vi.unstubAllGlobals();
});

const command = String.raw`D:\Applications\RSS リーダー\urr-mcp.exe`;

function setup() {
  const accounts = createSampleAccounts()
    .slice(0, 2)
    .map((account, i) => ({
      ...account,
      id: i ? "remote" : "local",
      name: i ? "News" : "Local fixture",
      kind: i ? "FreshRss" : "Local",
      server_url: i ? "https://reader.example.test" : null,
    }));
  let inbox = false;
  let read = false;
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_accounts":
        return accounts;
      case "get_feed_tag_sync":
        return {
          configured: true,
          enabled: true,
          changes: [],
          inbox_folder: inbox ? "fixture/inbox" : null,
          report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
        };
      case "configure_feed_tag_sync":
        inbox = !inbox;
        read = false;
        return true;
      case "run_feed_tag_sync":
        return [];
      case "get_local_mcp_access":
        return { status: !inbox ? "blocked" : read ? "enabled" : "disabled", paired: read, command };
      case "set_local_mcp_access":
        read = args.enabled === true;
        return read ? "enabled" : "disabled";
      case "copy_to_clipboard":
        return null;
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  useUiStore.setState({ selectedAccountId: "local" });
  const { wrapper } = createQueryWrapper();
  render(<McpSettings />, { wrapper });
  return recorder.calls;
}

it("scopes both permissions to the chosen FreshRSS account and copies only the client configuration", async () => {
  const user = userEvent.setup();
  const calls = setup();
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
  expect(await screen.findByText(/Read access approved.*Paired/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Copy settings JSON" }));
  expect(await screen.findByText("Copied")).toBeVisible();
  expect(calls).toContainEqual({
    cmd: "copy_to_clipboard",
    args: { text: JSON.stringify({ mcpServers: { urr: { command, args: [] } } }) },
  });
  await user.click(intake);
  await waitFor(() => expect(read).toHaveAttribute("aria-checked", "false"));
  expect(screen.queryByText(/Paired/)).not.toBeInTheDocument();
  expect(useUiStore.getState().selectedAccountId).toBe("local");
});

it("keeps the JSON inbox available without exposing MCP on Store installations", async () => {
  vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
  const user = userEvent.setup();
  const calls = setup();
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "News" }));
  expect(await screen.findByRole("switch", { name: /requests from agents/ })).toBeVisible();
  expect(await screen.findByText(/unavailable in this build/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Copy settings JSON" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_local_mcp_access")).toBe(false);
});
