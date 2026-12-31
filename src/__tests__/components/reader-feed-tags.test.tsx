import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { ArticleList } from "@/components/reader/article-list";
import { useArticleCommands } from "@/components/reader/hooks/article/use-article-commands";
import { useArticleListSources } from "@/components/reader/hooks/article-list/use-article-list-sources";
import { SidebarFeedTags } from "@/components/reader/reader-feed-tags";
import { executeAction } from "@/lib/actions";
import i18n from "@/lib/i18n";
import { keyboardEvents } from "@/lib/keyboard/keyboard-shortcuts";
import { queryKeys } from "@/lib/query/query-invalidation";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const tag = { id: "work", account_id: "acc-1", name: "Work", feed_ids: ["feed-1"] };
const other = { ...tag, id: "design", name: "Design" };
const folder = { type: "folder", folderId: "inbox" } as const;
const article = { ...sampleArticles[0], title: "Selected post", is_read: false };

describe("reader labels", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFolder("inbox");
    useUiStore.getState().setViewMode("all");
  });

  it("shows loading when the same tagged query loses its data", async () => {
    const pending = createDeferred<(typeof article)[]>();
    let resetting = false;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "list_feeds") return [{ ...sampleFeeds[0], folder_id: "inbox" }];
      if (cmd === "list_feed_tagged_articles") return resetting ? pending.promise : [article];
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper();
    const params = {
      selection: { ...folder, feedTagIds: ["work"] },
      viewMode: "all" as const,
      retainedArticleIds: new Set<string>(),
      selectedAccountId: "acc-1",
    };
    const { result } = renderHook(() => useArticleListSources(params), { wrapper });
    await waitFor(() => expect(result.current.articles).toEqual([article]));
    resetting = true;
    const reset = queryClient.resetQueries({ queryKey: queryKeys.feedTagged.root });
    await waitFor(() => expect(result.current.isLoadingArticles).toBe(true));
    pending.resolve([]);
    await reset;
    await waitFor(() => expect(result.current.articles).toEqual([]));
  });

  it.each(["unread", "starred"] as const)(
    "retains the confirmed %s change outside the tagged all page",
    async (mode) => {
      const older = { ...article, is_starred: true };
      const newer = { ...article, id: "newer", is_read: true, is_starred: false };
      let changed = false;
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_feed_tags") return [tag];
        if (cmd === "list_feeds") return [{ ...sampleFeeds[0], folder_id: "inbox" }];
        if (cmd === "list_feed_tagged_articles") return args.mode === "all" ? [newer] : changed ? [] : [older];
        if (cmd === "mark_article_read" || cmd === "toggle_article_star") changed = true;
        return undefined;
      });
      const { wrapper, queryClient } = createQueryWrapper();
      const selection = { ...folder, feedTagIds: ["work"] };
      useUiStore.setState({ selection, viewMode: mode });
      const { result } = renderHook(
        () => {
          const retainedArticleIds = useUiStore((state) => state.retainedArticleIds);
          const source = useArticleListSources({
            selection,
            viewMode: mode,
            retainedArticleIds,
            selectedAccountId: "acc-1",
          });
          return { source, commands: useArticleCommands(source.articles?.[0] ?? null) };
        },
        { wrapper },
      );
      await waitFor(() => expect(result.current.source.articles).toEqual([older]));
      act(() => {
        if (mode === "unread") result.current.commands.setRead(true);
        else result.current.commands.setStarred(false);
      });
      await waitFor(() => expect(changed && queryClient.isMutating() === 0).toBe(true));
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: queryKeys.feedTagged.root });
      });
      await waitFor(() =>
        expect(result.current.source.articles).toEqual([
          { ...older, is_read: mode === "unread", is_starred: mode !== "starred" },
        ]),
      );
      const scope = { kind: "folder" as const, folderId: "inbox", accountId: "acc-1", tagIds: ["work"] };
      expect(queryClient.getQueryData(queryKeys.feedTagged.list(scope, "all"))).toMatchObject({ pages: [[newer]] });
    },
  );

  it("restores a single sidebar label and clears it when switching folder or account", () => {
    const store = useUiStore.getState;
    store().selectFeedTag("acc-1", "work");
    const previous = store().selection;
    const index = store().selectionHistory.index;
    store().retainArticle("read");
    store().selectFolderFromCurrentContext("inbox");
    expect(store().selection).toEqual(folder);
    expect(store().retainedArticleIds.size).toBe(0);
    store().restoreSelectionFromHistory(index);
    expect(store().selection).toEqual(previous);
    const key = resolveReaderSourcePlan(previous, "all", "acc-1").sourceKey;
    expect(key).not.toEqual(resolveReaderSourcePlan(previous, "all", "acc-2").sourceKey);
    store().selectAccount("acc-2");
    store().selectFeedTag("acc-1", "work");
    expect(store().selection).toEqual({ type: "all" });
    expect(store().selectionHistory.entries).toHaveLength(1);
  });

  it("keeps the sidebar label scope during a failed refresh and exposes recovery after deletion", async () => {
    let tags: (typeof tag)[] | null = [tag, other];
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_feed_tags") {
        if (!tags) throw new Error("Label refresh failed");
        return tags;
      }
      if (cmd === "list_feeds") return [{ ...sampleFeeds[0], folder_id: "inbox" }];
      if (cmd === "list_feed_tagged_articles") return [article];
      if (cmd === "count_feed_tagged_unread_articles") return 1;
      if (cmd === "search_feed_tagged_articles") return [{ ...article, title: "Tagged match" }];
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper, queryClient } = createQueryWrapper();
    render(
      <>
        <SidebarFeedTags accountId="acc-1" density="normal" />
        <ArticleList />
      </>,
      { wrapper },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Work" }));
    expect(await screen.findByText("Selected post")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Work", current: true })).toHaveAccessibleDescription("1 unread"),
    );
    const scope = { kind: "account" as const, accountId: "acc-1", tagIds: ["work"] };
    tags = null;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.feedTags.root });
    });
    expect(await screen.findByRole("button", { name: "Reload feed tags" })).toBeVisible();
    expect(screen.getByText("Selected post")).toBeVisible();
    expect(screen.getByText("Using previously loaded feed tags.")).toBeVisible();
    act(() => window.dispatchEvent(new CustomEvent(keyboardEvents.markAllRead)));
    fireEvent.click(screen.getByRole("button", { name: "Search articles" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search articles" }), { target: { value: "tagged" } });
    expect(await screen.findByText("Tagged match")).toBeVisible();
    expect(recorder.calls).toContainEqual({
      cmd: "search_feed_tagged_articles",
      args: expect.objectContaining({ scope, mode: "unread", query: "tagged" }),
    });
    tags = [other];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.feedTags.root });
    });
    expect(await screen.findByText("This feed tag could not be found.")).toBeVisible();
    expect(screen.queryByText("Tagged match")).toBeNull();
    expect(
      recorder.calls.some(
        ({ cmd }) => cmd === "search_articles" || cmd === "mark_folder_read" || cmd === "mark_feed_tag_read",
      ),
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Back to all subscriptions" }));
    expect(useUiStore.getState().selection).toEqual({ type: "all" });
  });

  it("confirms the full unread count and marks only the standalone feed tag from the list header", async () => {
    usePreferencesStore.setState({ prefs: { ask_before_mark_all: "true" }, loaded: true });
    useUiStore.getState().selectFeedTag(tag.account_id, tag.id);
    useUiStore.getState().setViewMode("unread");
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "list_feed_tagged_articles") return [article];
      if (cmd === "count_feed_tagged_unread_articles") return 37;
      if (cmd === "mark_feed_tag_read") return [article.id];
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<ArticleList />, { wrapper });

    const markAll = await screen.findByRole("button", { name: "Mark all as read" });
    await waitFor(() => expect(markAll).toBeEnabled());
    await userEvent.click(markAll);
    await waitFor(() =>
      expect(useUiStore.getState().confirmDialog.message).toBe("Mark 37 articles in this feed tag as read?"),
    );
    expect(recorder.calls.some(({ cmd }) => cmd === "mark_feed_tag_read")).toBe(false);
    act(() => useUiStore.getState().confirmDialog.onConfirm?.());
    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "mark_feed_tag_read",
        args: { accountId: tag.account_id, tagId: tag.id },
      }),
    );
  });

  it("shows the unavailable toast when the standalone feed tag unread count fails to load", async () => {
    useUiStore.getState().selectFeedTag(tag.account_id, tag.id);
    useUiStore.getState().setViewMode("unread");
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "list_feed_tagged_articles") return [article];
      if (cmd === "count_feed_tagged_unread_articles") throw new Error("count failed");
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<ArticleList />, { wrapper });

    const markAll = await screen.findByRole("button", { name: "Mark all as read" });
    await waitFor(() => expect(markAll).toBeDisabled());
    await waitFor(() =>
      expect(recorder.calls.some(({ cmd }) => cmd === "count_feed_tagged_unread_articles")).toBe(true),
    );
    act(() => executeAction("mark-all-read"));
    await waitFor(() =>
      expect(useUiStore.getState().toastMessage?.message).toBe(i18n.t("reader:mark_all_read_unavailable_in_view")),
    );
    expect(recorder.calls.some(({ cmd }) => cmd === "mark_feed_tag_read")).toBe(false);
  });

  it("keeps mark all as read disabled and quiet when the standalone feed tag has no unread articles", async () => {
    useUiStore.getState().selectFeedTag(tag.account_id, tag.id);
    useUiStore.getState().setViewMode("unread");
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "list_feed_tagged_articles") return [];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<ArticleList />, { wrapper });

    const markAll = await screen.findByRole("button", { name: "Mark all as read" });
    await waitFor(() =>
      expect(recorder.calls.some(({ cmd }) => cmd === "count_feed_tagged_unread_articles")).toBe(true),
    );
    await waitFor(() => expect(markAll).toBeDisabled());
    act(() => executeAction("mark-all-read"));
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(useUiStore.getState().confirmDialog.open).toBe(false);
    expect(recorder.calls.some(({ cmd }) => cmd === "mark_feed_tag_read")).toBe(false);
  });

  it("marks all articles of a feed tag as read from its context menu", async () => {
    usePreferencesStore.setState({ prefs: { ask_before_mark_all: "false" }, loaded: true });
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "count_feed_tagged_unread_articles") return 1;
      if (cmd === "mark_feed_tag_read") return ["article-1"];
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    const work = await screen.findByRole("button", { name: "Work" });
    fireEvent.contextMenu(work);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Mark all as read" }));
    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "mark_feed_tag_read",
        args: { accountId: "acc-1", tagId: "work" },
      }),
    );
  });

  it("opens subscription management for the right-clicked feed tag without changing reader selection", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [tag, other];
      if (cmd === "count_feed_tagged_unread_articles") return 1;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    const work = await screen.findByRole("button", { name: "Work" });
    const design = await screen.findByRole("button", { name: "Design" });
    await user.click(work);
    expect(useUiStore.getState().selection).toEqual({ type: "all", feedTagIds: ["work"] });

    fireEvent.contextMenu(design);
    expect(await screen.findByRole("menuitem", { name: "Manage subscriptions…" })).toBeVisible();
    await user.keyboard("{Escape}");
    design.focus();
    await user.keyboard("{Shift>}{F10}{/Shift}");
    await user.click(await screen.findByRole("menuitem", { name: "Manage subscriptions…" }));

    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "labels",
      settingsLabelsAccountId: "acc-1",
      settingsLabelsTagId: "design",
      selection: { type: "all", feedTagIds: ["work"] },
    });
  });

  it("opens the label menu with Shift+F10 and renames, then confirms deleting only the label", async () => {
    const user = userEvent.setup();
    let tags: (typeof tag)[] | null = [tag, other];
    const recorder = createTauriMockCallRecorder((cmd, args) => {
      if (cmd === "list_feed_tags") {
        if (!tags) throw new Error("Label refresh failed");
        return tags;
      }
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      if (cmd === "rename_feed_tag") {
        const renamed = { ...tag, name: String(args.name) };
        tags = [renamed, other];
        return renamed;
      }
      if (cmd === "delete_feed_tag") {
        tags = [other];
        return null;
      }
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper, queryClient } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    const work = await screen.findByRole("button", { name: "Work" });
    fireEvent.contextMenu(work);
    expect(await screen.findByRole("menuitem", { name: "Rename…" })).toBeVisible();
    fireEvent.click(work);
    expect(useUiStore.getState().selection).toEqual(folder);
    await user.keyboard("{Escape}");
    await user.click(work);
    work.focus();
    await user.keyboard("{Shift>}{F10}{/Shift}");
    await user.click(await screen.findByRole("menuitem", { name: "Rename…" }));
    const rename = within(await screen.findByRole("dialog"));
    const name = rename.getByRole("textbox");
    tags = null;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.feedTags.root });
    });
    await waitFor(() => expect(rename.getByRole("button", { name: "Save" })).toBeDisabled());
    expect(rename.getByRole("alert")).toBeVisible();
    tags = [tag, other];
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.feedTags.root });
    });
    await waitFor(() => expect(rename.getByRole("button", { name: "Save" })).toBeEnabled());
    await user.clear(name);
    await user.type(name, "Design");
    await user.click(rename.getByRole("button", { name: "Save" }));
    expect(await rename.findByText(/with this name already exists/)).toBeVisible();
    await user.clear(name);
    await user.type(name, "News");
    await user.click(rename.getByRole("button", { name: "Save" }));
    const updated = await screen.findByRole("button", { name: "News", current: true });
    fireEvent.contextMenu(updated);
    await user.click(await screen.findByRole("menuitem", { name: "Delete…" }));
    const remove = within(await screen.findByRole("dialog", { name: "Delete feed tag" }));
    expect(remove.getByText(/Subscriptions and articles/)).toBeVisible();
    expect(recorder.calls.some(({ cmd }) => cmd === "delete_feed_tag")).toBe(false);
    await user.click(remove.getByRole("button", { name: /Delete.*News/ }));
    await waitFor(() => expect(useUiStore.getState().selection).toEqual({ type: "all" }));
    expect(recorder.calls).toContainEqual({ cmd: "delete_feed_tag", args: { accountId: "acc-1", tagId: "work" } });
    expect(recorder.calls.some(({ cmd }) => cmd === "delete_feed" || cmd === "delete_article")).toBe(false);
  });

  it("removes the unread badge when the last subscription is detached despite a cached count", async () => {
    let current = tag;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [current];
      if (cmd === "count_feed_tagged_unread_articles") return 1;
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    const row = await screen.findByRole("button", { name: "Work" });
    await waitFor(() => expect(row).toHaveAccessibleDescription("1 unread"));
    current = { ...tag, feed_ids: [] };
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.feedTags.root });
    });
    await waitFor(() => expect(row).not.toHaveAccessibleDescription());
    expect(within(row).queryByText("1")).toBeNull();
  });

  it("opens subscriptions for the current account from the empty labels section", async () => {
    setupTauriMocks((cmd) => (cmd === "list_feed_tags" ? [] : undefined));
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    const labels = within(await screen.findByRole("region", { name: "Feed tags" }));
    expect(await labels.findByText("No feed tags yet")).toBeVisible();
    expect(labels.queryByRole("button", { name: "Manage feed tags in Settings" })).toBeNull();
    fireEvent.contextMenu(labels.getByRole("button", { name: "Feed tags" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Manage feed tags" }));
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "labels",
      settingsLabelsTagId: null,
    });
    fireEvent.click(labels.getByRole("button", { name: "Open subscriptions" }));
    expect(useUiStore.getState().subscriptionsWorkspace).toMatchObject({ kind: "index", accountId: "acc-1" });
  });

  it("opens feed tag management from the collapsed header menu via keyboard without toggling", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Work" });
    act(() => useUiStore.getState().setIsFeedTagsSectionOpen(false));
    const header = screen.getByRole("button", { name: "Feed tags" });
    expect(header).toHaveAttribute("aria-expanded", "false");

    fireEvent.contextMenu(header);
    expect(await screen.findByRole("menuitem", { name: "Manage feed tags" })).toBeVisible();
    expect(useUiStore.getState().isFeedTagsSectionOpen).toBe(false);
    await user.keyboard("{Escape}");

    header.focus();
    await user.keyboard("{Shift>}{F10}{/Shift}");
    expect(await screen.findByRole("menuitem", { name: "Manage feed tags" })).toBeVisible();
    expect(useUiStore.getState().isFeedTagsSectionOpen).toBe(false);
    await user.keyboard("{Escape}");

    fireEvent.keyDown(header, { key: "ContextMenu" });
    await user.click(await screen.findByRole("menuitem", { name: "Manage feed tags" }));
    expect(useUiStore.getState()).toMatchObject({ settingsOpen: true, settingsCategory: "labels" });
    expect(useUiStore.getState().isFeedTagsSectionOpen).toBe(false);
  });

  it("collapses and expands the section from its header toggle and keeps the state in the store", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Work" });
    const toggle = screen.getByRole("button", { name: "Feed tags" });
    const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(toggle.parentElement).toHaveClass("px-3", "pt-3", "pb-0.5");
    expect(toggle.parentElement?.children).toHaveLength(1);
    expect(panel?.querySelector(".motion-disclosure-body > div")).toHaveClass("px-3");
    expect(screen.getByText("Work")).toHaveClass("min-w-0", "flex-1", "truncate");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("data-state", "open");
    fireEvent.click(toggle);
    expect(useUiStore.getState().isFeedTagsSectionOpen).toBe(false);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("data-state", "closed");
    expect(panel).toHaveAttribute("inert");
    fireEvent.click(toggle);
    expect(useUiStore.getState().isFeedTagsSectionOpen).toBe(true);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("data-state", "open");
    expect(panel).not.toHaveAttribute("inert");
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(useUiStore.getState().isFeedTagsSectionOpen).toBe(false);
    await userEvent.keyboard(" ");
    expect(useUiStore.getState().isFeedTagsSectionOpen).toBe(true);
  });

  it("opens an account from the sidebar and keeps all-mode searches tagged across folders", async () => {
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_feed_tags") return [tag];
      if (cmd === "list_feed_tagged_articles" || cmd === "list_folder_articles") return [];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      if (cmd === "search_feed_tagged_articles") return [article];
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(
      <>
        <SidebarFeedTags accountId="acc-1" density="normal" />
        <ArticleList />
      </>,
      { wrapper },
    );
    const sidebar = within(await screen.findByRole("region", { name: "Feed tags" }));
    fireEvent.click(await sidebar.findByRole("button", { name: "Work" }));
    expect(useUiStore.getState()).toMatchObject({
      selection: { type: "all", feedTagIds: ["work"] },
      viewMode: "unread",
    });
    expect(screen.queryByRole("region", { name: /any feed tag/i })).not.toBeInTheDocument();
    act(() => useUiStore.getState().setViewMode("starred"));
    fireEvent.click(sidebar.getByRole("button", { name: "Work" }));
    expect(useUiStore.getState().viewMode).toBe("starred");
    act(() => useUiStore.getState().setViewMode("all"));
    fireEvent.click(screen.getByRole("button", { name: "Search articles" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search articles" }), { target: { value: "post" } });
    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "search_feed_tagged_articles",
        args: expect.objectContaining({
          mode: "all",
          scope: { kind: "account", accountId: "acc-1", tagIds: ["work"] },
        }),
      }),
    );
    expect(await screen.findByText("Selected post")).toBeInTheDocument();
    expect(recorder.calls.some(({ cmd }) => cmd === "search_articles")).toBe(false);
  });
});
