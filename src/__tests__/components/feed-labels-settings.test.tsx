import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vite-plus/test";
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
    reorderFailures = [],
    reorderGate,
    syncStatus = {
      configured: false,
      enabled: false,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    },
  }: {
    failRefresh?: boolean;
    reorderFailures?: string[];
    reorderGate?: Promise<unknown>;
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
  const pendingReorderFailures = [...reorderFailures];
  const recorder = createTauriMockCallRecorder((command, args) => {
    switch (command) {
      case "list_accounts":
        return accounts;
      case "list_feed_tags":
        if (renamed && failRefresh) throw { type: "UserVisible", message: "Refresh failed" };
        return labels.filter(({ account_id }) => account_id === args.accountId);
      case "reorder_feed_tags": {
        const apply = () => {
          const failure = pendingReorderFailures.shift();
          if (failure) throw { type: "UserVisible", message: failure };
          const accountTags = labels.filter(({ account_id }) => account_id === args.accountId);
          const byId = new Map(accountTags.map((tag) => [tag.id, tag]));
          const ordered = (Array.isArray(args.orderedTagIds) ? args.orderedTagIds : []).flatMap((id) => {
            const tag = typeof id === "string" ? byId.get(id) : undefined;
            return tag ? [tag] : [];
          });
          labels = [...labels.filter(({ account_id }) => account_id !== args.accountId), ...ordered];
          return ordered;
        };
        return reorderGate ? reorderGate.then(apply) : apply();
      }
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

it("uses the unified full-width layout for the no-account branch", async () => {
  const recorder = createTauriMockCallRecorder((command) => (command === "list_accounts" ? [] : undefined));
  setupTauriMocks(recorder.handler);
  useUiStore.setState({ selectedAccountId: null });
  const { wrapper } = createQueryWrapper();
  const { container } = render(<FeedLabelsSettings />, { wrapper });

  expect(await screen.findByText("Add an account to manage its feed tags.")).toBeVisible();
  const scrollContent = container.querySelector('[data-slot="scroll-area-content"]');
  expect(scrollContent).toHaveClass("w-full", "px-5", "sm:px-6");
  expect(scrollContent).not.toHaveClass("max-w-[640px]", "mx-auto");
  expect(screen.getByTestId("settings-content-header").firstElementChild).toHaveClass("px-5", "sm:px-6");
});

it("manages labels only in the chosen account and links FreshRSS sync to the sync settings", async () => {
  const user = userEvent.setup();
  const calls = setup();
  const row = await screen.findByTestId("tags-settings-row-work");
  expect(within(row).getByText("2 subscriptions")).toBeVisible();
  expect(screen.queryByText("News")).not.toBeInTheDocument();
  expect(screen.queryByText(/^Feed tag sync:/)).not.toBeInTheDocument();
  expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
  await user.click(screen.getByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText("News")).toBeVisible();
  expect(screen.queryByText("Work")).not.toBeInTheDocument();
  expect(await screen.findByText("Feed tag sync: Not set up")).toBeVisible();
  expect(calls).toContainEqual({ cmd: "get_feed_tag_sync", args: { accountId: "account-2" } });
  await user.click(screen.getByRole("button", { name: "Open Sync and data settings" }));
  expect(useUiStore.getState()).toMatchObject({
    settingsCategory: "sync",
    settingsSyncAccountId: "account-2",
  });
});

const labelSyncStates = [
  {
    label: "Not set up",
    status: {
      configured: false,
      enabled: false,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    },
  },
  {
    label: "On",
    status: {
      configured: true,
      enabled: true,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    },
  },
  {
    label: "Paused",
    status: {
      configured: true,
      enabled: false,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    },
  },
  {
    label: "Needs attention",
    status: {
      configured: true,
      enabled: true,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 1 },
    },
  },
] satisfies { label: string; status: FeedTagSyncStatus }[];

it.each(labelSyncStates)("shows the feed tag sync state in the labels screen: $label", async ({ label, status }) => {
  const user = userEvent.setup();
  setup(undefined, { syncStatus: status });
  await user.click(await screen.findByRole("combobox", { name: "Account" }));
  await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
  expect(await screen.findByText(`Feed tag sync: ${label}`)).toBeVisible();
});

it.each([null, "", "   ", "ftp://reader.example.test"])(
  "shows the unconfigured sync state without mounting sync for server URL: %j",
  async (serverUrl) => {
    const user = userEvent.setup();
    const calls = setup(serverUrl);
    await user.click(await screen.findByRole("combobox", { name: "Account" }));
    await user.click(await screen.findByRole("option", { name: "FreshRSS fixture" }));
    expect(await screen.findByText("News")).toBeVisible();
    expect(await screen.findByText("Feed tag sync: Not set up")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open Sync and data settings" })).toBeVisible();
    expect(calls.some(({ cmd }) => cmd === "get_feed_tag_sync")).toBe(false);
  },
);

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
  expect((await screen.findByTestId("tags-settings-icon-work")).getAttribute("stroke")).toBe("#6f8eb8");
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
  expect((await screen.findByTestId("tags-settings-icon-work")).getAttribute("stroke")).toBe("#cf7868");

  await chooseAccount("FreshRSS fixture");
  await screen.findByText("News");
  expect(screen.getByTestId("tags-settings-icon-work")).toBeInTheDocument();
  await chooseAccount("Local fixture");
  await user.click(await screen.findByRole("button", { name: "Edit Work" }));
  expect(screen.getByRole("radio", { name: "Color #cf7868" })).toBeChecked();
  await user.click(screen.getByRole("radio", { name: "No color" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByTestId("tags-settings-icon-work")).toBeInTheDocument();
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
  write.mockRestore();
  return { user, calls, dialog };
}

it("keeps a color edit available for retry if storage fails after a successful rename", async () => {
  const { user, calls, dialog } = await failColorSaveAfterRename();
  await user.click(dialog.getByRole("button", { name: "Save" }));
  expect((await screen.findByTestId("tags-settings-icon-work")).getAttribute("stroke")).toBe("#6f8eb8");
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

it("reorders feed tags for the selected account through the full ordered id list", async () => {
  const user = userEvent.setup();
  const calls = setup();
  await screen.findByTestId("tags-settings-row-work");
  const handle = screen.getByRole("button", { name: "Drag Art" });
  handle.focus();

  await user.keyboard("{ArrowUp}");

  await waitFor(() =>
    expect(calls).toContainEqual({
      cmd: "reorder_feed_tags",
      args: { accountId: "account-1", orderedTagIds: ["art", "work"] },
    }),
  );
  await waitFor(() =>
    expect(screen.getAllByTestId(/^tags-settings-row-/).map((row) => row.dataset.testid)).toEqual([
      "tags-settings-row-art",
      "tags-settings-row-work",
    ]),
  );
  expect(screen.getByRole("status")).toHaveTextContent("Moved “Art” to position 1 of 2");
});

it("disables the create form while a feed tag order save is pending", async () => {
  const user = userEvent.setup();
  const gate = createDeferred<unknown>();
  setup(undefined, { reorderGate: gate.promise });
  const input = await screen.findByRole("textbox", { name: "New feed tag" });
  const add = screen.getByRole("button", { name: "Add" });
  expect(input).toBeEnabled();
  expect(add).toBeEnabled();
  const handle = screen.getByRole("button", { name: "Drag Art" });
  handle.focus();

  await user.keyboard("{ArrowUp}");

  await waitFor(() => expect(input).toBeDisabled());
  expect(add).toBeDisabled();
  expect(screen.getByRole("button", { name: "Drag Art" })).toBeDisabled();
  await act(async () => {
    gate.resolve(undefined);
    await gate.promise;
  });
  await waitFor(() => expect(input).toBeEnabled());
  expect(add).toBeEnabled();
});

it("keeps a reorder failure banner across retry failure and clears it after retry succeeds", async () => {
  const user = userEvent.setup();
  const calls = setup(undefined, {
    reorderFailures: ["Feed tag list is out of date. Try again.", "Database is busy"],
  });
  await screen.findByTestId("tags-settings-row-work");
  const handle = screen.getByRole("button", { name: "Drag Work" });
  handle.focus();

  await user.keyboard("{ArrowDown}");

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Failed to save the order: Feed tag list is out of date. Try again.");
  const firstRetry = within(alert).getByRole("button", { name: "Retry" });
  firstRetry.focus();
  await user.click(firstRetry);
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to save the order: Database is busy"),
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toHaveFocus());
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole("button", { name: "Drag Work" })).toHaveFocus());
  expect(calls.filter(({ cmd }) => cmd === "reorder_feed_tags").map(({ args }) => args.orderedTagIds)).toEqual([
    ["art", "work"],
    ["art", "work"],
    ["art", "work"],
  ]);
});

it("keeps a stale reorder failure visible after a tag change and reloads the list to clear it", async () => {
  const user = userEvent.setup();
  const calls = setup(undefined, { reorderFailures: ["Feed tag list is out of date. Try again."] });
  await screen.findByTestId("tags-settings-row-work");
  const handle = screen.getByRole("button", { name: "Drag Art" });
  handle.focus();
  await user.keyboard("{ArrowUp}");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Failed to save the order: Feed tag list is out of date. Try again.",
  );

  await user.type(screen.getByRole("textbox", { name: "New feed tag" }), "New");
  await user.click(screen.getByRole("button", { name: "Add" }));
  await screen.findByText("New");

  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Couldn't verify whether the order was saved. Reload the list and reorder again.");
  expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  const listCallsBeforeReload = calls.filter(({ cmd }) => cmd === "list_feed_tags").length;
  await user.click(within(alert).getByRole("button", { name: "Reload" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole("button", { name: "Drag Art" })).toHaveFocus());
  expect(calls.filter(({ cmd }) => cmd === "list_feed_tags").length).toBeGreaterThan(listCallsBeforeReload);
});
