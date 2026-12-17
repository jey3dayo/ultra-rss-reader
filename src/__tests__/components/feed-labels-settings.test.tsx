import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it } from "vitest";
import { FeedLabelsSettings } from "@/components/settings/feed-labels-settings";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => useUiStore.setState(useUiStore.getInitialState()));

function setup(freshRssServerUrl: string | null = "https://reader.example.test") {
  const accounts = createSampleAccounts()
    .slice(0, 2)
    .map((account, index) => ({
      ...account,
      id: `account-${index + 1}`,
      name: index === 0 ? "Local fixture" : "FreshRSS fixture",
      kind: index === 0 ? "Local" : "FreshRss",
      server_url: index === 0 ? null : freshRssServerUrl,
    }));
  let labels = [
    { id: "work", account_id: "account-1", name: "Work", feed_ids: ["feed-1", "feed-2"] },
    { id: "art", account_id: "account-1", name: "Art", feed_ids: [] },
    { id: "news", account_id: "account-2", name: "News", feed_ids: ["feed-3"] },
  ];
  const recorder = createTauriMockCallRecorder((command, args) => {
    switch (command) {
      case "list_accounts":
        return accounts;
      case "list_feed_tags":
        return labels.filter(({ account_id }) => account_id === args.accountId);
      case "create_feed_tag": {
        const entry = { id: "new", account_id: args.accountId, name: args.name, feed_ids: [] };
        labels = [...labels, entry];
        return entry;
      }
      case "rename_feed_tag": {
        const entry = labels.find(({ account_id, id }) => account_id === args.accountId && id === args.tagId);
        if (!entry) throw new Error("Test fixture missing");
        entry.name = args.name;
        return entry;
      }
      case "delete_feed_tag":
        labels = labels.filter(({ account_id, id }) => account_id !== args.accountId || id !== args.tagId);
        return null;
      case "get_feed_tag_sync":
        return {
          configured: false,
          enabled: false,
          changes: [],
          report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
        };
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  useUiStore.setState({ selectedAccountId: "account-1" });
  const { wrapper } = createQueryWrapper();
  render(<FeedLabelsSettings />, { wrapper });
  return recorder.calls;
}

it("manages labels only in the chosen account and offers sync only for FreshRSS", async () => {
  const user = userEvent.setup();
  const calls = setup();
  const row = await screen.findByTestId("tags-settings-row-work");
  expect(within(row).getByText("2 subscriptions")).toBeVisible();
  expect(screen.queryByText("News")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Label sync" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText("News")).toBeVisible();
  expect(screen.queryByText("Work")).not.toBeInTheDocument();
  expect(screen.getByText("Not set up")).toBeVisible();
  await user.click(screen.getByText("Label sync"));
  expect(await screen.findByRole("button", { name: "Choose a folder and start syncing" })).toBeVisible();
  expect(calls).toContainEqual({ cmd: "get_feed_tag_sync", args: { accountId: "account-2" } });
});

it.each([null, "", "   "])(
  "shows how to enable sync without mounting its controls for a missing server URL: %j",
  async (serverUrl) => {
    const user = userEvent.setup();
    const calls = setup(serverUrl);
    await user.click(await screen.findByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
    expect(await screen.findByText("News")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Label sync" })).toBeVisible();
    expect(screen.getByText(/enter the FreshRSS server URL in account settings/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Choose a folder and start syncing" })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /requests from agents/i })).not.toBeInTheDocument();
    expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
  },
);

it("keeps labels available without mounting sync for a quarantined FreshRSS URL", async () => {
  const user = userEvent.setup();
  const calls = setup("ftp://reader.example.test");
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText("News")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Label sync" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
});

it("rejects blank or duplicate label names and creates, renames, and deletes through existing commands", async () => {
  const user = userEvent.setup();
  const calls = setup();
  const add = await screen.findByRole("button", { name: "Add" });
  const name = screen.getByRole("textbox", { name: "New label" });
  await screen.findByText("Work");
  await user.click(add);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");
  await user.type(name, " art ");
  await user.click(add);
  expect(screen.getByRole("alert")).toHaveTextContent("A label with this name already exists.");
  expect(calls.some(({ cmd }) => cmd === "create_feed_tag")).toBe(false);
  await user.clear(name);
  await user.type(name, "Reading");
  await user.click(add);
  expect(await screen.findByText("Reading")).toBeVisible();
  await waitFor(() => expect(name).toHaveFocus());
  expect(calls).toContainEqual({ cmd: "create_feed_tag", args: { accountId: "account-1", name: "Reading" } });

  await user.click(screen.getByRole("button", { name: "Rename Work" }));
  const editor = within(await screen.findByRole("dialog", { name: "Edit label" }));
  const draft = editor.getByRole("textbox");
  await user.clear(draft);
  await user.type(draft, "aRT");
  await user.click(editor.getByRole("button", { name: "Save" }));
  expect(editor.getByRole("alert")).toHaveTextContent("A label with this name already exists.");
  expect(calls.some(({ cmd }) => cmd === "rename_feed_tag")).toBe(false);
  await user.clear(draft);
  await user.type(draft, "Focus");
  await user.click(editor.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Focus")).toBeVisible();
  expect(calls).toContainEqual({
    cmd: "rename_feed_tag",
    args: { accountId: "account-1", tagId: "work", name: "Focus" },
  });

  await user.click(screen.getByRole("button", { name: "Delete Focus" }));
  const confirm = within(await screen.findByRole("dialog", { name: "Delete label" }));
  expect(confirm.getByText(/from Local fixture/i)).toHaveTextContent("2 subscriptions");
  expect(confirm.getByText(/from Local fixture/i)).toHaveTextContent("Your subscriptions and articles will stay.");
  expect(calls.some(({ cmd }) => cmd === "delete_feed_tag")).toBe(false);
  await user.click(confirm.getByRole("button", { name: "Delete Focus" }));
  await waitFor(() => expect(screen.queryByTestId("tags-settings-row-work")).toBeNull());
  await waitFor(() => expect(screen.getByRole("button", { name: "Rename Art" })).toHaveFocus());
  expect(calls).toContainEqual({ cmd: "delete_feed_tag", args: { accountId: "account-1", tagId: "work" } });
});

it("keeps the draft with its own account when switching labels", async () => {
  const user = userEvent.setup();
  const calls = setup();
  const name = await screen.findByRole("textbox", { name: "New label" });
  await screen.findByText("Work");
  await user.type(name, "Keep this draft");
  const pickAccount = async (account: string) => {
    await user.click(screen.getByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: account }));
  };
  await pickAccount("FreshRSS fixture");
  expect(await screen.findByRole("textbox", { name: "New label" })).toHaveValue("");
  await pickAccount("Local fixture");
  expect(await screen.findByRole("textbox", { name: "New label" })).toHaveValue("Keep this draft");
  expect(calls.some(({ cmd }) => cmd === "create_feed_tag")).toBe(false);
});
