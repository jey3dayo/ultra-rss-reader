import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectTauriCommandError, suppressConsoleError } from "@tests/helpers/console-spies";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vite-plus/test";
import type { FeedTagDto } from "@/api/tauri-commands";
import { FeedEditDialog } from "@/components/reader/feed-edit-dialog";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  teardownTauriMocks();
  useUiStore.setState(useUiStore.getInitialState());
});

it("keeps a feed tag selection as a draft, preserves unsaved feed fields, and returns keyboard focus", async () => {
  const feed = sampleFeeds[0];
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.feeds.byAccount(feed.account_id), [feed]);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  let tags: FeedTagDto[] = [{ account_id: feed.account_id, id: "p", name: "Priority", feed_ids: [] }];
  const { calls, handler } = createTauriMockCallRecorder((cmd) => {
    if (cmd === "list_feed_tags") return tags;
    if (cmd === "list_folders") {
      return [
        { id: "work", name: "Work", account_id: feed.account_id, sort_order: 0 },
        { id: "personal", name: "Personal", account_id: feed.account_id, sort_order: 1 },
      ];
    }
    if (cmd === "add_feed_tag_links") {
      tags = tags.map((tag) => ({ ...tag, feed_ids: [feed.id] }));
      return null;
    }
    return undefined;
  });
  setupTauriMocks(handler);
  render(<FeedEditDialog feed={feed} open onOpenChange={onOpenChange} />, { wrapper });

  const dialog = await screen.findByRole("dialog");
  const current = within(dialog);
  const title = await current.findByRole("textbox", { name: "Title" });
  await user.clear(title);
  await user.type(title, "Unsaved feed title");
  const folder = current.getByRole("combobox", { name: "Folder" });
  await user.click(folder);
  await user.click(await screen.findByRole("option", { name: "Personal" }));
  expect(current.getByText("Feed tags")).toBeVisible();
  const editTags = current.getByRole("combobox", { name: "Feed tags" });
  editTags.focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("option", { name: "Priority" });
  await user.keyboard("{ArrowDown}{Enter}");
  await waitFor(() =>
    expect(screen.getByRole("option", { name: "Priority" })).toHaveAttribute("aria-selected", "true"),
  );
  await user.keyboard("{Escape}");

  expect(await current.findByRole("textbox", { name: "Title" })).toHaveValue("Unsaved feed title");
  expect(current.getByRole("combobox", { name: "Folder" })).toHaveTextContent("Personal");
  expect(editTags).toHaveTextContent("Priority");
  await waitFor(() => expect(editTags).toHaveFocus());
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(calls.some(({ cmd }) => cmd === "add_feed_tag_links" || cmd === "remove_feed_tag_links")).toBe(false);
  expect(calls.some(({ cmd }) => cmd === "rename_feed" || cmd === "update_feed_folder")).toBe(false);
});

it("discards feed tag draft changes on cancel and restores the saved tags when reopened", async () => {
  const feed = sampleFeeds[0];
  const user = userEvent.setup();
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.feeds.byAccount(feed.account_id), [feed]);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  const { calls, handler } = createTauriMockCallRecorder((cmd) => {
    if (cmd === "list_feed_tags") {
      return [{ account_id: feed.account_id, id: "p", name: "Priority", feed_ids: [] }];
    }
    return undefined;
  });
  setupTauriMocks(handler);
  const { rerender } = render(<FeedEditDialog feed={feed} open onOpenChange={vi.fn()} />, { wrapper });

  await user.click(await screen.findByRole("combobox", { name: "Feed tags" }));
  await user.click(await screen.findByRole("option", { name: "Priority" }));
  await user.keyboard("{Escape}");
  expect(screen.getByRole("combobox", { name: "Feed tags" })).toHaveTextContent("Priority");

  rerender(<FeedEditDialog feed={feed} open={false} onOpenChange={vi.fn()} />);
  rerender(<FeedEditDialog feed={feed} open onOpenChange={vi.fn()} />);

  const reopened = await screen.findByRole("combobox", { name: "Feed tags" });
  await waitFor(() => expect(reopened).toBeEnabled());
  expect(reopened).not.toHaveTextContent("Priority");
  expect(calls.some(({ cmd }) => cmd === "add_feed_tag_links" || cmd === "remove_feed_tag_links")).toBe(false);
});

it("applies added and removed feed tags when the dialog is saved", async () => {
  const feed = sampleFeeds[0];
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.feeds.byAccount(feed.account_id), [feed]);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  let tags: FeedTagDto[] = [
    { account_id: feed.account_id, id: "p", name: "Priority", feed_ids: [] },
    { account_id: feed.account_id, id: "d", name: "Design", feed_ids: [feed.id] },
  ];
  const { calls, handler } = createTauriMockCallRecorder((cmd, args) => {
    if (cmd === "list_feed_tags") return tags;
    if (cmd === "add_feed_tag_links" || cmd === "remove_feed_tag_links") {
      const tagIds = Array.isArray(args.tagIds) ? args.tagIds.filter((id): id is string => typeof id === "string") : [];
      const feedIds = cmd === "add_feed_tag_links" ? [feed.id] : [];
      tags = tags.map((tag) => (tagIds.includes(tag.id) ? { ...tag, feed_ids: feedIds } : tag));
      return null;
    }
    return undefined;
  });
  setupTauriMocks(handler);
  render(<FeedEditDialog feed={feed} open onOpenChange={onOpenChange} />, { wrapper });

  await user.click(await screen.findByRole("combobox", { name: "Feed tags" }));
  await user.click(await screen.findByRole("option", { name: "Priority" }));
  await user.click(await screen.findByRole("option", { name: "Design" }));
  await user.keyboard("{Escape}");
  expect(screen.getByRole("combobox", { name: "Feed tags" })).toHaveTextContent("Priority");
  expect(screen.getByRole("combobox", { name: "Feed tags" })).not.toHaveTextContent("Design");

  await user.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(calls).toContainEqual({
    cmd: "add_feed_tag_links",
    args: { accountId: feed.account_id, feedIds: [feed.id], tagIds: ["p"] },
  });
  expect(calls).toContainEqual({
    cmd: "remove_feed_tag_links",
    args: { accountId: feed.account_id, feedIds: [feed.id], tagIds: ["d"] },
  });
  expect(calls.findIndex(({ cmd }) => cmd === "add_feed_tag_links")).toBeLessThan(
    calls.findIndex(({ cmd }) => cmd === "remove_feed_tag_links"),
  );
});

it("keeps the dialog open and shows the save error when applying feed tag changes fails", async () => {
  const feed = sampleFeeds[0];
  const user = userEvent.setup();
  const consoleError = suppressConsoleError();
  const onOpenChange = vi.fn();
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.feeds.byAccount(feed.account_id), [feed]);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  const { handler } = createTauriMockCallRecorder((cmd) => {
    if (cmd === "list_feed_tags") {
      return [{ account_id: feed.account_id, id: "p", name: "Priority", feed_ids: [] }];
    }
    if (cmd === "add_feed_tag_links") {
      throw { type: "UserVisible", message: "tag write failed" };
    }
    return undefined;
  });
  setupTauriMocks(handler);
  render(<FeedEditDialog feed={feed} open onOpenChange={onOpenChange} />, { wrapper });

  await user.click(await screen.findByRole("combobox", { name: "Feed tags" }));
  await user.click(await screen.findByRole("option", { name: "Priority" }));
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t update feed tags.");
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  expect(screen.getByRole("combobox", { name: "Feed tags" })).toHaveTextContent("Priority");
  expectTauriCommandError(consoleError, "add_feed_tag_links", {
    type: "UserVisible",
    message: "tag write failed",
  });
});

it("keeps a confirmed empty subscription tag summary visible while refreshing in the background", async () => {
  const feed = sampleFeeds[0];
  const { queryClient, wrapper } = createQueryWrapper();
  const queryKey = queryKeys.feedTags.byAccount(feed.account_id);
  const refresh = createDeferred<FeedTagDto[]>();
  queryClient.setQueryData(queryKey, []);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  setupTauriMocks((cmd) => (cmd === "list_feed_tags" ? refresh.promise : undefined));
  render(<FeedEditDialog feed={feed} open onOpenChange={vi.fn()} />, { wrapper });

  try {
    await waitFor(() => expect(queryClient.isFetching({ queryKey })).toBe(1));
    expect(screen.getByText("No feed tags yet")).toBeVisible();
  } finally {
    await act(async () => refresh.resolve([]));
  }
});

it("lists all assigned labels while keeping the Edit labels button available", async () => {
  const feed = sampleFeeds[0];
  const { wrapper } = createQueryWrapper();
  const names = Array.from({ length: 8 }, (_, i) => `Long assigned label ${i + 1}`);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  setupTauriMocks((cmd) => {
    if (cmd !== "list_feed_tags") return undefined;
    return [
      ...names.map((name) => ({ account_id: feed.account_id, id: name, name, feed_ids: [feed.id] })),
      { account_id: feed.account_id, id: "not-assigned", name: "Not assigned", feed_ids: [] },
    ];
  });
  render(<FeedEditDialog feed={feed} open onOpenChange={vi.fn()} />, { wrapper });

  const button = await screen.findByRole("combobox", { name: "Feed tags" });
  for (const name of names) expect(await screen.findByText(name, { exact: true })).toBeVisible();
  expect(screen.getByText("Feed tags")).toBeVisible();
  expect(screen.queryByText("Not assigned")).not.toBeInTheDocument();
  expect(button).toHaveAccessibleDescription(/Long assigned label 1/);
  expect(button).not.toHaveAccessibleDescription(/saved as you select them/);
  expect(button).toBeEnabled();
});

it("keeps the dialog open while the tag save is in flight and closes after it succeeds", async () => {
  const feed = sampleFeeds[0];
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const { queryClient, wrapper } = createQueryWrapper();
  const pendingWrite = createDeferred<null>();
  queryClient.setQueryData(queryKeys.feeds.byAccount(feed.account_id), [feed]);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  const { calls, handler } = createTauriMockCallRecorder((cmd) => {
    if (cmd === "list_feed_tags") return [{ account_id: feed.account_id, id: "p", name: "Priority", feed_ids: [] }];
    if (cmd === "add_feed_tag_links") return pendingWrite.promise;
    return undefined;
  });
  setupTauriMocks(handler);
  render(<FeedEditDialog feed={feed} open onOpenChange={onOpenChange} />, { wrapper });

  try {
    await user.click(await screen.findByRole("combobox", { name: "Feed tags" }));
    await user.click(await screen.findByRole("option", { name: "Priority" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "add_feed_tag_links")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => pendingWrite.resolve(null));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(calls.filter(({ cmd }) => cmd === "add_feed_tag_links")).toHaveLength(1);
  } finally {
    await act(async () => pendingWrite.resolve(null));
  }
});

it.each([false, true])("retries label loading without discarding the edit draft (cached: %s)", async (hasCache) => {
  const feed = sampleFeeds[0];
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const { queryClient, wrapper } = createQueryWrapper();
  const label = { account_id: feed.account_id, id: "p", name: "Priority", feed_ids: [feed.id] };
  const queryKey = queryKeys.feedTags.byAccount(feed.account_id);
  if (hasCache) queryClient.setQueryData(queryKey, [label]);
  useUiStore.setState({ selectedAccountId: feed.account_id });
  let shouldFail = true;
  setupTauriMocks((cmd) => {
    if (cmd !== "list_feed_tags") return undefined;
    if (shouldFail) throw new Error("Unable to list test labels");
    return [label];
  });
  render(<FeedEditDialog feed={feed} open onOpenChange={onOpenChange} />, { wrapper });

  const retry = await screen.findByRole("button", { name: "Reload feed tags" });
  const title = screen.getByRole("textbox", { name: "Title" });
  await user.clear(title);
  await user.type(title, "Preserved draft");
  const select = screen.getByRole("combobox", { name: "Feed tags" });
  expect(select).toBeDisabled();
  if (hasCache) {
    expect(screen.getByText("Using previously loaded feed tags.")).toBeVisible();
    expect(select).toHaveTextContent("Priority");
  } else {
    expect(select).toHaveTextContent("Couldn’t load feed tags.");
  }

  shouldFail = false;
  await user.click(retry);
  await waitFor(() => expect(select).toBeEnabled());
  expect(select).toHaveTextContent("Priority");
  expect(title).toHaveValue("Preserved draft");
  expect(onOpenChange).not.toHaveBeenCalled();
});
