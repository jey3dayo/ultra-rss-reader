import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { countFeedTaggedUnreadArticlesArgs } from "@/api/schemas";
import { useSidebarTagItems } from "@/components/reader/hooks/sidebar/use-sidebar-tag-items";
import { SidebarFeedTags } from "@/components/reader/reader-feed-tags";
import { Sidebar } from "@/components/reader/sidebar";
import { queryKeys } from "@/lib/query/query-invalidation";
import { parseWithSchema } from "@/schemas/parse";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

const fullTag = { id: "full", name: "Full", color: null };
const emptyTag = { id: "empty", name: "Empty", color: null };
const feedTag = { id: "linked", account_id: "acc-1", name: "Linked", feed_ids: ["feed-1"] };
const emptyFeedTag = { id: "unlinked", account_id: "acc-1", name: "Unlinked", feed_ids: [] };

function countScope(args: Record<string, unknown>) {
  return parseWithSchema(countFeedTaggedUnreadArticlesArgs, args).scope;
}

function setupSidebarArticleTagMocks({
  tags = [fullTag, emptyTag],
  counts,
}: {
  tags?: (typeof fullTag)[];
  counts: () => unknown;
}) {
  setupTauriMocks((cmd) => {
    switch (cmd) {
      case "list_accounts":
        return sampleAccounts;
      case "list_feeds":
      case "list_folders":
      case "list_account_articles":
      case "list_feed_tags":
        return [];
      case "list_tags":
        return tags;
      case "get_tag_article_counts":
        return counts();
      default:
        return undefined;
    }
  });
}

describe("hide empty article tags", () => {
  it("hides zero-count tags only when enabled and counts are loaded", () => {
    const { result: loaded } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "all" },
        hideEmpty: true,
      }),
    );
    expect(loaded.current.map((item) => item.id)).toEqual(["full"]);

    const { result: unloaded } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: undefined,
        selection: { type: "all" },
        hideEmpty: true,
      }),
    );
    expect(unloaded.current.map((item) => item.id)).toEqual(["full", "empty"]);

    const { result: off } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "all" },
        hideEmpty: false,
      }),
    );
    expect(off.current.map((item) => item.id)).toEqual(["full", "empty"]);
  });

  it("keeps the selected zero-count tag, then hides it after navigation", () => {
    const { result: selected } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "tag", tagId: "empty" },
        hideEmpty: true,
      }),
    );
    expect(selected.current.map((item) => item.id)).toEqual(["full", "empty"]);

    const { result: navigated } = renderHook(() =>
      useSidebarTagItems({
        tags: [fullTag, emptyTag],
        tagArticleCounts: { full: 2, empty: 0 },
        selection: { type: "all" },
        hideEmpty: true,
      }),
    );
    expect(navigated.current.map((item) => item.id)).toEqual(["full"]);
  });
});

describe("hide empty article tags in sidebar", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().selectAccount("acc-1");
    usePreferencesStore.setState({ prefs: { hide_empty_article_tags: "true" }, loaded: true });
  });

  it("keeps zero-count article tags visible when a cached count refetch fails", async () => {
    let failing = false;
    setupSidebarArticleTagMocks({
      counts: () => {
        if (failing) throw new Error("Article count refresh failed");
        return { full: 2, empty: 0 };
      },
    });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<Sidebar />, { wrapper });

    expect(await screen.findByRole("button", { name: /Full/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Empty/ })).not.toBeInTheDocument());

    failing = true;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tagArticleCounts.byAccount("acc-1") });
    });

    await waitFor(() => expect(screen.getByRole("button", { name: /Empty/ })).toBeInTheDocument());
  });

  it("keeps zero-count article tags hidden while cached counts are refetching", async () => {
    const pending = createDeferred<Record<string, number>>();
    let calls = 0;
    setupSidebarArticleTagMocks({
      counts: () => {
        calls += 1;
        return calls === 1 ? { full: 2, empty: 0 } : pending.promise;
      },
    });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<Sidebar />, { wrapper });

    expect(await screen.findByRole("button", { name: /Full/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Empty/ })).not.toBeInTheDocument());

    let invalidation: Promise<void> | undefined;
    act(() => {
      invalidation = queryClient.invalidateQueries({ queryKey: queryKeys.tagArticleCounts.byAccount("acc-1") });
    });
    await waitFor(() => expect(calls).toBe(2));
    expect(screen.queryByRole("button", { name: /Empty/ })).not.toBeInTheDocument();

    pending.resolve({ full: 2, empty: 0 });
    await act(async () => {
      await invalidation;
    });
    expect(screen.queryByRole("button", { name: /Empty/ })).not.toBeInTheDocument();
  });

  it("does not show the no-tags empty label when all article tags are hidden by the filter", async () => {
    setupSidebarArticleTagMocks({ counts: () => ({ full: 0, empty: 0 }) });
    const { wrapper } = createQueryWrapper();
    render(<Sidebar />, { wrapper });

    await waitFor(() => expect(screen.queryByRole("button", { name: /Full/ })).not.toBeInTheDocument());
    expect(screen.queryByText("No tags.")).not.toBeInTheDocument();
  });

  it("shows the no-tags empty label when there are no article tags", async () => {
    setupSidebarArticleTagMocks({ tags: [], counts: () => ({}) });
    const { wrapper } = createQueryWrapper();
    render(<Sidebar />, { wrapper });

    expect(await screen.findByText("No tags.")).toBeInTheDocument();
  });
});

describe("hide empty feed tags", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().selectAccount("acc-1");
    usePreferencesStore.setState({ prefs: {}, loaded: true });
  });

  it("hides unlinked feed tags when enabled, keeping the selected one until navigation", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag, emptyFeedTag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Linked" });
    expect(screen.queryByRole("button", { name: "Unlinked" })).toBeInTheDocument();

    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());

    act(() => useUiStore.getState().selectFeedTag("acc-1", "unlinked"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Unlinked" })).toBeInTheDocument());

    act(() => useUiStore.getState().selectAll());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());
  });

  it("keeps unlinked feed tags visible on fetch failure while enabled", async () => {
    let failing = false;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") {
        if (failing) throw new Error("Label refresh failed");
        return [feedTag, emptyFeedTag];
      }
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Linked" });
    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());
    failing = true;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.feedTags.byAccount("acc-1") });
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Unlinked" })).toBeInTheDocument());
  });

  it("shows unlinked feed tags when the preference is off", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag, emptyFeedTag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await screen.findByRole("button", { name: "Linked" });
    expect(screen.getByRole("button", { name: "Unlinked" })).toBeInTheDocument();
  });

  it("keeps an open rename dialog and its draft when the row becomes hidden", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag, emptyFeedTag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });

    fireEvent.contextMenu(await screen.findByRole("button", { name: "Unlinked" }));
    await user.click(await screen.findByRole("menuitem", { name: "Rename…" }));
    const dialog = within(await screen.findByRole("dialog"));
    const name = dialog.getByRole("textbox");
    await user.type(name, " draft");

    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());

    expect(within(screen.getByRole("dialog")).getByRole("textbox")).toHaveValue("Unlinked draft");
  });
});

describe("hide zero-unread feed tags in unread view", () => {
  const secondTag = { id: "second", account_id: "acc-1", name: "Second", feed_ids: ["feed-2"] };

  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().setViewMode("unread");
    usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true });
  });

  it("hides zero-unread linked tags, shows unread tags, and reacts to setting and count changes", async () => {
    const counts: Record<string, number> = { linked: 0, second: 2 };
    setupTauriMocks((cmd, args) => {
      if (cmd === "list_feed_tags") return [feedTag, secondTag];
      if (cmd === "count_feed_tagged_unread_articles") {
        const scope = countScope(args);
        return scope.kind === "account" ? (counts[scope.tagIds[0]] ?? 0) : 0;
      }
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });

    expect(await screen.findByRole("button", { name: "Second" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Second" })).toHaveAccessibleDescription("2 unread"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument());

    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "false" }, loaded: true }));
    expect(await screen.findByRole("button", { name: "Linked" })).toBeInTheDocument();

    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument());

    counts.linked = 3;
    counts.second = 0;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.feedTagged.root });
    });
    expect(await screen.findByRole("button", { name: "Linked" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Linked" })).toHaveAccessibleDescription("3 unread"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Second" })).not.toBeInTheDocument());
  });

  it("shows zero-unread linked tags when the preference is off", async () => {
    usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "false" }, loaded: true });
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag, emptyFeedTag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });

    expect(await screen.findByRole("button", { name: "Linked" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Unlinked" })).toBeInTheDocument());
  });

  it("keeps tags visible while counts are loading, then hides them when the count resolves to zero", async () => {
    const pending = createDeferred<number>();
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag];
      if (cmd === "count_feed_tagged_unread_articles") return pending.promise;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });

    expect(await screen.findByRole("button", { name: "Linked" })).toBeInTheDocument();
    pending.resolve(0);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument());
  });

  it("keeps zero-unread tags visible on count failure and keeps cached-zero hidden while refetching", async () => {
    let failing = false;
    let calls = 0;
    let pending: ReturnType<typeof createDeferred<number>> | undefined;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag];
      if (cmd === "count_feed_tagged_unread_articles") {
        calls += 1;
        if (failing) throw new Error("Unread count refresh failed");
        if (calls === 1) return 0;
        return pending?.promise;
      }
      return undefined;
    });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await waitFor(() => expect(calls).toBe(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument());

    pending = createDeferred<number>();
    let invalidation: Promise<void> | undefined;
    act(() => {
      invalidation = queryClient.invalidateQueries({ queryKey: queryKeys.feedTagged.root });
    });
    await waitFor(() => expect(calls).toBe(2));
    expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument();
    pending.resolve(0);
    await act(async () => {
      await invalidation;
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument());

    pending = undefined;
    failing = true;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.feedTagged.root });
    });
    expect(await screen.findByRole("button", { name: "Linked" })).toBeInTheDocument();
  });

  it("keeps the selected zero-unread tag visible until selection changes", async () => {
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "list_feed_tags") return [feedTag, secondTag];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      return undefined;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });
    await waitFor(() =>
      expect(recorder.calls.filter(({ cmd }) => cmd === "count_feed_tagged_unread_articles")).toHaveLength(2),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument());

    act(() => useUiStore.getState().selectFeedTag("acc-1", "linked"));
    expect(await screen.findByRole("button", { name: "Linked", current: true })).toBeInTheDocument();

    act(() => useUiStore.getState().selectAll());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Linked" })).not.toBeInTheDocument());
  });

  it.each(["all", "starred"] as const)(
    "keeps linked zero-unread tags accessible in %s view while unlinked tags stay hidden",
    async (viewMode) => {
      useUiStore.getState().setViewMode(viewMode);
      setupTauriMocks((cmd) => {
        if (cmd === "list_feed_tags") return [feedTag, emptyFeedTag];
        if (cmd === "count_feed_tagged_unread_articles") return 0;
        return undefined;
      });
      const { wrapper } = createQueryWrapper();
      render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });

      expect(await screen.findByRole("button", { name: "Linked" })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("button", { name: "Unlinked" })).not.toBeInTheDocument());
    },
  );

  it("uses the current account's account-scoped unread count in the sidebar when switching accounts", async () => {
    const recorder = createTauriMockCallRecorder((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_feeds":
        case "list_folders":
        case "list_tags":
          return [];
        case "list_feed_tags":
          return [
            {
              id: "shared",
              account_id: String(args.accountId),
              name: "Shared",
              feed_ids: [String(args.accountId) === "acc-1" ? "feed-1" : "feed-2"],
            },
          ];
        case "count_feed_tagged_unread_articles": {
          const scope = countScope(args);
          return scope.kind === "account" && scope.accountId === "acc-1" ? 0 : 5;
        }
        default:
          return undefined;
      }
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<Sidebar />, { wrapper });
    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "count_feed_tagged_unread_articles",
        args: { scope: { kind: "account", accountId: "acc-1", tagIds: ["shared"] } },
      }),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Shared" })).not.toBeInTheDocument());

    act(() => useUiStore.getState().selectAccount("acc-2"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Shared" })).toHaveAccessibleDescription("5 unread"));

    act(() => useUiStore.getState().setViewMode("all"));
    expect(screen.getByRole("button", { name: "Shared" })).toHaveAccessibleDescription("5 unread");
    act(() => useUiStore.getState().setViewMode("unread"));
    expect(screen.getByRole("button", { name: "Shared" })).toHaveAccessibleDescription("5 unread");

    const countCalls = recorder.calls.filter(({ cmd }) => cmd === "count_feed_tagged_unread_articles");
    expect(countCalls.map(({ args }) => countScope(args))).toContainEqual({
      kind: "account",
      accountId: "acc-2",
      tagIds: ["shared"],
    });
    expect(countCalls.every(({ args }) => countScope(args).kind === "account")).toBe(true);
  });
});

describe("manual tag order with hidden sidebar tags", () => {
  it("keeps feed tag manual order when a hidden tag is selected and shown again", async () => {
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().setViewMode("all");
    usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "true" }, loaded: true });
    setupTauriMocks((cmd) => {
      if (cmd === "list_feed_tags") {
        return [
          { id: "work", account_id: "acc-1", name: "Work", feed_ids: ["feed-1"] },
          { id: "hidden", account_id: "acc-1", name: "Hidden", feed_ids: [] },
          { id: "art", account_id: "acc-1", name: "Art", feed_ids: ["feed-2"] },
        ];
      }
      if (cmd === "count_feed_tagged_unread_articles") return 1;
      return undefined;
    });
    const { wrapper } = createQueryWrapper();
    render(<SidebarFeedTags accountId="acc-1" density="normal" />, { wrapper });

    const visibleOrder = () =>
      screen
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label"))
        .filter((name): name is string => name === "Work" || name === "Hidden" || name === "Art");
    await screen.findByRole("button", { name: "Work" });
    expect(visibleOrder()).toEqual(["Work", "Art"]);

    act(() => useUiStore.getState().selectFeedTag("acc-1", "hidden"));
    await waitFor(() => expect(visibleOrder()).toEqual(["Work", "Hidden", "Art"]));

    act(() => useUiStore.getState().selectAll());
    await waitFor(() => expect(visibleOrder()).toEqual(["Work", "Art"]));

    act(() => usePreferencesStore.setState({ prefs: { hide_empty_feed_tags: "false" }, loaded: true }));
    await waitFor(() => expect(visibleOrder()).toEqual(["Work", "Hidden", "Art"]));
  });

  it("keeps article tag manual order when a hidden tag is selected and shown again", () => {
    const { result } = renderHook(() =>
      useSidebarTagItems({
        tags: [
          { id: "work", name: "Work", color: null },
          { id: "hidden", name: "Hidden", color: null },
          { id: "art", name: "Art", color: null },
        ],
        tagArticleCounts: { work: 1, hidden: 0, art: 1 },
        selection: { type: "tag", tagId: "hidden" },
        hideEmpty: true,
      }),
    );
    expect(result.current.map((item) => item.id)).toEqual(["work", "hidden", "art"]);

    const { result: hiddenAgain } = renderHook(() =>
      useSidebarTagItems({
        tags: [
          { id: "work", name: "Work", color: null },
          { id: "hidden", name: "Hidden", color: null },
          { id: "art", name: "Art", color: null },
        ],
        tagArticleCounts: { work: 1, hidden: 0, art: 1 },
        selection: { type: "all" },
        hideEmpty: false,
      }),
    );
    expect(hiddenAgain.current.map((item) => item.id)).toEqual(["work", "hidden", "art"]);
  });
});
