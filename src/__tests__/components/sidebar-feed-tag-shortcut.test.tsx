import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import type { FeedTagDto } from "@/api/tauri-commands";
import type { FeedTreePresenceFeedViewModel } from "@/components/reader/feed-tree.types";
import { FeedTreeRow } from "@/components/reader/feed-tree-row";
import { useSidebarContextMenuRenderers } from "@/components/reader/hooks/sidebar/use-sidebar-context-menu-renderers";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  teardownTauriMocks();
  useUiStore.setState(useUiStore.getInitialState());
});

it("edits the feed under the sidebar pointer, not the selected feed, without navigating away", async () => {
  const user = userEvent.setup();
  const selected = sampleFeeds[0];
  const target = { ...selected, id: "target-feed", title: "Target Feed" };
  const feeds = [selected, target];
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.feeds.byAccount(target.account_id), feeds);
  useUiStore.setState({ selectedAccountId: target.account_id, selection: { type: "feed", feedId: selected.id } });
  let tags: FeedTagDto[] = [{ id: "priority", account_id: target.account_id, name: "Priority", feed_ids: [] }];
  const { calls, handler } = createTauriMockCallRecorder((cmd) => {
    if (cmd === "list_feeds") return feeds;
    if (cmd === "list_feed_tags") return tags;
    if (cmd === "add_feed_tag_links") {
      tags = tags.map((tag) => ({ ...tag, feed_ids: [target.id] }));
      return null;
    }
    return undefined;
  });
  setupTauriMocks(handler);
  const selectFeed = vi.fn();
  const row: FeedTreePresenceFeedViewModel = {
    id: target.id,
    accountId: target.account_id,
    title: target.title,
    folderId: target.folder_id,
    siteUrl: target.site_url,
    url: target.url,
    unreadCount: 0,
    isSelected: false,
    isLeaving: false,
    grayscaleFavicon: false,
    readerMode: "on",
    webPreviewMode: "off",
  };
  function SidebarFixture() {
    const { renderFeedContextMenu } = useSidebarContextMenuRenderers({
      feeds,
      folders: [],
      setExpandedFolders: vi.fn(),
      onManageTags: vi.fn(),
    });
    return (
      <FeedTreeRow
        feed={row}
        displayFavicons={false}
        onSelectFeed={selectFeed}
        renderFeedContextMenu={renderFeedContextMenu}
      />
    );
  }
  render(<SidebarFixture />, { wrapper });

  const trigger = screen.getByRole("button", { name: target.title });
  fireEvent.contextMenu(trigger, { clientX: 80, clientY: 30 });
  fireEvent.click(trigger, { ctrlKey: true });
  await user.click(await screen.findByRole("menuitem", { name: "Edit subscription tags…" }));
  const dialog = within(await screen.findByRole("dialog", { name: /Target Feed/ }));
  await user.click(await dialog.findByRole("checkbox", { name: "Priority" }));
  await waitFor(() => expect(dialog.getByRole("checkbox", { name: "Priority" })).toBeChecked());
  expect(calls).toContainEqual({
    cmd: "add_feed_tag_links",
    args: { accountId: target.account_id, tagIds: ["priority"], feedIds: [target.id] },
  });
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(selectFeed).not.toHaveBeenCalled();
  expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: selected.id });
  expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
});
