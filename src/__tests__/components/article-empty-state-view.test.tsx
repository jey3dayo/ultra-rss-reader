import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts, sampleArticles } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { AppLayout } from "@/components/app-layout";
import { AppShell } from "@/components/app-shell";
import { ArticleEmptyStateView } from "@/components/reader/article-empty-state-view";
import { ArticleList } from "@/components/reader/article-list";
import { ArticleView } from "@/components/reader/article-view";
import { useArticleViewSelection } from "@/components/reader/hooks/article/use-article-view-selection";
import { useArticleListController } from "@/components/reader/hooks/article-list/use-article-list-controller";
import * as search from "@/components/reader/hooks/article-list/use-article-list-search";
import * as sources from "@/components/reader/hooks/article-list/use-article-list-sources";
import { useCommandPaletteController } from "@/components/reader/hooks/command-palette/use-command-palette-controller";
import { readerPassiveCardClassName, readerPassiveCardPaddingClassName } from "@/components/reader/reader-passive-card";
import { Sidebar } from "@/components/reader/sidebar";
import { useReconcileReaderAccountSelection } from "@/hooks/use-accounts";
import { useBadge } from "@/hooks/use-badge";
import { queryKeys } from "@/lib/query/query-invalidation";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";
import * as tauriWindow from "@/lib/window/tauri-window";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

describe("first-run choices", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    usePreferencesStore.setState(usePreferencesStore.getInitialState());
    useUiStore.setState(useUiStore.getInitialState());
  });

  function setupEmptyAccounts() {
    const { wrapper, queryClient } = createQueryWrapper({
      queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
    });
    queryClient.setQueryData(queryKeys.accounts.root, []);
    return { wrapper, queryClient };
  }

  function mockArticleQueries(
    selectedAccountId: string | null,
    articleState: "ready" | "loading" | "error",
    searchState: "off" | "ready" | "loading" | "error",
    cached: boolean,
  ) {
    const showSearch = searchState !== "off";
    const articles = cached ? sampleArticles : [];
    const term = showSearch ? "rss" : "";
    vi.spyOn(sources, "useArticleListSources").mockReturnValue({
      sourcePlan: resolveReaderSourcePlan({ type: "all" }, "all", selectedAccountId),
      feeds: [],
      searchScopeMetadata: {
        folders: undefined,
        tags: undefined,
        articleTagsUnavailable: false,
        feedTags: undefined,
        feedTagsUnavailable: false,
        selectedTagMetadataPending: false,
      },
      articles,
      isLoadingArticles: articleState === "loading",
      isArticlesError: articleState === "error",
      articlesError: null,
      hasNextPage: false,
      isFetchingNextPage: false,
    });
    vi.spyOn(search, "useArticleListSearch").mockReturnValue({
      showSearch,
      searchQuery: term,
      searchInputRef: { current: null },
      trimmedDebouncedQuery: term,
      searchResults: showSearch ? articles : undefined,
      hasSettledEmptySearch: searchState === "ready" && articles.length === 0,
      isSearching: searchState === "loading",
      isSearchError: searchState === "error",
      searchError: null,
      openSearch: vi.fn(),
      handleToggleSearch: vi.fn(),
      handleCloseSearch: vi.fn(),
      setSearchQuery: vi.fn(),
    });
  }

  const layouts = [
    ["wide", "list", null, "setup"],
    ["wide", "list", "removed", "setup"],
    ["compact", "list", null, "first-run"],
    ["compact", "list", "removed", "first-run"],
    ["compact", "content", "removed", "setup"],
    ["mobile", "list", null, "setup"],
    ["mobile", "list", "removed", "first-run"],
    ["mobile", "content", "removed", "setup"],
  ] as const;
  const articleStates = ["ready", "loading", "error"] as const;
  const searchStates = ["off", "ready", "loading", "error"] as const;
  const cases = layouts.flatMap(([layoutMode, focusedPane, selectedAccountId, variant]) =>
    articleStates.flatMap((articleState) =>
      searchStates.flatMap((searchState) =>
        [false, true].map((cached) => ({
          layoutMode,
          focusedPane,
          selectedAccountId,
          variant,
          articleState,
          searchState,
          cached,
        })),
      ),
    ),
  );

  it.each(cases)(
    "prioritizes zero accounts in $layoutMode/$focusedPane id=$selectedAccountId articles=$articleState search=$searchState cached=$cached",
    ({ layoutMode, focusedPane, selectedAccountId, variant, articleState, searchState, cached }) => {
      const { wrapper } = setupEmptyAccounts();
      useUiStore.setState({
        ...useUiStore.getInitialState(),
        layoutMode,
        focusedPane,
        selectedAccountId,
        viewMode: "all",
      });
      mockArticleQueries(selectedAccountId, articleState, searchState, cached);
      const { result } = renderHook(useArticleListController, { wrapper });
      expect(result.current.bodyProps).toMatchObject({
        emptyStateVariant: variant,
        emptyMessage: "New articles from sites you follow will appear here.",
        isLoading: false,
        keepContentMountedWhileLoading: false,
        keepContentMotionMountedWhileEmpty: false,
        groups: [],
      });
    },
  );

  it.each([
    ["wide", ArticleView],
    ["compact", ArticleList],
    ["mobile", Sidebar],
    ["mobile", ArticleList],
  ] as const)(
    "does not query a removed account from %s even after refetch failure (case %#)",
    async (layoutMode, Pane) => {
      const staleRequests: string[] = [];
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_accounts") throw new Error("Account list unavailable");
        if (args.accountId === "removed" || args.articleId === "removed-article" || args.feedId === "removed-feed") {
          staleRequests.push(cmd);
        }
        return undefined;
      });
      useUiStore.setState({
        ...useUiStore.getInitialState(),
        layoutMode,
        focusedPane: "list",
        selectedAccountId: "removed",
        selectedArticleId: "removed-article",
        selection: { type: "feed", feedId: "removed-feed" },
      });
      const { wrapper, queryClient } = setupEmptyAccounts();
      renderHook(useReconcileReaderAccountSelection, { wrapper });
      const { rerender } = render(<Pane />, { wrapper });
      expect(staleRequests).toEqual([]);
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: queryKeys.accounts.root, exact: true });
      });
      expect(queryClient.getQueryState(queryKeys.accounts.root)).toMatchObject({ status: "error", data: [] });
      rerender(<Pane />);
      expect(staleRequests).toEqual([]);
    },
  );

  it.each(["wide", "compact", "mobile"] as const)("ignores a stale article selection in %s", (layoutMode) => {
    setupTauriMocks();
    const { wrapper } = setupEmptyAccounts();
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      layoutMode,
      focusedPane: "content",
      contentMode: "reader",
      selectedAccountId: "removed",
      selectedArticleId: "removed-article",
    });
    renderHook(useReconcileReaderAccountSelection, { wrapper });
    const { result } = renderHook(useArticleViewSelection, { wrapper });
    expect(result.current).toEqual({ kind: "empty", emptyReason: "no-accounts" });
  });

  function expectChoices(pane: "list" | "sidebar" | "content" | null) {
    for (const name of ["Add a URL", "Import subscriptions (OPML)", "Connect to FreshRSS"]) {
      const buttons = screen.queryAllByRole("button", { name });
      expect(buttons).toHaveLength(pane ? 1 : 0);
      if (!pane) continue;
      const [button] = buttons;
      expect(button).toBeVisible();
      if (pane === "content") {
        expect(screen.getByTestId("main-stage")).toContainElement(button);
        expect(button.closest("[data-article-list-pane], [data-sidebar-pane]")).toBeNull();
      } else {
        expect(button.closest(pane === "list" ? "[data-article-list-pane]" : "[data-sidebar-pane]")).toBeTruthy();
      }
    }
  }

  it.each([
    ["wide", "list", null, "content", "loading", "ready"],
    ["wide", "list", "removed", "content", "ready", "error"],
    ["compact", "list", null, "list", "error", "ready"],
    ["compact", "list", "removed", "list", "ready", "loading"],
    ["compact", "content", "removed", "content", "ready", "off"],
    ["mobile", "list", null, "sidebar", "ready", "off"],
    ["mobile", "list", null, "sidebar", "error", "loading"],
    ["mobile", "list", "removed", "list", "loading", "off"],
    ["mobile", "list", "removed", "list", "ready", "error"],
    ["mobile", "content", "removed", "content", "error", "ready"],
  ] as const)(
    "shows each first-run choice once only for confirmed zero accounts in %s/%s id=%s pane=%s articles=%s search=%s",
    async (layoutMode, focusedPane, selectedAccountId, pane, articleState, searchState) => {
      const refetch = createDeferred<typeof sampleAccounts>();
      setupTauriMocks((cmd) => (cmd === "list_accounts" ? refetch.promise : undefined));
      useUiStore.setState({
        ...useUiStore.getInitialState(),
        layoutMode,
        focusedPane,
        selectedAccountId,
        viewMode: "all",
      });
      mockArticleQueries(selectedAccountId, articleState, searchState, searchState !== "ready");
      const { wrapper, queryClient } = setupEmptyAccounts();
      const key = queryKeys.accounts.root;
      const { rerender } = render(<AppLayout />, { wrapper });
      await waitFor(() => expectChoices(pane));

      const request = queryClient.refetchQueries({ queryKey: key, exact: true });
      expect(queryClient.getQueryState(key)).toMatchObject({ status: "success", data: [], fetchStatus: "fetching" });
      await waitFor(() => expectChoices(null));

      await act(async () => {
        refetch.reject(new Error("Account list unavailable"));
        await request;
      });
      expect(queryClient.getQueryState(key)).toMatchObject({ status: "error", data: [] });
      rerender(<AppLayout />);
      expectChoices(null);

      queryClient.setQueryData(key, []);
      await waitFor(() => expectChoices(pane));
      queryClient.setQueryData(key, sampleAccounts);
      await waitFor(() => expectChoices(null));
    },
  );

  it("waits for the first account response before offering setup", async () => {
    const accounts = createDeferred<typeof sampleAccounts>();
    setupTauriMocks((cmd) => (cmd === "list_accounts" ? accounts.promise : undefined));
    const { wrapper, queryClient } = createQueryWrapper();
    render(<ArticleView />, { wrapper });
    expect(queryClient.getQueryState(queryKeys.accounts.root)).toMatchObject({ status: "pending", data: undefined });
    expectChoices(null);
    accounts.resolve([]);
    expect(await screen.findByRole("button", { name: "Add a URL" })).toBeVisible();
  });

  it.each([
    ["no cache", undefined, "removed", "removed"],
    ["valid selection", sampleAccounts, sampleAccounts[0].id, sampleAccounts[0].id],
    ["empty", [], "removed", null],
    ["other accounts", sampleAccounts, "removed", null],
  ] as const)(
    "retains the selection during fetch and uses the last result on failure (%s)",
    async (_, cached, selectedAccountId, expected) => {
      const accounts = createDeferred<typeof sampleAccounts>();
      setupTauriMocks((cmd) => (cmd === "list_accounts" ? accounts.promise : undefined));
      usePreferencesStore.setState({ loaded: true });
      useUiStore.setState({ selectedAccountId });
      const { wrapper, queryClient } = createQueryWrapper();
      const key = queryKeys.accounts.root;
      if (cached) queryClient.setQueryData(key, cached);
      const root = renderHook(useReconcileReaderAccountSelection, { wrapper });
      const { rerender } = render(<Sidebar />, { wrapper });
      expect(queryClient.getQueryState(key)).toMatchObject({ fetchStatus: "fetching", data: cached });
      expect(useUiStore.getState().selectedAccountId).toBe(selectedAccountId);
      accounts.reject(new Error("Account list unavailable"));
      await waitFor(() => expect(queryClient.getQueryState(key)?.status).toBe("error"));
      root.rerender();
      rerender(<Sidebar />);
      expect(useUiStore.getState().selectedAccountId).toBe(expected);
      queryClient.setQueryData(key, []);
      await waitFor(() => expect(useUiStore.getState().selectedAccountId).toBeNull());
    },
  );

  it("keeps a removed account out of the palette when the next fetch fails before the empty result renders", async () => {
    const selectedAccountId = sampleAccounts[0].id;
    const staleRequests: string[] = [];
    const retry = createDeferred<typeof sampleAccounts>();
    let reads = 0;
    setupTauriMocks((cmd, args) => {
      if (cmd === "list_accounts") return ++reads === 1 ? [] : retry.promise;
      if (args.accountId === selectedAccountId) staleRequests.push(cmd);
      return undefined;
    });
    useUiStore.setState({ selectedAccountId });
    const { wrapper, queryClient } = setupEmptyAccounts();
    const key = queryKeys.accounts.root;
    queryClient.setQueryData(key, sampleAccounts);
    renderHook(useReconcileReaderAccountSelection, { wrapper });
    const refresh = () => queryClient.refetchQueries({ queryKey: key, exact: true });
    await act(async () => {
      await refresh();
      const pending = refresh();
      expect(queryClient.getQueryState(key)).toMatchObject({ data: [], fetchStatus: "fetching" });
      expect(useUiStore.getState().selectedAccountId).toBe(selectedAccountId);
      retry.reject(new Error("Account list unavailable"));
      await pending;
    });
    expect(queryClient.getQueryState(key)).toMatchObject({ status: "error", data: [] });
    await waitFor(() => expect(useUiStore.getState().selectedAccountId).toBeNull());
    act(() => useUiStore.getState().openCommandPalette());
    renderHook(useCommandPaletteController, { wrapper });
    expect(staleRequests).toEqual([]);
  });

  it.each([
    ["no remaining accounts", []],
    ["another account", sampleAccounts],
  ] as const)("clears a missing reader selection with %s before the palette can query it", async (_, accounts) => {
    const staleRequests: string[] = [];
    setupTauriMocks((cmd, args) => {
      if (args.accountId === "removed") staleRequests.push(cmd);
      return undefined;
    });
    useUiStore.setState({ selectedAccountId: "removed", selectedArticleId: "removed-article", sidebarOpen: false });
    const { wrapper, queryClient } = setupEmptyAccounts();
    queryClient.setQueryData(queryKeys.accounts.root, accounts);
    const scrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(tauriWindow, "getWindowBadgeCountTarget").mockResolvedValue({ setBadgeCount: vi.fn() });
    render(<AppShell />, { wrapper });
    expect(useUiStore.getState().selectedAccountId).toBeNull();
    expect(useUiStore.getState().selectedArticleId).toBeNull();
    act(() => useUiStore.getState().openCommandPalette());
    try {
      await screen.findByPlaceholderText("Search commands");
      expect(staleRequests).toEqual([]);
    } finally {
      Element.prototype.scrollIntoView = scrollIntoView;
    }
  });

  it("clears only the invalid runtime selection when a refresh removes an account", async () => {
    const [selected, remaining] = sampleAccounts;
    const response = createDeferred<typeof sampleAccounts>();
    setupTauriMocks((cmd) => (cmd === "list_accounts" ? response.promise : undefined));
    useUiStore.setState({ selectedAccountId: selected.id, selectedArticleId: "current" });
    usePreferencesStore.setState({ prefs: { selected_account_id: selected.id } });
    const { wrapper, queryClient } = setupEmptyAccounts();
    queryClient.setQueryData(queryKeys.accounts.root, sampleAccounts);
    renderHook(useReconcileReaderAccountSelection, { wrapper });
    expect(useUiStore.getState().selectedAccountId).toBe(selected.id);
    const request = queryClient.refetchQueries({ queryKey: queryKeys.accounts.root, exact: true });
    expect(useUiStore.getState().selectedAccountId).toBe(selected.id);
    response.resolve([remaining]);
    await request;
    await waitFor(() => expect(useUiStore.getState().selectedAccountId).toBeNull());
    expect(useUiStore.getState().selectedArticleId).toBeNull();
    expect(usePreferencesStore.getState().prefs.selected_account_id).toBe(selected.id);
  });

  it.each(["all_unread", "only_inbox"])("ignores a removed account for the %s badge", (unread_badge) => {
    const staleRequests: string[] = [];
    setupTauriMocks((cmd, args) => {
      if (args.accountId === "removed") staleRequests.push(cmd);
      return undefined;
    });
    useUiStore.setState({ selectedAccountId: "removed" });
    usePreferencesStore.setState({ prefs: { unread_badge } });
    vi.spyOn(tauriWindow, "getWindowBadgeCountTarget").mockResolvedValue({ setBadgeCount: vi.fn() });
    const { wrapper } = setupEmptyAccounts();
    renderHook(useReconcileReaderAccountSelection, { wrapper });
    renderHook(useBadge, { wrapper });
    expect(staleRequests).toEqual([]);
  });
});

describe("ArticleEmptyStateView", () => {
  it("renders the placeholder message with follow-up guidance", () => {
    const onPrimaryAction = vi.fn();
    const onSecondaryAction = vi.fn();

    render(
      <ArticleEmptyStateView
        eyebrow="Reader ready"
        message="Select an article to read"
        description="Choose a scope on the left, then open something from the middle queue to start reading."
        hints={["Pick one from the list", "Press / to search", "Open Web Preview from the toolbar"]}
        actions={[
          { label: "Open settings", onClick: onPrimaryAction },
          { label: "Jump to sidebar", onClick: onSecondaryAction, variant: "outline" },
        ]}
      />,
    );

    expect(screen.getByText("Reader ready")).toBeInTheDocument();
    expect(screen.getByText("Select an article to read")).toBeInTheDocument();
    expect(
      screen.getByText("Choose a scope on the left, then open something from the middle queue to start reading."),
    ).toBeInTheDocument();
    expect(screen.getByText("Pick one from the list")).toBeInTheDocument();
    expect(screen.getByText("Press / to search")).toBeInTheDocument();
    expect(screen.getByText("Open Web Preview from the toolbar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open settings" })).toHaveAttribute("data-reader-passive-action", "true");
    expect(screen.getByRole("button", { name: "Jump to sidebar" })).toHaveAttribute(
      "data-reader-passive-action",
      "true",
    );
  });

  it("center-aligns the message and guidance as an unboxed empty state", () => {
    render(
      <ArticleEmptyStateView
        message="Select an article to read"
        hints={["Pick one from the list", "Press / to search"]}
      />,
    );

    const layout = screen.getByText("Select an article to read").parentElement;
    expect(layout).toHaveClass("flex-col", "items-center", "text-center");
    expect(screen.getByText("Pick one from the list").closest("ul")).toHaveClass("text-center");
  });

  it("renders without card chrome and keeps the optical offset on the outer layout", () => {
    render(
      <ArticleEmptyStateView
        eyebrow="Reader ready"
        message="Select an article to read"
        description="Choose a scope on the left, then open something from the middle queue to start reading."
        hints={["Pick one from the list"]}
        containerClassName="-translate-y-[14%] md:-translate-y-[16%]"
      />,
    );

    const container = screen.getByText("Select an article to read").parentElement;
    const layout = container?.parentElement;

    expect(container).toHaveClass("max-w-[26rem]");
    expect(container).not.toHaveClass("rounded-md");
    expect(container).not.toHaveClass("border");
    expect(container).not.toHaveClass("shadow-[var(--shadow-elevation-1)]");
    expect(layout).toHaveClass("-translate-y-[14%]");
    expect(screen.getByText("Reader ready")).toHaveClass("system-micro");
  });

  it("applies passive card chrome when the default detail state provides it", () => {
    render(
      <ArticleEmptyStateView
        message="Select an article to read"
        hints={["Pick one from the list"]}
        cardClassName={`${readerPassiveCardClassName} ${readerPassiveCardPaddingClassName}`}
      />,
    );

    const card = screen.getByText("Select an article to read").parentElement;

    expect(card).toHaveClass("rounded-md", "border", "border-border/80", "bg-card/38", "shadow-none");
    expect(card).toHaveClass(...readerPassiveCardPaddingClassName.split(" "));
  });

  it("uses semantic list markers so wrapped hints stay aligned", () => {
    render(
      <ArticleEmptyStateView
        message="Select an article to read"
        hints={["Open the article list to start reading immediately"]}
      />,
    );

    const list = screen.getByRole("list");
    const [firstHint] = screen.getAllByRole("listitem");

    expect(list).toHaveClass("text-center");
    expect(firstHint.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it("keeps the same layout for setup guidance variants", () => {
    render(
      <ArticleEmptyStateView
        message="Add your first feed"
        hints={[
          "Use the + button in the top-left to add a feed.",
          "Paste a site URL or feed URL to discover feeds automatically.",
        ]}
      />,
    );

    const container = screen.getByText("Add your first feed").parentElement;
    const hintsList = screen.getByRole("list");

    expect(container).toHaveClass("max-w-[26rem]", "flex-col", "items-center");
    expect(container).not.toHaveClass("border");
    expect(hintsList).toHaveClass("text-center");
  });
});
