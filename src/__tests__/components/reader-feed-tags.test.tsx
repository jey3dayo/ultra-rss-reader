import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it } from "vitest";
import { ArticleList } from "@/components/reader/article-list";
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

  it("keeps folder search and count tagged, blocks global mark-all, and never broadens a deleted tag", async () => {
    let tags = [tag, other];
    const recorder = createTauriMockCallRecorder((cmd) => {
      switch (cmd) {
        case "list_feed_tags":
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
