import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it } from "vitest";
import { ArticleList } from "@/components/reader/article-list";
import { useArticleCommands } from "@/components/reader/hooks/article/use-article-commands";
import { useArticleListSources } from "@/components/reader/hooks/article-list/use-article-list-sources";
import { SidebarFeedTags } from "@/components/reader/reader-feed-tags";
import { keyboardEvents } from "@/lib/keyboard/keyboard-shortcuts";
import { queryKeys } from "@/lib/query/query-invalidation";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";
import { useUiStore } from "@/stores/ui-store";

const tag = { id: "work", account_id: "acc-1", name: "Work", feed_ids: ["feed-1"] };
const other = { ...tag, id: "design", name: "Design" };
const folder = { type: "folder", folderId: "inbox" } as const;
const article = { ...sampleArticles[0], title: "Selected post", is_read: false };

describe("reader subscription tags", () => {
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

  it("restores canonical filters from history, rejects stale controls and resets retention on scope changes", () => {
    const store = useUiStore.getState;
    const old = store().selection;
    store().setFeedTagFilter("acc-1", old, ["work", "design", "work"]);
    const combined = store().selection;
    expect(combined).toEqual({ ...folder, feedTagIds: ["design", "work"] });
    store().setFeedTagFilter("acc-1", combined, ["work", "design"]);
    const index = store().selectionHistory.index;
    expect(store().selectionHistory.entries.filter((entry) => entry.type === "folder")).toHaveLength(2);
    store().retainArticle("read");
    store().selectFeed("feed-2");
    store().setFeedTagFilter("acc-1", old, ["work"]);
    expect(store().selection).toEqual({ type: "feed", feedId: "feed-2" });
    expect(store().retainedArticleIds.size).toBe(0);
    store().restoreSelectionFromHistory(index);
    expect(store().selection).toEqual(combined);
    const key = resolveReaderSourcePlan(combined, "all", "acc-1").sourceKey;
    expect(key).not.toEqual(resolveReaderSourcePlan(combined, "all", "acc-2").sourceKey);
    expect(key).not.toEqual(
      resolveReaderSourcePlan({ ...folder, feedTagIds: ["design,work"] }, "all", "acc-1").sourceKey,
    );
    store().selectAccount("acc-2");
    store().selectFeedTag("acc-1", "work");
    expect(store().selection).toEqual({ type: "all" });
    expect(store().selectionHistory.entries).toHaveLength(1);
  });

  it("keeps folder results scoped across a tag refetch failure and hides them after tag deletion", async () => {
    let tags: (typeof tag)[] | null = [tag, other];
    const recorder = createTauriMockCallRecorder((cmd) => {
      switch (cmd) {
        case "list_feed_tags":
          if (!tags) throw new Error("Tag refresh failed");
          return tags;
        case "list_feeds":
          return [{ ...sampleFeeds[0], folder_id: "inbox", unread_count: 5 }];
        case "list_folder_articles":
          return [];
        case "list_feed_tagged_articles":
          return [article];
        case "count_feed_tagged_unread_articles":
          return 1;
        case "search_feed_tagged_articles":
          return [{ ...article, title: "Tagged match" }];
        default:
          return undefined;
      }
    });
    setupTauriMocks(recorder.handler);
    const { wrapper, queryClient } = createQueryWrapper();
    render(<ArticleList />, { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Work" }));
    expect(await screen.findByText("Selected post")).toBeInTheDocument();
    expect(await screen.findByText("1 unread")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Clear the subscription tag filter/ })).toBeDisabled();
    tags = null;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.feedTags.root });
    });
    expect(await screen.findByRole("button", { name: "Reload subscription tags" })).toBeInTheDocument();
    expect(screen.getByText("Selected post")).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent(keyboardEvents.markAllRead));
    });
    fireEvent.click(screen.getByRole("button", { name: "Search articles" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search articles" }), { target: { value: "tagged" } });
    expect(await screen.findByText("Tagged match")).toBeInTheDocument();
    const scope = { kind: "folder", folderId: "inbox", accountId: "acc-1", tagIds: ["work"] };
    expect(recorder.calls).toEqual(
      expect.arrayContaining([
        { cmd: "count_feed_tagged_unread_articles", args: { scope } },
        { cmd: "list_feed_tagged_articles", args: expect.objectContaining({ scope, mode: "all" }) },
        { cmd: "search_feed_tagged_articles", args: expect.objectContaining({ scope, mode: "all", query: "tagged" }) },
      ]),
    );
    tags = [other];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.feedTags.root });
    });
    expect(await screen.findByText(/A selected subscription tag is unavailable/)).toBeInTheDocument();
    expect(screen.queryByText("Tagged match")).toBeNull();
    expect(recorder.calls.some(({ cmd }) => cmd === "search_articles" || cmd === "mark_folder_read")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(useUiStore.getState().selection).toEqual(folder);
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
    const sidebar = within(await screen.findByRole("region", { name: "Subscription tags" }));
    fireEvent.click(sidebar.getByRole("button", { name: "Work" }));
    expect(useUiStore.getState().selection).toEqual({ type: "all", feedTagIds: ["work"] });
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
