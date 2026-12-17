import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import type { FeedTagDto } from "@/api/tauri-commands";
import { FeedEditDialog } from "@/components/reader/feed-edit-dialog";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  teardownTauriMocks();
  useUiStore.setState(useUiStore.getInitialState());
});

it("edits labels in the same dialog, preserves unsaved feed fields, and returns keyboard focus", async () => {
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
  expect(current.getByText("Labels")).toBeVisible();
  const editTags = current.getByRole("button", { name: "Edit labels" });
  editTags.focus();
  const enterFocus = vi.fn();
  editTags.addEventListener("focusout", enterFocus);
  await user.keyboard("{Enter}");
  expect(enterFocus.mock.calls[0]?.[0].relatedTarget === dialog).toBe(true);

  const tagTitle = await current.findByRole("heading", { name: /labels/i });
  expect(screen.getAllByRole("dialog")).toEqual([dialog]);
  expect(tagTitle).toHaveFocus();
  expect(current.queryByRole("textbox", { name: "Title" })).not.toBeInTheDocument();
  expect(current.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  const tag = await current.findByRole("checkbox", { name: "Priority" });
  tag.focus();
  await user.keyboard(" ");
  await waitFor(() => expect(tag).toBeChecked());
  tag.focus();
  const returnFocus = vi.fn();
  tag.addEventListener("focusout", returnFocus);
  await user.keyboard("{Escape}");
  expect(returnFocus.mock.calls[0]?.[0].relatedTarget === dialog).toBe(true);

  expect(await current.findByRole("textbox", { name: "Title" })).toHaveValue("Unsaved feed title");
  expect(current.getByRole("combobox", { name: "Folder" })).toHaveTextContent("Personal");
  expect(await current.findByText("Priority")).toBeVisible();
  await waitFor(() => expect(current.getByRole("button", { name: "Edit labels" })).toHaveFocus());
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(calls).toContainEqual({
    cmd: "add_feed_tag_links",
    args: { accountId: feed.account_id, feedIds: [feed.id], tagIds: ["p"] },
  });
  expect(calls.some(({ cmd }) => cmd === "rename_feed" || cmd === "update_feed_folder")).toBe(false);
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
    expect(screen.getByText("No labels assigned")).toBeVisible();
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

  const button = await screen.findByRole("button", { name: "Edit labels" });
  for (const name of names) expect(await screen.findByText(name, { exact: true })).toBeVisible();
  expect(screen.getByText("Labels")).toBeVisible();
  expect(screen.queryByText("Not assigned")).not.toBeInTheDocument();
  expect(button).toHaveAccessibleDescription(names.join(" "));
  expect(button).toBeEnabled();
});

it("reopens Feed Edit without the previous tag pane while its write settles", async () => {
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
  const { rerender } = render(<FeedEditDialog feed={feed} open onOpenChange={onOpenChange} />, { wrapper });

  try {
    await user.click(await screen.findByRole("button", { name: "Edit labels" }));
    await user.click(await screen.findByRole("checkbox", { name: "Priority" }));
    await screen.findByText("Updating labels…");
    rerender(<FeedEditDialog feed={feed} open={false} onOpenChange={onOpenChange} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    rerender(<FeedEditDialog feed={feed} open onOpenChange={onOpenChange} />);
    expect(screen.queryByRole("textbox", { name: "Title" }) !== null).toBe(true);
    expect(screen.getByRole("button", { name: "Edit labels" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);

    await act(async () => pendingWrite.resolve(null));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit labels" })).toBeEnabled());
    expect(calls.filter(({ cmd }) => cmd === "add_feed_tag_links")).toHaveLength(1);
  } finally {
    await act(async () => pendingWrite.resolve(null));
  }
});
