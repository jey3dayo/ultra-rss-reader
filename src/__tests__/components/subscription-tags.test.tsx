import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts, requireSampleFeed } from "@tests/helpers/api-fixtures";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { flushTestResizeObservers } from "@tests/setup";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { addFeedTagLinksArgs } from "@/api/schemas";
import type { FeedTagDto } from "@/api/tauri-commands";
import { SubscriptionsIndexPage } from "@/components/subscriptions-index/subscriptions-index-page";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import { parseWithSchema } from "@/schemas/parse";
import { useSubscriptionReviewStore } from "@/stores/subscription-review-store";
import { useUiStore } from "@/stores/ui-store";

function setup(
  kind = "local",
  loadTags?: () => FeedTagDto[],
  {
    empty = false,
    createWait,
    feedTitlesByAccount,
  }: { empty?: boolean; createWait?: Promise<void>; feedTitlesByAccount?: Record<string, string[]> } = {},
) {
  const accountId = "acc-1";
  const buildFeeds = (owner: string, titles: string[]) =>
    titles.map((title, index) => ({
      ...requireSampleFeed("feed-1"),
      id: title,
      title,
      account_id: owner,
      folder_id: index === 3 ? "f2" : "f1",
      url: `https://relay.example/feed/${title}`,
      site_url: index === 2 ? "https://other.example" : `https://site.example/${title}`,
    }));
  const feeds = buildFeeds(accountId, ["Alpha", "Beta", "Other", "Hidden"]);
  let tags: FeedTagDto[] = empty
    ? []
    : [
        { id: "a", account_id: accountId, name: "Web", feed_ids: ["Alpha", "Hidden"] },
        { id: "b", account_id: accountId, name: "Art", feed_ids: ["Beta", "Other"] },
      ];
  let reject = true;
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_accounts":
        return createSampleAccounts().map((account) => ({ ...account, kind }));
      case "list_feeds":
        return feedTitlesByAccount?.[args.accountId]
          ? buildFeeds(args.accountId, feedTitlesByAccount[args.accountId])
          : feeds;
      case "list_folders":
        return ["f1", "f2"].map((id, sort_order) => ({ id, account_id: accountId, name: "Comic", sort_order }));
      case "list_feed_tags":
        return loadTags ? loadTags() : tags;
      case "create_feed_tag": {
        const tag = { id: "new", account_id: accountId, name: args.name, feed_ids: [] };
        tags = [...tags, tag];
        return createWait ? createWait.then(() => tag) : tag;
      }
      case "rename_feed_tag":
        tags = tags.map((tag) => (tag.id === args.tagId ? { ...tag, name: args.name } : tag));
        return tags.find((tag) => tag.id === args.tagId);
      case "delete_feed_tag":
        tags = tags.filter((tag) => tag.id !== args.tagId);
        return null;
      case "update_feed_folder":
        return null;
      case "add_feed_tag_links":
      case "remove_feed_tag_links": {
        const isAdd = cmd === "add_feed_tag_links";
        if (isAdd && reject) {
          reject = false;
          throw { type: "UserVisible", message: "test failure" };
        }
        const { tagIds, feedIds } = parseWithSchema(addFeedTagLinksArgs, args);
        tags = tags.map((tag) => {
          if (!tagIds.includes(tag.id)) return tag;
          const next = isAdd
            ? [...new Set([...tag.feed_ids, ...feedIds])]
            : tag.feed_ids.filter((id) => !feedIds.includes(id));
          return { ...tag, feed_ids: next };
        });
        return null;
      }
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  useSubscriptionReviewStore.getState().keep(accountId, "Beta");
  const { queryClient, wrapper } = createQueryWrapper({ includeToastHost: true });
  const { unmount } = render(<SubscriptionsIndexPage />, { wrapper });
  return { calls: recorder.calls, queryClient, unmount };
}

async function selectTagFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "絞り込み" }));
  const filters = within(await screen.findByRole("dialog"));
  await user.click(filters.getByRole("combobox", { name: "フォルダ" }));
  await user.click(await screen.findByRole("option", { name: "Comic · Alpha" }));
  await user.click(filters.getByRole("combobox", { name: "ホスト名" }));
  expect(screen.queryByRole("option", { name: "relay.example" })).toBeNull();
  await user.click(await screen.findByRole("option", { name: "site.example" }));
  await user.click(filters.getByRole("checkbox", { name: "Web" }));
  return filters;
}

async function openRowLabels(user: ReturnType<typeof userEvent.setup>, title = "Alpha") {
  const row = await screen.findByRole("button", { name: new RegExp(`^${title}`) });
  row.focus();
  await user.keyboard("{Shift>}{F10}{/Shift}");
  const labels = await screen.findByRole("menuitem", { name: "フィードタグ" });
  labels.focus();
  await user.keyboard("{ArrowRight}");
  await user.click(await screen.findByRole("menuitem", { name: "フィードタグを編集…" }));
  return row;
}

async function openRowFolderSubmenu(user: ReturnType<typeof userEvent.setup>, title = "Alpha") {
  const row = await screen.findByRole("button", { name: new RegExp(`^${title}`) });
  row.focus();
  await user.keyboard("{Shift>}{F10}{/Shift}");
  const folder = await screen.findByRole("menuitem", { name: "フォルダ" });
  folder.focus();
  await user.keyboard("{ArrowRight}");
  return screen.findAllByRole("menuitemradio");
}

async function openBulkLabels(user: ReturnType<typeof userEvent.setup>, ...titles: string[]) {
  const start = screen.queryByRole("button", { name: "一括選択" });
  if (start) {
    await waitFor(() => expect(start).toBeEnabled());
    await user.click(start);
  }
  for (const title of titles) {
    await user.click(await screen.findByRole("checkbox", { name: `${title} を選択` }));
  }
  const trigger = screen.getByRole("button", { name: "フィードタグを付ける" });
  await user.click(trigger);
  return trigger;
}

describe("Labels", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
    useSubscriptionReviewStore.setState({ kept: new Map() });
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      subscriptionsWorkspace: { kind: "index", accountId: "acc-1" },
    });
  });

  it.each([
    ["local", false],
    ["FreshRss", true],
  ])("only suggests sync in both label editors for FreshRSS (%s)", async (kind, sync) => {
    const user = userEvent.setup();
    setup(kind);
    await openRowLabels(user);
    const single = await screen.findByRole("dialog", { name: "「Alpha」のフィードタグ" });
    const description = sync ? /設定でフィードタグの同期を有効/ : "このアカウントの購読に付けるフィードタグです。";
    expect(single).toHaveAccessibleDescription(description);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(single).not.toBeInTheDocument());
    await openBulkLabels(user, "Alpha");
    expect(await screen.findByRole("dialog", { name: "フィードタグをまとめて編集" })).toHaveAccessibleDescription(
      description,
    );
  });

  it("filters rows by tag overview selection, including untagged and all", async () => {
    const user = userEvent.setup();
    setup("local", () => [
      { id: "a", account_id: "acc-1", name: "Web", feed_ids: ["Alpha"] },
      { id: "b", account_id: "acc-1", name: "Art", feed_ids: ["Beta"] },
    ]);
    const web = await screen.findByRole("button", { name: "Web（1件）" });
    expect(screen.getByRole("button", { name: "すべての購読（4件）" })).toBeVisible();
    expect(screen.getByRole("button", { name: "フィードタグなし（2件）" })).toBeVisible();
    await user.click(web);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Beta/ })).not.toBeInTheDocument());
    expect(await screen.findByRole("button", { name: /^Alpha/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "フィードタグなし（2件）" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Alpha/ })).not.toBeInTheDocument());
    expect(await screen.findByRole("button", { name: /^Other/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "すべての購読（4件）" }));
    expect(await screen.findByRole("button", { name: /^Alpha/ })).toBeVisible();
  });

  it("shows untagged overview when no tags exist and no tag buttons", async () => {
    setup("local", () => []);
    expect(await screen.findByRole("button", { name: "すべての購読（4件）" })).toBeVisible();
    expect(screen.getByRole("button", { name: "フィードタグなし（4件）" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Web（" })).not.toBeInTheDocument();
  });

  it("stacks the wrapping summary filters above a single-line scrolling tag overview rail", async () => {
    const user = userEvent.setup();
    setup();
    const overview = await screen.findByRole("navigation", { name: "フィードタグ別" });
    const summaryGroup = screen.getByRole("group", { name: "購読の絞り込み" });
    const rail = screen.getByTestId("subscriptions-filter-rail");
    const tagRail = screen.getByTestId("subscriptions-tag-overview-rail");

    expect(rail).toHaveClass("flex-col", "min-w-0", "max-w-full");
    expect(rail.children).toHaveLength(2);
    expect(rail.children[0]).toBe(summaryGroup);
    expect(rail.children[1]).toContainElement(tagRail);
    expect(summaryGroup).toHaveClass("flex-wrap", "min-w-0", "max-w-full");
    expect(tagRail).toHaveClass("overflow-x-auto", "min-w-0", "max-w-full", "scroll-px-9");
    expect(tagRail).toContainElement(overview);
    expect(overview).toHaveClass("flex-nowrap", "shrink-0");

    const all = within(overview).getByRole("button", { name: "すべての購読（4件）" });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveClass("shrink-0", "whitespace-nowrap");
    expect(all.querySelector("[data-label-chip]")).toHaveTextContent("4");

    const art = within(overview).getByRole("button", { name: "Art（2件）" });
    art.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(art).toHaveAttribute("aria-pressed", "true"));
    expect(all).toHaveAttribute("aria-pressed", "false");
    all.focus();
    await user.keyboard(" ");
    await waitFor(() => expect(all).toHaveAttribute("aria-pressed", "true"));
  });

  it("omits the tag rail when the tag list is unavailable", async () => {
    setup("local", () => {
      throw new Error("tags unavailable");
    });
    const header = screen.getByTestId("subscriptions-list-pane-header");
    expect(
      await within(header).findByText("フィードタグを読み込めませんでした。フォルダやホスト名で絞り込めます。"),
    ).toBeVisible();

    const rail = screen.getByTestId("subscriptions-filter-rail");
    expect(within(rail).queryByRole("navigation", { name: "フィードタグ別" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("subscriptions-tag-overview-rail")).not.toBeInTheDocument();
    expect(rail.children).toHaveLength(1);
    expect(rail.children[0]).toBe(within(rail).getByRole("group", { name: "購読の絞り込み" }));
  });

  it("shows tag rail scroll controls only on overflowing edges and scrolls by page on click", async () => {
    const user = userEvent.setup();
    setup();
    const tagRail = await screen.findByTestId("subscriptions-tag-overview-rail");
    expect(screen.queryByTestId("subscriptions-tag-rail-scroll-start")).not.toBeInTheDocument();
    expect(screen.queryByTestId("subscriptions-tag-rail-scroll-end")).not.toBeInTheDocument();

    Object.defineProperty(tagRail, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(tagRail, "scrollWidth", { configurable: true, value: 600 });
    const scrollBy = vi.fn();
    Object.defineProperty(tagRail, "scrollBy", { configurable: true, value: scrollBy });
    fireEvent.scroll(tagRail);

    const scrollEnd = await screen.findByTestId("subscriptions-tag-rail-scroll-end");
    expect(screen.queryByTestId("subscriptions-tag-rail-scroll-start")).not.toBeInTheDocument();
    expect(scrollEnd).toHaveAttribute("aria-hidden", "true");
    expect(scrollEnd).toHaveAttribute("tabindex", "-1");
    expect(scrollEnd.closest("[data-testid='subscriptions-tag-overview-rail']")).toBeNull();

    await user.click(scrollEnd);
    expect(scrollBy).toHaveBeenCalledWith({ left: 160, behavior: "smooth" });

    tagRail.scrollLeft = 400;
    fireEvent.scroll(tagRail);
    const scrollStart = await screen.findByTestId("subscriptions-tag-rail-scroll-start");
    expect(screen.queryByTestId("subscriptions-tag-rail-scroll-end")).not.toBeInTheDocument();
    scrollBy.mockClear();
    await user.click(scrollStart);
    expect(scrollBy).toHaveBeenCalledWith({ left: -160, behavior: "smooth" });
  });

  it("uses instant tag rail scrolling when reduced motion is preferred", async () => {
    const user = userEvent.setup();
    setup();
    const tagRail = await screen.findByTestId("subscriptions-tag-overview-rail");
    const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));
    try {
      Object.defineProperty(tagRail, "clientWidth", { configurable: true, value: 200 });
      Object.defineProperty(tagRail, "scrollWidth", { configurable: true, value: 600 });
      const scrollBy = vi.fn();
      Object.defineProperty(tagRail, "scrollBy", { configurable: true, value: scrollBy });
      fireEvent.scroll(tagRail);

      await user.click(await screen.findByTestId("subscriptions-tag-rail-scroll-end"));
      expect(scrollBy).toHaveBeenCalledWith({ left: 160, behavior: "auto" });
    } finally {
      matchMedia.mockRestore();
    }
  });

  it("keeps focus on the chip when a tag rail scroll control is clicked", async () => {
    const user = userEvent.setup();
    setup();
    const tagRail = await screen.findByTestId("subscriptions-tag-overview-rail");
    Object.defineProperty(tagRail, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(tagRail, "scrollWidth", { configurable: true, value: 600 });
    Object.defineProperty(tagRail, "scrollBy", { configurable: true, value: vi.fn() });
    fireEvent.scroll(tagRail);
    const all = screen.getByRole("button", { name: "すべての購読（4件）" });
    all.focus();
    await user.click(await screen.findByTestId("subscriptions-tag-rail-scroll-end"));
    expect(all).toHaveFocus();
  });

  it("scrolls only the tag rail horizontally to reveal the selected tag", async () => {
    const user = userEvent.setup();
    setup();
    const tagRail = await screen.findByTestId("subscriptions-tag-overview-rail");
    const scrollIntoView = vi.fn();
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    try {
      let railRight = 200;
      Object.defineProperty(tagRail, "clientWidth", { configurable: true, value: 200 });
      Object.defineProperty(tagRail, "scrollWidth", { configurable: true, value: 600 });
      Object.defineProperty(tagRail, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
          left: 0,
          right: railRight,
          top: 100,
          bottom: 136,
          width: railRight,
          height: 36,
          x: 0,
          y: 100,
          toJSON: () => ({}),
        }),
      });
      const web = await screen.findByRole("button", { name: "Web（2件）" });
      Object.defineProperty(web, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
          left: 250,
          right: 320,
          top: 100,
          bottom: 132,
          width: 70,
          height: 32,
          x: 250,
          y: 100,
          toJSON: () => ({}),
        }),
      });
      tagRail.scrollLeft = 0;
      await user.click(web);
      await waitFor(() => expect(tagRail.scrollLeft).toBe(156));
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(tagRail.scrollTop).toBe(0);

      railRight = 150;
      act(() => flushTestResizeObservers());
      await waitFor(() => expect(tagRail.scrollLeft).toBe(362));
    } finally {
      if (descriptor) Object.defineProperty(Element.prototype, "scrollIntoView", descriptor);
      else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("reveals the focused tag chip instead of the selected tag when the rail resizes", async () => {
    const user = userEvent.setup();
    setup();
    const tagRail = await screen.findByTestId("subscriptions-tag-overview-rail");
    let railRight = 200;
    Object.defineProperty(tagRail, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(tagRail, "scrollWidth", { configurable: true, value: 600 });
    Object.defineProperty(tagRail, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 0,
        right: railRight,
        top: 100,
        bottom: 136,
        width: railRight,
        height: 36,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      }),
    });
    const web = await screen.findByRole("button", { name: "Web（2件）" });
    const art = screen.getByRole("button", { name: "Art（2件）" });
    Object.defineProperty(web, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 250,
        right: 320,
        top: 100,
        bottom: 132,
        width: 70,
        height: 32,
        x: 250,
        y: 100,
        toJSON: () => ({}),
      }),
    });
    Object.defineProperty(art, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 50,
        right: 120,
        top: 100,
        bottom: 132,
        width: 70,
        height: 32,
        x: 50,
        y: 100,
        toJSON: () => ({}),
      }),
    });
    tagRail.scrollLeft = 0;
    await user.click(web);
    await waitFor(() => expect(tagRail.scrollLeft).toBe(156));

    art.focus();
    railRight = 150;
    act(() => flushTestResizeObservers());
    await waitFor(() => expect(tagRail.scrollLeft).toBe(162));
  });

  it("clamps selected tag scrolling when the chip is wider than the rail safe area", async () => {
    const user = userEvent.setup();
    setup();
    const tagRail = await screen.findByTestId("subscriptions-tag-overview-rail");
    Object.defineProperty(tagRail, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(tagRail, "scrollWidth", { configurable: true, value: 600 });
    Object.defineProperty(tagRail, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 0,
        right: 200,
        top: 100,
        bottom: 136,
        width: 200,
        height: 36,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      }),
    });
    const web = await screen.findByRole("button", { name: "Web（2件）" });
    Object.defineProperty(web, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 10,
        right: 310,
        top: 100,
        bottom: 132,
        width: 300,
        height: 32,
        x: 10,
        y: 100,
        toJSON: () => ({}),
      }),
    });
    tagRail.scrollLeft = 100;
    await user.click(web);
    await waitFor(() => expect(tagRail.scrollLeft).toBe(74));
  });

  it("updates overview counts when switching accounts", async () => {
    let current: FeedTagDto[] = [{ id: "a", account_id: "acc-1", name: "Web", feed_ids: ["Alpha", "Hidden"] }];
    setup("local", () => current, { feedTitlesByAccount: { "acc-2": ["Gamma", "Delta"] } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Web（2件）" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Beta/ })).not.toBeInTheDocument());
    current = [{ id: "b", account_id: "acc-2", name: "Web2", feed_ids: ["Gamma", "Delta"] }];
    act(() =>
      useUiStore.setState({
        selectedAccountId: "acc-2",
        subscriptionsWorkspace: { kind: "index", accountId: "acc-2" },
      }),
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Web2（2件）" })).toBeVisible());
    expect(screen.queryByRole("button", { name: "Web（2件）" })).not.toBeInTheDocument();
    // acc-1 selection is cleared: All is pressed again, with acc-2's feed count.
    expect(screen.getByRole("button", { name: "すべての購読（2件）" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Web2（2件）" }));
    expect(await screen.findByRole("button", { name: /^Gamma/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Alpha/ })).not.toBeInTheDocument();
  });

  it("keeps the filter trigger beside the search field within the header width", async () => {
    setup();
    const filterButton = await screen.findByRole("button", { name: "絞り込み" });
    const searchRow = filterButton.parentElement;
    expect(searchRow).not.toBeNull();
    expect(searchRow).toHaveClass("min-w-0", "flex-wrap");
    expect(searchRow).toContainElement(screen.getByRole("searchbox", { name: "購読を検索" }));
    const header = screen.getByTestId("subscriptions-list-pane-header");
    expect(header.contains(searchRow)).toBe(true);
  });

  it("opens label settings from a feed’s label editor", async () => {
    const user = userEvent.setup();
    setup();
    await openRowLabels(user);
    const editor = within(await screen.findByRole("dialog", { name: "「Alpha」のフィードタグ" }));
    await user.click(editor.getByRole("button", { name: "設定でフィードタグを管理" }));
    expect(useUiStore.getState()).toMatchObject({ settingsOpen: true, settingsCategory: "labels" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("opens the single-feed editor by keyboard and restores focus without changing workspace", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    const row = await openRowLabels(user);
    expect(await screen.findByRole("dialog")).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(row).toHaveFocus());
    expect(useUiStore.getState().subscriptionsWorkspace).not.toBeNull();
    await openRowLabels(user);
    const dialog = within(await screen.findByRole("dialog", { name: "「Alpha」のフィードタグ" }));
    expect(dialog.getByRole("checkbox", { name: "Web" })).toBeChecked();
    expect(dialog.getByRole("checkbox", { name: "Art" })).not.toBeChecked();
    expect(dialog.queryByText(/件を選択中/)).not.toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: /^0件/ })).not.toBeInTheDocument();
    expect(calls.some(({ cmd }) => cmd === "add_feed_tag_links")).toBe(false);
  });

  it("removes a tag immediately without dismissing the editor when its filter hides the row", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    const filters = await selectTagFilters(user);
    await user.click(filters.getByRole("button", { name: "絞り込む" }));
    const row = await openRowLabels(user);
    const dialog = within(await screen.findByRole("dialog", { name: "「Alpha」のフィードタグ" }));
    const choice = dialog.getByRole("checkbox", { name: "Web" });
    await user.click(dialog.getByText("Web"));
    await waitFor(() => expect(choice).not.toBeChecked());
    expect(row).not.toBeInTheDocument();
    expect(calls).toContainEqual({
      cmd: "remove_feed_tag_links",
      args: { accountId: "acc-1", feedIds: ["Alpha"], tagIds: ["a"] },
    });
    await user.click(dialog.getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "全購読" })).toHaveFocus());
  });

  it("offers tag editing from normal row context menus without changing selection or intercepting bulk selection", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    const alpha = await screen.findByRole("button", { name: /^Alpha/ });
    const beta = screen.getByRole("button", { name: /^Beta/ });
    await user.click(alpha);
    fireEvent.contextMenu(beta, { clientX: 80, clientY: 30 });
    fireEvent.click(beta, { ctrlKey: true });
    const labels = await screen.findByRole("menuitem", { name: "フィードタグ" });
    labels.focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitem", { name: "フィードタグを編集…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "「Beta」のフィードタグ" }));
    await user.click(dialog.getByRole("checkbox", { name: "Art" }));
    await waitFor(() => expect(dialog.getByRole("checkbox", { name: "Art" })).not.toBeChecked());
    expect(calls).toContainEqual({
      cmd: "remove_feed_tag_links",
      args: { accountId: "acc-1", feedIds: ["Beta"], tagIds: ["b"] },
    });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(beta).toHaveFocus());
    expect(alpha).toHaveAttribute("aria-pressed", "true");

    await user.keyboard("{Shift>}{F10}{/Shift}");
    const labelsAgain = await screen.findByRole("menuitem", { name: "フィードタグ" });
    labelsAgain.focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitem", { name: "フィードタグを編集…" }));
    expect(await screen.findByRole("dialog", { name: "「Beta」のフィードタグ" })).toBeVisible();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "一括選択" }));
    expect(screen.getByRole("button", { name: /^Beta/ })).toBe(beta);
    expect(fireEvent.contextMenu(beta, { clientX: 80, clientY: 30 })).toBe(true);
    expect(screen.queryByRole("menuitem", { name: "フィードタグ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "フィードタグを編集…" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Beta を選択" })).toBeInTheDocument();
  });

  it("renders row tags as up to two chips and reads each tag name once", async () => {
    setup("local", () => [
      { id: "web", account_id: "acc-1", name: "Web", feed_ids: ["Alpha"] },
      { id: "art", account_id: "acc-1", name: "Art", feed_ids: ["Alpha"] },
      { id: "design", account_id: "acc-1", name: "Design", feed_ids: ["Alpha"] },
      { id: "solo", account_id: "acc-1", name: "Solo", feed_ids: ["Other"] },
      {
        id: "long",
        account_id: "acc-1",
        name: "LongUnbrokenSubscriptionTagNameForNarrowLayout",
        feed_ids: ["Hidden"],
      },
      { id: "dev", account_id: "acc-1", name: "開発", feed_ids: ["Hidden"] },
    ]);

    const alpha = await screen.findByRole("button", {
      name: /^Alpha フィードタグ: Web, Art, Design/,
    });
    expect(alpha).not.toHaveAccessibleName(/\+1/);
    expect(alpha).not.toHaveAccessibleName(/残り1件|1 more/);
    expect(alpha).not.toHaveAccessibleName(/Web.*Web/);
    expect(alpha).not.toHaveAccessibleName(/Art.*Art/);
    expect(alpha).not.toHaveAccessibleName(/Design.*Design/);
    const alphaTags = await within(alpha).findByTestId("subscription-row-tags");
    expect(alphaTags.querySelectorAll(".group\\/tag-chip")).toHaveLength(2);
    expect(within(alphaTags).getByTitle("Web")).toHaveTextContent("Web");
    expect(within(alphaTags).getByTitle("Art")).toHaveTextContent("Art");
    expect(within(alphaTags).queryByTitle("Design")).not.toBeInTheDocument();
    const more = within(alphaTags).getByTitle("Web, Art, Design");
    expect(more).toHaveTextContent("+1");
    expect(alphaTags.querySelector('[aria-hidden="true"]')).toContainElement(more);
    expect(within(alphaTags).getByText("フィードタグ: Web, Art, Design")).toBeInTheDocument();

    const beta = screen.getByRole("button", { name: /^Beta/ });
    expect(within(beta).getByTestId("subscription-row-tags-placeholder")).toBeInTheDocument();
    expect(within(beta).queryByTestId("subscription-row-tags")).not.toBeInTheDocument();

    const other = screen.getByRole("button", { name: /^Other/ });
    const otherTags = within(other).getByTestId("subscription-row-tags");
    expect(otherTags.querySelectorAll(".group\\/tag-chip")).toHaveLength(1);
    expect(within(otherTags).getByTitle("Solo")).toHaveTextContent("Solo");
    expect(within(otherTags).queryByText(/^\+/)).not.toBeInTheDocument();

    const hidden = screen.getByRole("button", { name: /^Hidden/ });
    const hiddenTags = within(hidden).getByTestId("subscription-row-tags");
    const longChip = within(hiddenTags).getByTitle("LongUnbrokenSubscriptionTagNameForNarrowLayout");
    expect(longChip).toHaveTextContent("LongUnbrokenSubscriptionTagNameForNarrowLayout");
    expect(longChip.querySelector(".truncate")).toHaveAttribute("dir", "auto");
    expect(within(hiddenTags).getByTitle("開発")).toHaveTextContent("開発");
  });

  it("keeps row selection, tag-edit menus and bulk selection working from tag chips", async () => {
    const user = userEvent.setup();
    setup("local", () => [
      { id: "web", account_id: "acc-1", name: "Web", feed_ids: ["Alpha"] },
      { id: "art", account_id: "acc-1", name: "Art", feed_ids: ["Alpha"] },
      { id: "design", account_id: "acc-1", name: "Design", feed_ids: ["Alpha"] },
      { id: "solo", account_id: "acc-1", name: "Solo", feed_ids: ["Beta"] },
    ]);

    const alpha = await screen.findByRole("button", { name: /^Alpha/ });
    const beta = screen.getByRole("button", { name: /^Beta/ });
    expect(alpha).toHaveAttribute("aria-pressed", "true");

    await user.click(within(beta).getByTitle("Solo"));
    expect(beta).toHaveAttribute("aria-pressed", "true");
    expect(alpha).toHaveAttribute("aria-pressed", "false");

    const alphaMore = within(await within(alpha).findByTestId("subscription-row-tags")).getByTitle("Web, Art, Design");
    fireEvent.contextMenu(alphaMore, { clientX: 48, clientY: 24 });
    const labels = await screen.findByRole("menuitem", { name: "フィードタグ" });
    labels.focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitem", { name: "フィードタグを編集…" }));
    expect(await screen.findByRole("dialog", { name: "「Alpha」のフィードタグ" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    alpha.focus();
    await user.keyboard("{Shift>}{F10}{/Shift}");
    expect(await screen.findByRole("menuitem", { name: "フィードタグ" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "フィードタグ" })).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "一括選択" }));
    expect(screen.getByRole("checkbox", { name: "Alpha を選択" })).toBeInTheDocument();
    expect(fireEvent.contextMenu(alpha, { clientX: 48, clientY: 24 })).toBe(true);
    expect(screen.queryByRole("menuitem", { name: "フィードタグ" })).not.toBeInTheDocument();
  });

  it("toggles a feed tag from the row context menu without opening a dialog or changing selection", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    const alpha = await screen.findByRole("button", { name: /^Alpha/ });
    await user.click(alpha);
    alpha.focus();
    await user.keyboard("{Shift>}{F10}{/Shift}");
    const labels = await screen.findByRole("menuitem", { name: "フィードタグ" });
    labels.focus();
    await user.keyboard("{ArrowRight}");
    const web = await screen.findByRole("menuitemcheckbox", { name: "Web" });
    await user.click(web);
    await waitFor(() => expect(web).not.toBeChecked());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls).toContainEqual({
      cmd: "remove_feed_tag_links",
      args: { accountId: "acc-1", feedIds: ["Alpha"], tagIds: ["a"] },
    });
    expect(alpha).toHaveAttribute("aria-pressed", "true");
  });

  it("moves a feed to another folder from the row folder submenu and closes the menu", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    const items = await openRowFolderSubmenu(user);
    expect(items.map((item) => item.textContent)).toEqual(["フォルダなし", "Comic (f1)", "Comic (f2)"]);
    expect(items[1]).toHaveAttribute("aria-checked", "true");
    expect(items[2]).toHaveAttribute("aria-checked", "false");
    await user.click(items[2]);
    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "update_feed_folder",
        args: { feedId: "Alpha", folderId: "f2" },
      });
    });
    await waitFor(() => expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument());
  });

  it("moves a feed to no folder from the row folder submenu and closes the menu", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    const items = await openRowFolderSubmenu(user);
    await user.click(items[0]);
    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "update_feed_folder",
        args: { feedId: "Alpha", folderId: null },
      });
    });
    await waitFor(() => expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument());
  });

  it("creates the first tag and retries only the failed attachment using the returned ID", async () => {
    const user = userEvent.setup();
    const { calls } = setup("local", undefined, { empty: true });
    await openBulkLabels(user, "Alpha");
    const bulk = within(await screen.findByRole("dialog"));
    expect(bulk.queryByRole("button", { name: /^0件/ })).not.toBeInTheDocument();
    await user.click(bulk.getByRole("button", { name: "閉じる" }));
    await user.click(screen.getAllByRole("button", { name: "一括選択を終了" })[0]);
    await openRowLabels(user);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/フィードタグはまだありません/)).toBeVisible();
    await user.type(dialog.getByRole("textbox", { name: "新しいフィードタグ名" }), "Books");
    await user.click(dialog.getByRole("button", { name: "作成して付ける" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("「Books」は作成しました");
    expect(dialog.getByRole("checkbox", { name: "Books" })).not.toBeChecked();
    await user.click(dialog.getByRole("button", { name: "フィードタグを付け直す" }));
    await waitFor(() => expect(dialog.getByRole("checkbox", { name: "Books" })).toBeChecked());
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    expect(calls.filter(({ cmd }) => cmd === "create_feed_tag")).toEqual([
      { cmd: "create_feed_tag", args: { accountId: "acc-1", name: "Books" } },
    ]);
    expect(calls.filter(({ cmd }) => cmd === "add_feed_tag_links").map(({ args }) => args)).toEqual(
      Array(2).fill({ accountId: "acc-1", feedIds: ["Alpha"], tagIds: ["new"] }),
    );
  });

  it("does not treat stale empty data as a confirmed account with no tags", async () => {
    const user = userEvent.setup();
    let loadFails = false;
    const { queryClient } = setup("local", () => {
      if (loadFails) throw { type: "UserVisible", message: "offline" };
      return [];
    });
    await openRowLabels(user);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/フィードタグはまだありません/)).toBeVisible();
    loadFails = true;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.feedTags.byAccount("acc-1") });
    });
    const retry = await dialog.findByRole("button", { name: "フィードタグを再読み込み" });
    expect(dialog.queryByRole("textbox")).not.toBeInTheDocument();
    expect(dialog.queryByText(/フィードタグはまだありません/)).not.toBeInTheDocument();
    loadFails = false;
    await user.click(retry);
    expect(await dialog.findByRole("textbox")).toBeVisible();
  });

  it("never attaches a newly created tag after switching away and back to the source account", async () => {
    const user = userEvent.setup();
    const create = createDeferred<void>();
    const { calls, queryClient } = setup("local", undefined, { empty: true, createWait: create.promise });
    await openRowLabels(user);
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox", { name: "新しいフィードタグ名" }), "Books");
    await user.click(dialog.getByRole("button", { name: "作成して付ける" }));
    expect(dialog.getByRole("status")).toHaveTextContent("更新中");
    expect(calls.some(({ cmd }) => cmd === "create_feed_tag")).toBe(true);
    act(() => useUiStore.setState({ subscriptionsWorkspace: { kind: "index", accountId: "acc-2" } }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    act(() => useUiStore.setState({ subscriptionsWorkspace: { kind: "index", accountId: "acc-1" } }));
    await screen.findByRole("button", { name: /^Alpha/ });
    await act(async () => create.resolve());
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.some(({ cmd }) => cmd === "add_feed_tag_links")).toBe(false);
  });

  it("renames and deletes tag identities only from the bulk manager", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    await openBulkLabels(user, "Alpha");
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "「Web」の名前を変更" }));
    const name = dialog.getByRole("textbox");
    await user.clear(name);
    await user.type(name, "Tech");
    await user.click(dialog.getByRole("button", { name: "保存" }));
    await user.click(await dialog.findByRole("button", { name: "「Tech」を削除" }));
    expect(calls.some(({ cmd }) => cmd === "delete_feed_tag")).toBe(false);
    const confirm = within(await screen.findByRole("dialog", { name: "「Tech」を削除" }));
    expect(confirm.getByText(/2件の購読から外します/)).toBeVisible();
    await user.click(confirm.getByRole("button", { name: "削除" }));
    await waitFor(() => expect(dialog.queryByRole("checkbox", { name: "Tech" })).toBeNull());
    expect(calls).toContainEqual({ cmd: "delete_feed_tag", args: { accountId: "acc-1", tagId: "a" } });
  });

  it("intersects OR labels, hostname, folder ID and search", async () => {
    const user = userEvent.setup();
    setup("FreshRss");
    const filters = await selectTagFilters(user);
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(/フィードタグは、選択したうちいずれか/);
    await user.click(filters.getByRole("checkbox", { name: "Art" }));
    await user.click(filters.getByRole("button", { name: "絞り込む" }));
    expect(screen.getAllByRole("button", { name: /^(Alpha|Beta)/ })).toHaveLength(2);
    const input = screen.getByRole("searchbox");
    await user.type(input, "Beta");
    expect(screen.getAllByRole("button", { name: /^(Alpha|Beta)/ })).toHaveLength(1);
  });

  it("filters hosts by typed text and selects with Enter without submitting the dialog", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = within(await screen.findByRole("dialog"));
    const host = dialog.getByRole("combobox", { name: "ホスト名" });
    await user.click(host);
    await user.type(host, "OTHER");
    expect(screen.getByRole("option", { name: "other.example" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "site.example" })).not.toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(host).toHaveValue("other.example");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "絞り込む" }));
    expect(screen.getAllByRole("button", { name: /^(Alpha|Beta|Other|Hidden)/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^Other/ })).toBeVisible();
  });

  it("shows a no-match state and Escape closes only the suggestion list", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = within(await screen.findByRole("dialog"));
    const host = dialog.getByRole("combobox", { name: "ホスト名" });
    await user.click(host);
    await user.type(host, "no-such-host");
    expect(screen.getByText("一致するホスト名はありません。")).toBeVisible();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(host).toHaveValue("");
  });

  it("moves to all hosts with ArrowDown selection and then back via the all option", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = within(await screen.findByRole("dialog"));
    const host = dialog.getByRole("combobox", { name: "ホスト名" });
    await user.click(host);
    await user.keyboard("{ArrowDown}{Enter}");
    expect(host).toHaveValue("other.example");
    await user.click(host);
    await user.click(screen.getByRole("option", { name: "すべて" }));
    expect(host).toHaveValue("");
    await user.click(dialog.getByRole("button", { name: "絞り込む" }));
    expect(screen.getAllByRole("button", { name: /^(Alpha|Beta|Other|Hidden)/ })).toHaveLength(4);
  });

  it("keeps the host query and highlight when clicking the open field", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = within(await screen.findByRole("dialog"));
    const host = dialog.getByRole("combobox", { name: "ホスト名" });
    await user.click(host);
    await user.type(host, "example");
    await user.keyboard("{ArrowDown}");
    const active = screen.getByRole("option", { name: "site.example" });
    expect(host).toHaveAttribute("aria-activedescendant", active.id);
    await user.click(host);
    expect(host).toHaveValue("example");
    expect(host).toHaveAttribute("aria-activedescendant", active.id);
    expect(screen.getByRole("option", { name: "site.example" })).toBe(active);
    expect(screen.queryByRole("option", { name: "すべて" })).not.toBeInTheDocument();
  });

  it("keeps an existing host selection when reopening the field and pressing Enter", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = within(await screen.findByRole("dialog"));
    const host = dialog.getByRole("combobox", { name: "ホスト名" });
    await user.click(host);
    await user.click(screen.getByRole("option", { name: "site.example" }));
    expect(host).toHaveValue("site.example");
    await user.click(host);
    const selected = screen.getByRole("option", { name: "site.example" });
    expect(host).toHaveAttribute("aria-activedescendant", selected.id);
    await user.keyboard("{Enter}");
    expect(host).toHaveValue("site.example");
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    await user.click(dialog.getByRole("button", { name: "絞り込む" }));
    expect(screen.queryByRole("button", { name: /^Other/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Alpha/ })).toBeVisible();
  });

  it("ignores IME candidate keys in the host combobox", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = within(await screen.findByRole("dialog"));
    const host = dialog.getByRole("combobox", { name: "ホスト名" });
    await user.click(host);
    await user.type(host, "example");
    const active = screen.getByRole("option", { name: "other.example" });
    expect(host).toHaveAttribute("aria-activedescendant", active.id);

    fireEvent.keyDown(host, { key: "ArrowDown", isComposing: true });
    expect(host).toHaveAttribute("aria-activedescendant", active.id);
    fireEvent.keyDown(host, { key: "Enter", isComposing: true });
    expect(host).toHaveValue("example");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(host, { key: "Enter", keyCode: 229 });
    expect(host).toHaveValue("example");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(host, { key: "Escape", isComposing: true });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(host, { key: "Escape", keyCode: 229 });
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.keyDown(host, { key: "ArrowDown" });
    expect(host).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "site.example" }).id);
    fireEvent.keyDown(host, { key: "Enter" });
    expect(host).toHaveValue("site.example");
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
  });

  it("scrolls the highlighted host option into view on keyboard navigation and filtering", async () => {
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      const user = userEvent.setup();
      setup();
      await user.click(screen.getByRole("button", { name: "絞り込み" }));
      const dialog = within(await screen.findByRole("dialog"));
      const host = dialog.getByRole("combobox", { name: "ホスト名" });
      await user.click(host);
      scrollIntoView.mockClear();

      await user.keyboard("{ArrowDown}");
      const other = screen.getByRole("option", { name: "other.example" });
      await waitFor(() => expect(scrollIntoView.mock.contexts.at(-1)).toBe(other));
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest" });

      scrollIntoView.mockClear();
      await user.type(host, "site");
      const site = screen.getByRole("option", { name: "site.example" });
      await waitFor(() => expect(scrollIntoView.mock.contexts.at(-1)).toBe(site));
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("portals host suggestions outside the dialog so they are not clipped", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = screen.getByRole("dialog");
    const host = within(dialog).getByRole("combobox", { name: "ホスト名" });
    await user.click(host);
    const listbox = screen.getByRole("listbox");
    expect(dialog).not.toContainElement(listbox);
    expect(listbox.closest('[data-slot="dialog-content"]')).toBeNull();
    expect(listbox.closest('[aria-hidden="true"],[inert]')).toBeNull();
    expect(listbox.parentElement).toHaveStyle({ position: "fixed" });
    expect(listbox).toHaveClass("max-h-[min(16rem,var(--available-height))]");
  });

  it("filters to feeds with no feed tag, exclusively with tag checkboxes", async () => {
    const user = userEvent.setup();
    setup("local", () => [{ id: "a", account_id: "acc-1", name: "Web", feed_ids: ["Alpha"] }]);
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    const dialog = within(await screen.findByRole("dialog"));
    const untagged = dialog.getByRole("checkbox", { name: "フィードタグなし" });
    await user.click(untagged);
    expect(untagged).toBeChecked();
    await user.click(dialog.getByRole("checkbox", { name: "Web" }));
    expect(untagged).not.toBeChecked();
    await user.click(untagged);
    await user.click(dialog.getByRole("button", { name: "絞り込む" }));
    expect(screen.getAllByRole("button", { name: /^(Alpha|Beta|Other|Hidden)/ })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /^Alpha/ })).not.toBeInTheDocument();
    const conditions = screen.getByRole("group", { name: "適用中の条件" });
    expect(within(conditions).getByText("フィードタグなし")).toBeVisible();
    expect(within(conditions).getByRole("button", { name: "条件を解除" })).toBeVisible();
  });

  it("adds to the checked subscriptions without clearing other assignments or the selection", async () => {
    const user = userEvent.setup();
    const { calls, queryClient } = setup("FreshRss");
    expect(screen.queryByRole("button", { name: "フィードタグを付ける" })).not.toBeInTheDocument();
    const trigger = await openBulkLabels(user, "Alpha", "Other");
    const editor = within(await screen.findByRole("dialog"));
    const web = editor.getByRole("checkbox", { name: "Web" });
    expect(web).toHaveAccessibleDescription("一部に設定済み（1/2）");
    await user.click(web);
    const add = editor.getByRole("button", { name: "1件に追加" });
    await user.click(add);
    expect(await editor.findByRole("alert")).toBeVisible();
    await user.click(add);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.filter(({ cmd }) => cmd === "add_feed_tag_links").map(({ args }) => args)).toEqual(
      Array(2).fill({ accountId: "acc-1", feedIds: ["Other"], tagIds: ["a"] }),
    );
    expect(queryClient.getQueryData<FeedTagDto[]>(queryKeys.feedTags.byAccount("acc-1"))).toEqual([
      expect.objectContaining({ id: "a", feed_ids: ["Alpha", "Hidden", "Other"] }),
      expect.objectContaining({ id: "b", feed_ids: ["Beta", "Other"] }),
    ]);
    expect(screen.getByRole("checkbox", { name: "Alpha を選択" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Other を選択" })).toBeChecked();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("restores the folder, host and tags only for their account after switching away and reopening", async () => {
    const user = userEvent.setup();
    const { unmount } = setup();
    await screen.findByRole("button", { name: /^Alpha/ });
    const filters = await selectTagFilters(user);
    await user.click(filters.getByRole("button", { name: "絞り込む" }));

    act(() => useUiStore.getState().openSubscriptionsIndex(undefined, { accountId: "acc-2", summaryFilter: "all" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^(Alpha|Beta|Other|Hidden)/ })).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    unmount();
    act(() => useUiStore.getState().openSubscriptionsIndex());
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const conditions = await screen.findByRole("group", { name: "適用中の条件" });
    expect(await within(conditions).findByText("Comic · Alpha")).toBeVisible();
    expect(await within(conditions).findByText("site.example")).toBeVisible();
    expect(await within(conditions).findByText("Web")).toBeVisible();
    expect(screen.getByRole("button", { name: "絞り込み 3件" })).toBeVisible();
    expect(screen.getAllByRole("button", { name: /^(Alpha|Beta|Other|Hidden)/ })).toHaveLength(1);
  });

  it("suspends only the tag filter and editing until tag data is available, including cached data", async () => {
    useUiStore.setState({
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-1",
          activeSummaryFilter: "all",
          selectedFeedId: "Alpha",
          expandedGroups: {},
          listScrollTop: { scrollTop: 0, layoutGeneration: "", viewportHeight: window.innerHeight },
          tagFilters: { folder: "subscription-list:1-folder:f1", host: "site.example", tagIds: ["a"] },
        },
      },
    });
    const user = userEvent.setup();
    const { queryClient } = setup("local", () => {
      throw { type: "UserVisible", message: "offline" };
    });
    const retry = await screen.findByRole("button", { name: "フィードタグを再読み込み" });
    expect(await screen.findByRole("button", { name: /Beta/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "一括選択" }));
    await user.click(screen.getByRole("checkbox", { name: "Alpha を選択" }));
    const bulk = screen.getByRole("button", { name: "フィードタグを付ける" });
    expect(screen.getByText(/フィードタグ以外の条件で表示しています/)).toBeVisible();
    expect(within(screen.getByRole("group", { name: "適用中の条件" })).getByText("site.example")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^(Other|Hidden)/ })).toBeNull();
    expect(bulk).toBeDisabled();
    expect(screen.queryByRole("button", { name: "フィードタグを編集" })).toBeNull();

    const queryKey = queryKeys.feedTags.byAccount("acc-1");
    act(() => {
      queryClient.setQueryData(queryKey, [{ id: "a", account_id: "acc-1", name: "Web", feed_ids: ["Alpha"] }]);
    });
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(screen.queryByText(/フィードタグ以外の条件で表示しています/)).toBeNull();
    await act(async () => {
      await queryClient.refetchQueries({ queryKey });
    });
    expect(await screen.findByRole("button", { name: "フィードタグを再読み込み" })).toBeVisible();
    expect(screen.getByText(/前回取得したフィードタグを使用中/)).toBeVisible();
    expect(within(screen.getByRole("group", { name: "適用中の条件" })).getByText("Web")).toBeVisible();
    expect(screen.getByRole("button", { name: /^Alpha/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Beta/ })).toBeNull();
    expect(bulk).toBeEnabled();
  });

  it("removes a label only from the checked rows, and never from a collapsed unchecked group", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    await user.click(await screen.findByTestId("subscriptions-folder-row-f2"));
    const bulk = await openBulkLabels(user, "Alpha");
    const edit = within(await screen.findByRole("dialog"));
    await user.click(edit.getByRole("checkbox", { name: "Web" }));
    await user.click(edit.getByRole("button", { name: "1件から外す" }));
    await waitFor(() => expect(bulk).toHaveFocus());
    expect(calls).toContainEqual({
      cmd: "remove_feed_tag_links",
      args: { accountId: "acc-1", tagIds: ["a"], feedIds: ["Alpha"] },
    });
    expect(screen.getByRole("checkbox", { name: "Alpha を選択" })).toBeChecked();
  });

  it("clears only the detail conditions and keeps the search text and subscription status", async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole("button", { name: /^Alpha/ });
    const summaryGroup = screen.getByRole("group", { name: "購読の絞り込み" });
    const staleFilter = within(summaryGroup).getByRole("button", { name: /^90日以上未更新/ });
    await user.click(staleFilter);
    const search = screen.getByRole("searchbox", { name: "購読を検索" });
    await user.type(search, "Alpha");
    const filters = await selectTagFilters(user);
    await user.click(filters.getByRole("button", { name: "絞り込む" }));

    expect(screen.getByRole("button", { name: "絞り込み 3件" })).toBeVisible();
    const conditions = screen.getByRole("group", { name: "適用中の条件" });
    expect(within(conditions).getByText("Comic · Alpha")).toBeVisible();
    expect(within(conditions).getByText("site.example")).toBeVisible();
    expect(within(conditions).getByText("Web")).toBeVisible();

    await user.click(within(conditions).getByRole("button", { name: "条件を解除" }));

    expect(screen.queryByRole("group", { name: "適用中の条件" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "絞り込み" })).toBeVisible();
    expect(search).toHaveValue("Alpha");
    expect(within(summaryGroup).getByRole("button", { name: /^90日以上未更新/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("discards draft conditions on cancel and restores applied conditions when reopening", async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole("button", { name: /^Alpha/ });
    await user.click(screen.getByRole("button", { name: "絞り込み" }));
    let dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("combobox", { name: "フォルダ" }));
    await user.click(await screen.findByRole("option", { name: "Comic · Alpha" }));
    await user.click(dialog.getByRole("button", { name: "絞り込む" }));

    expect(within(screen.getByRole("group", { name: "適用中の条件" })).getByText("Comic · Alpha")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "絞り込み 1件" }));
    dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("combobox", { name: "フォルダ" })).toHaveTextContent("Comic · Alpha");
    await user.click(dialog.getByRole("checkbox", { name: "Web" }));
    await user.click(dialog.getByRole("button", { name: "キャンセル" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const conditions = screen.getByRole("group", { name: "適用中の条件" });
    expect(within(conditions).getByText("Comic · Alpha")).toBeVisible();
    expect(within(conditions).queryByText("Web")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "絞り込み 1件" }));
    dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("combobox", { name: "フォルダ" })).toHaveTextContent("Comic · Alpha");
    expect(dialog.getByRole("checkbox", { name: "Web" })).not.toBeChecked();
  });
});
