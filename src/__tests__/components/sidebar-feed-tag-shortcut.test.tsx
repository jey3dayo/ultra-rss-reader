import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vite-plus/test";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import type { FeedTreePresenceFeedViewModel } from "@/components/reader/feed-tree.types";
import { FeedTreeRow } from "@/components/reader/feed-tree-row";
import { useSidebarContextMenuRenderers } from "@/components/reader/hooks/sidebar/use-sidebar-context-menu-renderers";
import { disableHiddenPaneFocus } from "@/lib/dom/hidden-pane-focus";
import * as i18nResources from "@/lib/i18n-resources";
import { queryKeys } from "@/lib/query/query-invalidation";
import { SIDEBAR_FALLBACK_TARGET_ATTRIBUTE, SIDEBAR_SELECTED_TARGET_ATTRIBUTE } from "@/lib/reader-focus";
import { useUiStore } from "@/stores/ui-store";

afterEach(() => {
  teardownTauriMocks();
  useUiStore.setState(useUiStore.getInitialState());
});

type SidebarFixtureProps = {
  feeds: FeedDto[];
  row: FeedTreePresenceFeedViewModel;
  selectFeed: (feedId: string) => void;
  visible?: boolean;
  showSelection?: boolean;
};

function SidebarFixture({ feeds, row, selectFeed, visible = true, showSelection = false }: SidebarFixtureProps) {
  const { renderFeedContextMenu, feedTagShortcut } = useSidebarContextMenuRenderers({
    feeds,
    folders: [],
    selectedAccountId: null,
    setExpandedFolders: vi.fn(),
    onManageTags: vi.fn(),
  });
  return (
    <nav aria-label="Sidebar" data-sidebar-pane="true">
      <button type="button" {...{ [SIDEBAR_FALLBACK_TARGET_ATTRIBUTE]: "true" }}>
        <h1>Sidebar account</h1>
      </button>
      {showSelection ? (
        <button type="button" {...{ [SIDEBAR_SELECTED_TARGET_ATTRIBUTE]: "true" }}>
          Selected smart view
        </button>
      ) : null}
      {visible ? (
        <FeedTreeRow
          feed={row}
          displayFavicons={false}
          onSelectFeed={selectFeed}
          renderFeedContextMenu={renderFeedContextMenu}
        />
      ) : null}
      {feedTagShortcut}
    </nav>
  );
}

function createSidebarFixture(pauseFirstAssignment?: Promise<unknown>) {
  const selected = sampleFeeds[0];
  const target = { ...selected, id: "target-feed", title: "Target Feed" };
  const feeds = [selected, target];
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryData(queryKeys.feeds.byAccount(target.account_id), feeds);
  useUiStore.setState({ selectedAccountId: target.account_id, selection: { type: "feed", feedId: selected.id } });
  let tags: FeedTagDto[] = [{ id: "priority", account_id: target.account_id, name: "Priority", feed_ids: [] }];
  if (pauseFirstAssignment) tags.push({ ...tags[0], id: "later", name: "Later" });
  const { calls, handler } = createTauriMockCallRecorder(async (cmd, args) => {
    if (cmd === "list_feeds") return feeds;
    if (cmd === "list_feed_tags") return tags;
    if (cmd === "add_feed_tag_links") {
      const tagIds = Array.isArray(args.tagIds) ? args.tagIds : [];
      if (tagIds.includes("priority") && pauseFirstAssignment) await pauseFirstAssignment;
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
  return { props: { feeds, row, selectFeed }, queryClient, wrapper, selected, target, calls };
}

async function openTagEditor(user: ReturnType<typeof userEvent.setup>, trigger: HTMLElement) {
  fireEvent.contextMenu(trigger, { clientX: 80, clientY: 30 });
  fireEvent.click(trigger, { ctrlKey: true });
  const labels = await screen.findByRole("menuitem", { name: "Feed tags" });
  labels.focus();
  await user.keyboard("{ArrowRight}");
  await user.click(await screen.findByRole("menuitem", { name: "Edit feed tags…" }));
}

it("edits the feed under the sidebar pointer, not the selected feed, without navigating away", async () => {
  const user = userEvent.setup();
  const { props, wrapper, selected, target, calls } = createSidebarFixture();
  render(<SidebarFixture {...props} />, { wrapper });
  const trigger = screen.getByRole("button", { name: target.title });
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
  expect(props.selectFeed).not.toHaveBeenCalled();
  expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: selected.id });
  expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
});

it("toggles membership from the feed context menu without moving the feed", async () => {
  const user = userEvent.setup();
  const { props, wrapper, selected, target, calls } = createSidebarFixture();
  render(<SidebarFixture {...props} />, { wrapper });
  fireEvent.contextMenu(screen.getByRole("button", { name: target.title }));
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
  expect(calls.some(({ cmd }) => cmd === "move_feed")).toBe(false);
  expect(props.selectFeed).not.toHaveBeenCalled();
  expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: selected.id });
});

it("applies another label while the first assignment is still saving", async () => {
  const user = userEvent.setup();
  const delay = createDeferred<void>();
  const { props, wrapper } = createSidebarFixture(delay.promise);
  render(<SidebarFixture {...props} />, { wrapper });
  fireEvent.contextMenu(screen.getByRole("button", { name: props.row.title }));
  const labels = await screen.findByRole("menuitem", { name: "Feed tags" });
  labels.focus();
  await user.keyboard("{ArrowRight}");
  const priority = await screen.findByRole("menuitemcheckbox", { name: "Priority" });
  await user.click(priority);
  await waitFor(() => expect(priority).toHaveAttribute("aria-disabled", "true"));
  const later = screen.getByRole("menuitemcheckbox", { name: "Later" });
  await user.click(later);
  await waitFor(() => expect(later).toBeChecked());
  expect(priority).not.toBeChecked();
  delay.resolve();
  await waitFor(() => expect(priority).toBeChecked());
  expect(later).toBeChecked();
});

it("keeps the captured feed editable when its row disappears and returns focus to the sidebar account", async () => {
  const user = userEvent.setup();
  const { props, wrapper, target, calls } = createSidebarFixture();
  const { rerender } = render(<SidebarFixture {...props} />, { wrapper });
  const trigger = screen.getByRole("button", { name: target.title });
  await openTagEditor(user, trigger);
  await screen.findByRole("dialog", { name: /Target Feed/ });

  rerender(<SidebarFixture {...props} visible={false} />);
  expect(trigger).not.toBeInTheDocument();
  const dialog = within(screen.getByRole("dialog", { name: /Target Feed/ }));
  await user.click(await dialog.findByRole("checkbox", { name: "Priority" }));
  await waitFor(() => expect(dialog.getByRole("checkbox", { name: "Priority" })).toBeChecked());
  expect(calls).toContainEqual({
    cmd: "add_feed_tag_links",
    args: { accountId: target.account_id, tagIds: ["priority"], feedIds: [target.id] },
  });

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.getByRole("button", { name: "Sidebar account" })).toHaveFocus());
});

it("closes and restores sidebar focus if the captured feed is deleted", async () => {
  const user = userEvent.setup();
  const { props, wrapper, queryClient, selected, target, calls } = createSidebarFixture();
  const { rerender } = render(<SidebarFixture {...props} />, { wrapper });
  await openTagEditor(user, screen.getByRole("button", { name: target.title }));
  await screen.findByRole("dialog", { name: /Target Feed/ });

  act(() => {
    queryClient.setQueryData(queryKeys.feeds.byAccount(target.account_id), [selected]);
  });
  rerender(<SidebarFixture {...props} feeds={[selected]} visible={false} />);
  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: /Target Feed/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sidebar account" })).toHaveFocus();
  });
  expect(calls.some(({ cmd }) => cmd === "add_feed_tag_links")).toBe(false);
});

it("keeps keyboard focus in the tag editor when the deferred locale arrives", async () => {
  const user = userEvent.setup();
  const { props, wrapper, target } = createSidebarFixture();
  const locale = createInstance();
  await locale.init({
    resources: structuredClone(i18nResources.i18nResources),
    lng: "en",
    fallbackLng: "en",
    ns: [...i18nResources.i18nInitialResourceNamespaces],
    defaultNS: "common",
  });
  const gate = createDeferred<void>();
  const load = i18nResources.loadI18nResourceNamespace;
  const loadDeferred = vi.spyOn(i18nResources, "loadI18nResourceNamespace").mockImplementationOnce(async (...args) => {
    await gate.promise;
    await load(...args);
  });
  try {
    render(
      <I18nextProvider i18n={locale}>
        <SidebarFixture {...props} />
      </I18nextProvider>,
      { wrapper },
    );
    await openTagEditor(user, screen.getByRole("button", { name: target.title }));
    const placeholder = await screen.findByRole("dialog", { name: "Feed tags" });
    const close = within(placeholder).getByRole("button", { name: "Close" });
    close.focus();
    expect(close).toHaveFocus();

    await act(async () => {
      gate.resolve();
    });
    const editor = await screen.findByRole("dialog", { name: /Target Feed/ });
    await waitFor(() => expect(editor).toContainElement(document.activeElement as HTMLElement));
  } finally {
    gate.resolve();
    loadDeferred.mockRestore();
  }
});

it("returns to the current sidebar selection when the target row is gone", async () => {
  const user = userEvent.setup();
  const { props, wrapper, target } = createSidebarFixture();
  const { rerender } = render(<SidebarFixture {...props} showSelection />, { wrapper });
  await openTagEditor(user, screen.getByRole("button", { name: target.title }));
  await screen.findByRole("dialog", { name: /Target Feed/ });
  rerender(<SidebarFixture {...props} showSelection visible={false} />);
  await user.keyboard("{Escape}");
  await vi.waitFor(() =>
    expect(document.activeElement === screen.getByRole("button", { name: "Selected smart view" })).toBe(true),
  );
});

it("does not restore focus inside a sidebar pane hidden while the tag editor is open", async () => {
  const user = userEvent.setup();
  const { props, wrapper, target } = createSidebarFixture();
  useUiStore.setState({ layoutMode: "compact", focusedPane: "sidebar" });
  render(<SidebarFixture {...props} showSelection />, { wrapper });
  const sidebar = screen.getByRole("navigation", { name: "Sidebar" });
  const trigger = screen.getByRole("button", { name: target.title });
  const selected = screen.getByRole("button", { name: "Selected smart view" });
  const fallback = screen.getByRole("button", { name: "Sidebar account" });
  await openTagEditor(user, trigger);
  const dialog = await screen.findByRole("dialog", { name: /Target Feed/ });
  within(dialog).getByRole("button", { name: "Close" }).focus();
  const hiddenFocusTargets = [trigger, selected, fallback].map((element) => vi.spyOn(element, "focus"));

  act(() => {
    useUiStore.setState({ focusedPane: "content" });
    sidebar.setAttribute("aria-hidden", "true");
    sidebar.setAttribute("inert", "");
    disableHiddenPaneFocus(sidebar);
  });

  await user.keyboard("{Escape}");
  await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: /Target Feed/ })).toBeNull());
  expect(hiddenFocusTargets.some((focus) => focus.mock.calls.length > 0)).toBe(false);
});
