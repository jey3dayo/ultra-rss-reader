import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleFeeds, sampleFolders } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it } from "vite-plus/test";
import type { FeedTagDto } from "@/api/tauri-commands";
import { SelectionSummaryEmptyState } from "@/components/reader/article-selection-summary";
import type { ArticleViewSummaryState } from "@/lib/articles/article-view";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  teardownTauriMocks();
  useUiStore.setState(useUiStore.getInitialState());
});

function createSummaryFixture(extraFeeds: (typeof sampleFeeds)[number][] = []) {
  const target = { ...sampleFeeds[0], id: "target-feed", title: "Target Feed" };
  const feeds = [target, ...extraFeeds];
  const folders = [sampleFolders[0]];
  const summary: ArticleViewSummaryState = {
    kind: "folder",
    folder: folders[0],
    feedCount: feeds.length,
    unreadCount: 0,
    articleCount: 0,
    todayArticleCount: 0,
    weekArticleCount: 0,
    recentFeeds: feeds,
    latestArticlePublishedAt: null,
  };
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.feeds.byAccount(target.account_id), feeds);
  useUiStore.setState({ selectedAccountId: target.account_id });
  let tags: FeedTagDto[] = [{ id: "priority", account_id: target.account_id, name: "Priority", feed_ids: [] }];
  const { calls, handler } = createTauriMockCallRecorder(async (cmd, args) => {
    if (cmd === "list_feeds") return feeds;
    if (cmd === "list_folders") return folders;
    if (cmd === "list_feed_tags") return tags;
    if (cmd === "add_feed_tag_links") {
      const tagIds = Array.isArray(args.tagIds) ? args.tagIds : [];
      tags = tags.map((tag) => (tagIds.includes(tag.id) ? { ...tag, feed_ids: [target.id] } : tag));
      return null;
    }
    if (cmd === "remove_feed_tag_links") {
      tags = tags.map((tag) => ({ ...tag, feed_ids: [] }));
      return null;
    }
    return undefined;
  });
  setupTauriMocks(handler);
  return { queryClient, summary, wrapper, target, calls };
}

async function openTagEditor(user: ReturnType<typeof userEvent.setup>, trigger: HTMLElement) {
  fireEvent.contextMenu(trigger, { clientX: 80, clientY: 30 });
  fireEvent.click(trigger, { ctrlKey: true });
  const labels = await screen.findByRole("menuitem", { name: "Feed tags" });
  labels.focus();
  await user.keyboard("{ArrowRight}");
  await user.click(await screen.findByRole("menuitem", { name: "Edit feed tags…" }));
}

it("toggles feed tags from the summary card context menu", async () => {
  const user = userEvent.setup();
  const { summary, wrapper, target, calls } = createSummaryFixture();
  render(<SelectionSummaryEmptyState summary={summary} />, { wrapper });
  fireEvent.contextMenu(screen.getByRole("button", { name: /Target Feed/ }));
  const labels = await screen.findByRole("menuitem", { name: "Feed tags" });
  labels.focus();
  await user.keyboard("{ArrowRight}");
  const priority = await screen.findByRole("menuitemcheckbox", { name: "Priority" });
  await user.click(priority);
  await waitFor(() => expect(priority).toBeChecked());
  await user.click(priority);
  await waitFor(() => expect(priority).not.toBeChecked());
  for (const cmd of ["add_feed_tag_links", "remove_feed_tag_links"]) {
    expect(calls).toContainEqual({
      cmd,
      args: { accountId: target.account_id, tagIds: ["priority"], feedIds: [target.id] },
    });
  }
});

it("opens the feed tag editor from the summary card and returns focus to the trigger", async () => {
  const user = userEvent.setup();
  const { summary, wrapper, target, calls } = createSummaryFixture();
  render(<SelectionSummaryEmptyState summary={summary} />, { wrapper });
  const trigger = screen.getByRole("button", { name: /Target Feed/ });
  await openTagEditor(user, trigger);
  const dialog = within(await screen.findByRole("dialog", { name: /Target Feed/ }));
  await user.click(await dialog.findByRole("checkbox", { name: "Priority" }));
  await waitFor(() => expect(dialog.getByRole("checkbox", { name: "Priority" })).toBeChecked());
  expect(calls).toContainEqual({
    cmd: "add_feed_tag_links",
    args: { accountId: target.account_id, tagIds: ["priority"], feedIds: [target.id] },
  });
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("shows the folder submenu in the summary card context menu", async () => {
  const { summary, wrapper } = createSummaryFixture();
  render(<SelectionSummaryEmptyState summary={summary} />, { wrapper });
  fireEvent.contextMenu(screen.getByRole("button", { name: /Target Feed/ }));
  expect(await screen.findByRole("menuitem", { name: "Feed tags" })).toBeInTheDocument();
  expect(await screen.findByRole("menuitem", { name: "Folder" })).toBeInTheDocument();
});

it("moves focus to another remaining feed button when the edited feed is deleted", async () => {
  const user = userEvent.setup();
  const other = { ...sampleFeeds[0], id: "other-feed", title: "Other Feed" };
  const { queryClient, summary, wrapper, target } = createSummaryFixture([other]);
  render(<SelectionSummaryEmptyState summary={summary} />, { wrapper });
  await openTagEditor(user, screen.getByRole("button", { name: /Target Feed/ }));
  await screen.findByRole("dialog", { name: /Target Feed/ });
  act(() => {
    queryClient.setQueryData(queryKeys.feeds.byAccount(target.account_id), [other]);
  });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: /Target Feed/ })).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole("button", { name: /Other Feed/ })).toHaveFocus());
});

it("moves focus to the summary card when the trigger row disappears and no other control remains", async () => {
  const user = userEvent.setup();
  const { summary, wrapper } = createSummaryFixture();
  const { rerender } = render(
    <>
      <aside data-sidebar-pane="true">
        <button type="button" data-sidebar-selected-target="true">
          Selected
        </button>
      </aside>
      <SelectionSummaryEmptyState summary={summary} />
    </>,
    { wrapper },
  );
  await openTagEditor(user, screen.getByRole("button", { name: /Target Feed/ }));
  await screen.findByRole("dialog", { name: /Target Feed/ });
  rerender(
    <>
      <aside data-sidebar-pane="true">
        <button type="button" data-sidebar-selected-target="true">
          Selected
        </button>
      </aside>
      <SelectionSummaryEmptyState summary={{ ...summary, feedCount: 0, recentFeeds: [] }} />
    </>,
  );
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: /Target Feed/ })).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByTestId("article-selection-summary")).toHaveFocus());
});
