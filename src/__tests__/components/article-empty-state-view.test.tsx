import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleArticles } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArticleEmptyStateView } from "@/components/reader/article-empty-state-view";
import { ArticleList } from "@/components/reader/article-list";
import { ArticleView } from "@/components/reader/article-view";
import { useArticleViewSelection } from "@/components/reader/hooks/article/use-article-view-selection";
import { useArticleListController } from "@/components/reader/hooks/article-list/use-article-list-controller";
import * as search from "@/components/reader/hooks/article-list/use-article-list-search";
import * as sources from "@/components/reader/hooks/article-list/use-article-list-sources";
import { readerPassiveCardClassName, readerPassiveCardPaddingClassName } from "@/components/reader/reader-passive-card";
import { Sidebar } from "@/components/reader/sidebar";
import { queryKeys } from "@/lib/query/query-invalidation";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";
import { useUiStore } from "@/stores/ui-store";

describe("first-run choices", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  function setupEmptyAccounts() {
    const { wrapper, queryClient } = createQueryWrapper({
      queryClientConfig: { defaultOptions: { queries: { staleTime: Infinity } } },
    });
    queryClient.setQueryData(queryKeys.accounts.root, []);
    return wrapper;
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
  const flags = [false, true];
  const cases = layouts.flatMap(([layoutMode, focusedPane, selectedAccountId, variant]) =>
    flags.flatMap((showSearch) =>
      flags.flatMap((loading) =>
        flags.flatMap((error) =>
          flags.map((cached) => ({
            layoutMode,
            focusedPane,
            selectedAccountId,
            variant,
            showSearch,
            loading,
            error,
            cached,
          })),
        ),
      ),
    ),
  );

  it.each(cases)(
    "prioritizes zero accounts in $layoutMode/$focusedPane id=$selectedAccountId search=$showSearch loading=$loading error=$error cached=$cached",
    ({ layoutMode, focusedPane, selectedAccountId, variant, showSearch, loading, error, cached }) => {
      const wrapper = setupEmptyAccounts();
      useUiStore.setState({
        ...useUiStore.getInitialState(),
        layoutMode,
        focusedPane,
        selectedAccountId,
        viewMode: "all",
      });
      const articles = cached ? sampleArticles : [];
      const term = showSearch ? "rss" : "";
      vi.spyOn(sources, "useArticleListSources").mockReturnValue({
        sourcePlan: resolveReaderSourcePlan({ type: "all" }, "all", selectedAccountId),
        feeds: [],
        articles,
        isLoadingArticles: loading,
        isArticlesError: error,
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
        isSearching: loading,
        isSearchError: error,
        searchError: null,
        openSearch: vi.fn(),
        handleToggleSearch: vi.fn(),
        handleCloseSearch: vi.fn(),
        setSearchQuery: vi.fn(),
      });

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
  ] as const)("does not query a removed account from %s (case %#)", (layoutMode, Pane) => {
    const staleRequests: string[] = [];
    setupTauriMocks((cmd, args) => {
      if (args.accountId === "removed") staleRequests.push(cmd);
      return undefined;
    });
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      layoutMode,
      focusedPane: "list",
      selectedAccountId: "removed",
      selection: { type: "all" },
    });
    render(<Pane />, { wrapper: setupEmptyAccounts() });
    expect(staleRequests).toEqual([]);
  });

  it.each(["wide", "compact", "mobile"] as const)("ignores a stale article selection in %s", (layoutMode) => {
    setupTauriMocks();
    const wrapper = setupEmptyAccounts();
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      layoutMode,
      focusedPane: "content",
      contentMode: "reader",
      selectedAccountId: "removed",
      selectedArticleId: "removed-article",
    });
    const { result } = renderHook(useArticleViewSelection, { wrapper });
    expect(result.current).toEqual({ kind: "empty", emptyReason: "no-accounts" });
  });

  it.each([
    ["wide", ArticleView],
    ["compact", ArticleList],
    ["mobile", Sidebar],
  ] as const)("hides both choices after an account refetch fails in %s layout", async (layoutMode, Pane) => {
    let fail = false;
    setupTauriMocks((cmd) => {
      if (cmd !== "list_accounts") return undefined;
      if (fail) throw new Error("Account list unavailable");
      return [];
    });
    useUiStore.setState({ ...useUiStore.getInitialState(), layoutMode, focusedPane: "list" });
    const { wrapper, queryClient } = createQueryWrapper();
    render(<Pane />, { wrapper });
    const local = { name: "Start on this device" };
    const fresh = { name: "Connect to FreshRSS" };
    expect(await screen.findByRole("button", local)).toBeInTheDocument();
    expect(screen.getByRole("button", fresh)).toBeInTheDocument();

    fail = true;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.accounts.root, exact: true });
    });
    expect(queryClient.getQueryState(queryKeys.accounts.root)).toMatchObject({ status: "error", data: [] });
    await waitFor(() => {
      expect(screen.queryByRole("button", local)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", fresh)).not.toBeInTheDocument();
    });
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
