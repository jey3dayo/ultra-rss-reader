import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import type { FeedTagSyncStatus } from "@/api/schemas";
import { FeedLabelsSettings } from "@/components/settings/feed-labels-settings";
import { STORAGE_KEYS } from "@/constants/storage";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  vi.restoreAllMocks();
  useUiStore.setState(useUiStore.getInitialState());
});

function setup(
  freshRssServerUrl: string | null = "https://reader.example.test",
  {
    failRefresh = false,
    syncStatus = {
      configured: false,
      enabled: false,
      changes: [],
      report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
    },
  }: {
    failRefresh?: boolean;
    syncStatus?: FeedTagSyncStatus | (() => FeedTagSyncStatus);
  } = {},
) {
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
    { id: "work", account_id: "account-2", name: "News", feed_ids: ["feed-3"] },
  ];
  let renamed = false;
  const recorder = createTauriMockCallRecorder((command, args) => {
    switch (command) {
      case "list_accounts":
        return accounts;
      case "list_feed_tags":
        if (renamed && failRefresh) throw { type: "UserVisible", message: "Refresh failed" };
        return labels.filter(({ account_id }) => account_id === args.accountId);
      case "create_feed_tag": {
        const entry = { id: "new", account_id: args.accountId, name: args.name, feed_ids: [] };
        labels = [...labels, entry];
        return entry;
      }
      case "rename_feed_tag": {
        const entry = labels.find(({ account_id, id }) => account_id === args.accountId && id === args.tagId);
        if (!entry) throw new Error("Test fixture missing");
        renamed = true;
        entry.name = args.name;
        return entry;
      }
      case "delete_feed_tag":
        labels = labels.filter(({ account_id, id }) => account_id !== args.accountId || id !== args.tagId);
        return null;
      case "get_feed_tag_sync":
        return typeof syncStatus === "function" ? syncStatus() : syncStatus;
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
  expect(screen.queryByRole("heading", { name: "Feed tag sync" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText("News")).toBeVisible();
  expect(screen.queryByText("Work")).not.toBeInTheDocument();
  expect(screen.getByText("Not set up")).toBeVisible();
  await user.click(screen.getByText("Feed tag sync"));
  expect(await screen.findByRole("button", { name: "Choose a folder and start syncing" })).toBeVisible();
  expect(calls).toContainEqual({ cmd: "get_feed_tag_sync", args: { accountId: "account-2" } });
});

it("opens the sync disclosure automatically when sync needs attention and keeps it closed after collapsing", async () => {
  const user = userEvent.setup();
  const calls = setup(undefined, {
    syncStatus: {
      configured: true,
      enabled: true,
      changes: [],
      report: { conflicts: [], local_conflicts: 0, unmatched: 1 },
    },
  });
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText("Needs attention")).toBeVisible();
  const reason = screen.getByText(/Unmatched assignments: 1\./);
  expect(reason).toBeVisible();
  expect(screen.getByRole("button", { name: "Sync feed tags now" })).toBeVisible();

  await user.click(screen.getByText("Feed tag sync"));
  expect(reason).not.toBeVisible();

  await user.type(screen.getByRole("textbox", { name: "New feed tag" }), "Extra");
  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByText("Extra")).toBeVisible();
  await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "get_feed_tag_sync").length).toBeGreaterThanOrEqual(2));
  expect(screen.getByText("Needs attention")).toBeVisible();
  expect(reason).not.toBeVisible();
});

it("opens the sync disclosure when a refetch changes sync from healthy to needing attention", async () => {
  const user = userEvent.setup();
  let syncStatus: FeedTagSyncStatus = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
  };
  const calls = setup(undefined, { syncStatus: () => syncStatus });
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText("On")).toBeVisible();
  expect(screen.queryByText(/Unmatched assignments: 1\./)).not.toBeInTheDocument();

  syncStatus = { ...syncStatus, report: { ...syncStatus.report, unmatched: 1 } };
  await user.type(screen.getByRole("textbox", { name: "New feed tag" }), "Extra");
  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByText("Extra")).toBeVisible();
  await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "get_feed_tag_sync").length).toBeGreaterThanOrEqual(2));
  expect(screen.getByText("Needs attention")).toBeVisible();
  expect(screen.getByText(/Unmatched assignments: 1\./)).toBeVisible();
});

it("shows the held-inbox reason in the sync disclosure body when local-only edits pause agent intake", async () => {
  const user = userEvent.setup();
  setup(undefined, {
    syncStatus: {
      configured: true,
      enabled: true,
      inbox_folder: "urr-feed-tags-v1/fixture/agents/example-receiver",
      inbox_held: true,
      changes: [],
      report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
    },
  });
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText("Needs attention")).toBeVisible();
  expect(
    screen.getByText(
      "This device has unshared feed tag changes. Agent requests will not be applied. Manual changes and regular sync remain available.",
    ),
  ).toBeVisible();
});

it.each([null, "", "   "])(
  "shows how to enable sync without mounting its controls for a missing server URL: %j",
  async (serverUrl) => {
    const user = userEvent.setup();
    const calls = setup(serverUrl);
    await user.click(await screen.findByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
    expect(await screen.findByText("News")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Feed tag sync" })).toBeVisible();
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
  expect(screen.queryByRole("heading", { name: "Feed tag sync" })).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
});

it("rejects blank or duplicate label names and creates, renames, and deletes through existing commands", async () => {
  const user = userEvent.setup();
  const calls = setup();
  const add = await screen.findByRole("button", { name: "Add" });
  const name = screen.getByRole("textbox", { name: "New feed tag" });
  await screen.findByText("Work");
  await user.click(add);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");
  await user.type(name, " art ");
  await user.click(add);
  expect(screen.getByRole("alert")).toHaveTextContent("A feed tag with this name already exists.");
  expect(calls.some(({ cmd }) => cmd === "create_feed_tag")).toBe(false);
  await user.clear(name);
  await user.type(name, "Reading");
  await user.click(add);
  expect(await screen.findByText("Reading")).toBeVisible();
  await waitFor(() => expect(name).toHaveFocus());
  expect(calls).toContainEqual({ cmd: "create_feed_tag", args: { accountId: "account-1", name: "Reading" } });

  await user.click(screen.getByRole("button", { name: "Edit Work" }));
  const editor = within(await screen.findByRole("dialog", { name: "Edit feed tag" }));
  const draft = editor.getByRole("textbox");
  await user.clear(draft);
  await user.type(draft, "aRT");
  await user.click(editor.getByRole("button", { name: "Save" }));
  expect(editor.getByRole("alert")).toHaveTextContent("A feed tag with this name already exists.");
  expect(calls.some(({ cmd }) => cmd === "rename_feed_tag")).toBe(false);
  await user.clear(draft);
  await user.type(draft, "Focus");
  await user.click(editor.getByRole("radio", { name: "Color #6f8eb8" }));
  await user.click(editor.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Focus")).toBeVisible();
  expect(await screen.findByTestId("tags-settings-color-dot-work")).toHaveStyle({ backgroundColor: "#6f8eb8" });
  expect(calls).toContainEqual({
    cmd: "rename_feed_tag",
    args: { accountId: "account-1", tagId: "work", name: "Focus" },
  });

  await user.click(screen.getByRole("button", { name: "Delete Focus" }));
  const confirm = within(await screen.findByRole("dialog", { name: "Delete feed tag" }));
  expect(confirm.getByText(/from Local fixture/i)).toHaveTextContent("2 subscriptions");
  expect(confirm.getByText(/from Local fixture/i)).toHaveTextContent("Your subscriptions and articles will stay.");
  expect(calls.some(({ cmd }) => cmd === "delete_feed_tag")).toBe(false);
  await user.click(confirm.getByRole("button", { name: "Delete Focus" }));
  await waitFor(() => expect(screen.queryByTestId("tags-settings-row-work")).toBeNull());
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Art" })).toHaveFocus());
  expect(localStorage.getItem(STORAGE_KEYS.feedTagColors)).toBeNull();
  expect(calls).toContainEqual({ cmd: "delete_feed_tag", args: { accountId: "account-1", tagId: "work" } });
  const deletion = calls.findIndex(({ cmd }) => cmd === "delete_feed_tag");
  await waitFor(() => expect(calls.slice(deletion + 1).some(({ cmd }) => cmd === "run_feed_tag_sync")).toBe(true));
});

it("keeps the draft with its own account when switching labels", async () => {
  const user = userEvent.setup();
  const calls = setup();
  const name = await screen.findByRole("textbox", { name: "New feed tag" });
  await screen.findByText("Work");
  await user.type(name, "Keep this draft");
  const pickAccount = async (account: string) => {
    await user.click(screen.getByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: account }));
  };
  await pickAccount("FreshRSS fixture");
  expect(await screen.findByRole("textbox", { name: "New feed tag" })).toHaveValue("");
  await pickAccount("Local fixture");
  expect(await screen.findByRole("textbox", { name: "New feed tag" })).toHaveValue("Keep this draft");
  expect(calls.some(({ cmd }) => cmd === "create_feed_tag")).toBe(false);
});

it("keeps keyboard color edits on this device, scoped by account, without queuing a rename", async () => {
  const user = userEvent.setup();
  const calls = setup();
  const chooseAccount = async (name: string) => {
    await user.click(screen.getByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name }));
  };

  await user.click(await screen.findByRole("button", { name: "Edit Work" }));
  const noColor = screen.getByRole("radio", { name: "No color" });
  expect(noColor).toBeChecked();
  const name = within(screen.getByRole("dialog", { name: "Edit feed tag" })).getByRole("textbox");
  await waitFor(() => {
    expect(name).toHaveFocus();
    expect(name).toHaveSelection("Work");
  });
  await user.tab();
  expect(noColor).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("radio", { name: "Color #cf7868" })).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByTestId("tags-settings-color-dot-work")).toHaveStyle({ backgroundColor: "#cf7868" });

  await chooseAccount("FreshRSS fixture");
  await screen.findByText("News");
  expect(screen.queryByTestId("tags-settings-color-dot-work")).toBeNull();
  await chooseAccount("Local fixture");
  await user.click(await screen.findByRole("button", { name: "Edit Work" }));
  expect(screen.getByRole("radio", { name: "Color #cf7868" })).toBeChecked();
  await user.click(screen.getByRole("radio", { name: "No color" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.queryByTestId("tags-settings-color-dot-work")).toBeNull();
  expect(calls.some(({ cmd }) => cmd === "rename_feed_tag" || cmd === "run_feed_tag_sync")).toBe(false);
});

async function failColorSaveAfterRename({ failRefresh = false } = {}) {
  const user = userEvent.setup();
  const calls = setup(undefined, { failRefresh });
  await user.click(await screen.findByRole("button", { name: "Edit Work" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Edit feed tag" }));
  await user.clear(dialog.getByRole("textbox"));
  await user.type(dialog.getByRole("textbox"), "Focus");
  await user.click(dialog.getByRole("radio", { name: "Color #6f8eb8" }));
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new Error("storage full");
  });
  await user.click(dialog.getByRole("button", { name: "Save" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("Could not save the color on this device");
  expect(screen.queryByTestId("tags-settings-color-dot-work")).toBeNull();
  write.mockRestore();
  return { user, calls, dialog };
}

it("keeps a color edit available for retry if storage fails after a successful rename", async () => {
  const { user, calls, dialog } = await failColorSaveAfterRename();
  await user.click(dialog.getByRole("button", { name: "Save" }));
  expect(await screen.findByTestId("tags-settings-color-dot-work")).toHaveStyle({ backgroundColor: "#6f8eb8" });
  expect(calls.filter(({ cmd }) => cmd === "rename_feed_tag")).toHaveLength(1);
});

it("does not overwrite other accounts' colors when the device store is unreadable", async () => {
  const user = userEvent.setup();
  const stored = JSON.stringify([["account-2", "work", "#cf7868"]]);
  localStorage.setItem(STORAGE_KEYS.feedTagColors, stored);
  const read = Storage.prototype.getItem;
  const blocked = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
    if (key === STORAGE_KEYS.feedTagColors) throw new Error("storage unavailable");
    return read.call(this, key);
  });
  setup();
  await user.click(await screen.findByRole("button", { name: "Edit Work" }));
  await user.click(screen.getByRole("radio", { name: "Color #6f8eb8" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the color on this device");
  blocked.mockRestore();
  expect(localStorage.getItem(STORAGE_KEYS.feedTagColors)).toBe(stored);
});

it("saves a reverted name even when the color retry returns to the original draft", async () => {
  const { user, calls, dialog } = await failColorSaveAfterRename();
  await user.clear(dialog.getByRole("textbox"));
  await user.type(dialog.getByRole("textbox"), "Work");
  await user.click(dialog.getByRole("radio", { name: "No color" }));
  await user.click(dialog.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: "Edit Work" })).toBeVisible();
  expect(calls.filter(({ cmd }) => cmd === "rename_feed_tag").map(({ args }) => args.name)).toEqual(["Focus", "Work"]);
});

it("allows a local color retry but not a second name change when the post-rename refresh fails", async () => {
  const { user, calls, dialog } = await failColorSaveAfterRename({ failRefresh: true });
  expect(await screen.findByText("Could not load feed tags.")).toBeInTheDocument();
  const save = dialog.getByRole("button", { name: "Save" });
  const name = dialog.getByRole("textbox");
  await user.type(name, "x");
  expect(save).toBeDisabled();
  await user.keyboard("{Backspace}");
  expect(save).toBeEnabled();
  await user.click(save);
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit feed tag" })).toBeNull());
  expect(localStorage.getItem(STORAGE_KEYS.feedTagColors)).toContain("#6f8eb8");
  expect(calls.filter(({ cmd }) => cmd === "rename_feed_tag")).toHaveLength(1);
});
