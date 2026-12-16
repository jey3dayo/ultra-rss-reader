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

it("edits subscription tags in the same dialog, preserves unsaved feed fields, and returns keyboard focus", async () => {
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
  const editTags = current.getByRole("button", { name: "Edit subscription tags" });
  editTags.focus();
  await user.keyboard("{Enter}");

  const tagTitle = await current.findByRole("heading", { name: /subscription tags/i });
  expect(screen.getAllByRole("dialog")).toEqual([dialog]);
  expect(tagTitle).toHaveFocus();
  expect(current.queryByRole("textbox", { name: "Title" })).not.toBeInTheDocument();
  expect(current.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  const tag = await current.findByRole("checkbox", { name: "Priority" });
  tag.focus();
  await user.keyboard(" ");
  await waitFor(() => expect(tag).toBeChecked());
  await user.keyboard("{Escape}");

  expect(await current.findByRole("textbox", { name: "Title" })).toHaveValue("Unsaved feed title");
  expect(current.getByRole("combobox", { name: "Folder" })).toHaveTextContent("Personal");
  expect(await current.findByText("Priority")).toBeVisible();
  await waitFor(() => expect(current.getByRole("button", { name: "Edit subscription tags" })).toHaveFocus());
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
    expect(screen.getByText("No tags assigned")).toBeVisible();
  } finally {
    await act(async () => refresh.resolve([]));
  }
});
