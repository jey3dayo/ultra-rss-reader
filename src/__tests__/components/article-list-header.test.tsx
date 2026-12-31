import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import i18n from "@tests/helpers/i18n-setup";
import { sampleFeedSeeds } from "@tests/helpers/reader-fixtures";
import { createRef, useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ArticleListHeader } from "@/components/reader/article-list-header";
import { resolveArticleListDisplayState } from "@/components/reader/hooks/article-list/article-list-display-state";
import { useArticleListGlobalEvents } from "@/components/reader/hooks/article-list/use-article-list-global-events";
import { useArticleListHeaderActions } from "@/components/reader/hooks/article-list/use-article-list-header-actions";
import {
  resolveArticleListHeaderControlAvailability,
  useArticleListHeaderControls,
} from "@/components/reader/hooks/article-list/use-article-list-header-controls";
import { useArticleListViewProps } from "@/components/reader/hooks/article-list/use-article-list-view-props";
import { keyboardEvents } from "@/lib/keyboard/keyboard-shortcuts";
import type { LayoutMode } from "@/lib/layout/layout-state.types";
import { useUiStore } from "@/stores/ui-store";

const { markFeedReadMutateMock, markFolderReadMutateMock } = vi.hoisted(() => ({
  markFeedReadMutateMock: vi.fn(),
  markFolderReadMutateMock: vi.fn(),
}));

vi.mock("@/hooks/use-articles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/use-articles")>()),
  useMarkFeedRead: () => ({ mutate: markFeedReadMutateMock }),
  useMarkFolderRead: () => ({ mutate: markFolderReadMutateMock }),
}));

const emptyArticleListDisplayState = resolveArticleListDisplayState({
  isFirstRun: false,
  selectedAccountId: null,
  feedCount: 1,
  showSearch: false,
  trimmedDebouncedQuery: "",
  isSearching: false,
  isLoadingArticles: false,
  filteredArticleCount: 0,
  isArticlesError: false,
  articlesError: null,
  isSearchError: false,
  searchError: null,
});

const articleListHeaderLabels = {
  markAllReadLabel: "Mark all as read",
  markAllReadButtonText: "Read",
  searchArticlesLabel: "Search articles",
  searchArticlesButtonText: "Search",
  closeSearchLabel: "Close search",
  searchArticlesPlaceholder: "Search literal words…",
  searchArticlesDescription:
    "Words are searched literally in titles and article text. Quotes, OR, NEAR, and * are not search operators.",
};

describe("ArticleListHeader", () => {
  beforeEach(() => {
    useUiStore.setState({ layoutMode: "wide" });
  });

  type HeaderControlsHookProps = {
    layoutMode: LayoutMode;
    sidebarOpen: boolean;
  };

  it("resolves header control availability without binding it to mutations", () => {
    expect(
      resolveArticleListHeaderControlAvailability({
        layoutMode: "wide",
        sidebarOpen: true,
        contentMode: "reader",
        showSearch: true,
      }),
    ).toEqual({
      showSidebarButton: true,
      isSidebarTogglePressed: true,
      showMarkAllRead: true,
      showSearchToggle: true,
      showCloseSearch: true,
    });

    expect(
      resolveArticleListHeaderControlAvailability({
        layoutMode: "mobile",
        sidebarOpen: false,
        contentMode: "reader",
        showSearch: false,
      }),
    ).toEqual({
      showSidebarButton: true,
      isSidebarTogglePressed: undefined,
      showMarkAllRead: true,
      showSearchToggle: true,
      showCloseSearch: false,
    });

    expect(
      resolveArticleListHeaderControlAvailability({
        layoutMode: "wide",
        sidebarOpen: false,
        contentMode: "reader",
        showSearch: false,
      }),
    ).toEqual({
      showSidebarButton: true,
      isSidebarTogglePressed: false,
      showMarkAllRead: true,
      showSearchToggle: true,
      showCloseSearch: false,
    });

    expect(
      resolveArticleListHeaderControlAvailability({
        layoutMode: "wide",
        sidebarOpen: false,
        contentMode: "reader",
        showSearch: false,
      }),
    ).toEqual({
      showSidebarButton: true,
      isSidebarTogglePressed: false,
      showMarkAllRead: true,
      showSearchToggle: true,
      showCloseSearch: false,
    });
  });

  it("keeps sidebar controls as toggle on wide and open-only on compact and mobile", () => {
    const openSidebar = vi.fn();
    const toggleSidebar = vi.fn();
    const defaultParams = {
      sidebarSubscriptionsLabel: "Subscriptions",
      showSidebarLabel: "Show sidebar",
      hideSidebarLabel: "Hide sidebar",
      contentMode: "reader" as const,
      openSidebar,
      toggleSidebar,
      setWebPreviewSessionMode: vi.fn(),
    };
    const initialProps: HeaderControlsHookProps = {
      layoutMode: "wide",
      sidebarOpen: true,
    };

    const { result, rerender } = renderHook(
      ({ layoutMode, sidebarOpen }) =>
        useArticleListHeaderControls({
          ...defaultParams,
          layoutMode,
          sidebarOpen,
          showSearch: false,
        }),
      {
        initialProps,
      },
    );

    expect(result.current.showSidebarButton).toBe(true);
    expect(result.current.sidebarButtonLabel).toBe("Hide sidebar");
    expect(result.current.sidebarButtonText).toBeUndefined();
    expect(result.current.isSidebarVisible).toBe(true);

    act(() => {
      result.current.handleSidebarToggle();
    });

    expect(toggleSidebar).toHaveBeenCalledTimes(1);
    expect(openSidebar).not.toHaveBeenCalled();

    rerender({ layoutMode: "compact", sidebarOpen: false });

    expect(result.current.showSidebarButton).toBe(true);
    expect(result.current.sidebarButtonLabel).toBe("Show sidebar");
    expect(result.current.sidebarButtonText).toBe("Subscriptions");
    expect(result.current.isSidebarVisible).toBeUndefined();

    act(() => {
      result.current.handleSidebarToggle();
    });

    expect(toggleSidebar).toHaveBeenCalledTimes(1);
    expect(openSidebar).toHaveBeenCalledTimes(1);

    rerender({ layoutMode: "mobile", sidebarOpen: false });

    expect(result.current.showSidebarButton).toBe(true);
    expect(result.current.sidebarButtonLabel).toBe("Show sidebar");
    expect(result.current.sidebarButtonText).toBeUndefined();
    expect(result.current.isSidebarVisible).toBeUndefined();

    act(() => {
      result.current.handleSidebarToggle();
    });

    expect(toggleSidebar).toHaveBeenCalledTimes(1);
    expect(openSidebar).toHaveBeenCalledTimes(2);
  });

  it("keeps the drag region separate from interactive controls", () => {
    const { container } = render(
      <ArticleListHeader
        showSearch
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton={false}
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    const header = container.firstElementChild;
    expect(header).toHaveAttribute("data-article-list-header", "true");
    expect(header).not.toHaveAttribute("data-titlebar-control-reserve");
    expect(header).not.toHaveAttribute("data-tauri-drag-region");
    expect(header?.querySelector("[data-tauri-drag-region]")).not.toBeNull();
  });

  it("reserves mac titlebar space when the sidebar reveal control is shown for a hidden sidebar", () => {
    const { container } = render(
      <ArticleListHeader
        showSearch
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    expect(container.firstElementChild).toHaveAttribute("data-titlebar-control-reserve", "sidebar-hidden");
  });

  it("does not reserve mac titlebar space when the wide sidebar is already visible", () => {
    const { container } = render(
      <ArticleListHeader
        showSearch
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton
        sidebarButtonLabel="Hide sidebar"
        isSidebarVisible
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    expect(container.firstElementChild).not.toHaveAttribute("data-titlebar-control-reserve");
  });

  it("keeps the list header visually separated from the article pane", () => {
    const { container } = render(
      <ArticleListHeader
        showSearch={false}
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton={false}
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    expect(container.firstElementChild).toHaveClass("border-r");
  });

  it("labels the search input accessibly and explains literal search syntax", () => {
    render(
      <ArticleListHeader
        showSearch
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton={false}
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    expect(screen.getByRole("textbox", { name: "Search articles" })).toHaveAttribute(
      "placeholder",
      "Search literal words…",
    );
    expect(screen.getByRole("textbox", { name: "Search articles" })).toHaveAttribute(
      "aria-description",
      "Words are searched literally in titles and article text. Quotes, OR, NEAR, and * are not search operators.",
    );
    expect(screen.getByRole("textbox", { name: "Search articles" })).toHaveClass(
      "h-8",
      "touch:h-11",
      "focus:ring-2",
      "focus:ring-focus-ring",
      "focus-visible:ring-2",
      "focus-visible:ring-focus-ring",
    );
    expect(screen.getByTestId("article-list-search-motion")).toHaveClass("motion-content-swap");
    expect(screen.getByTestId("article-list-search-motion")).toHaveAttribute("data-motion-phase", "entering");
  });

  it("uses action and search labels from view props", () => {
    render(
      <ArticleListHeader
        showSearch
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={{
          markAllReadLabel: "Props mark all",
          markAllReadButtonText: "Props read",
          searchArticlesLabel: "Props search",
          searchArticlesButtonText: "Props search short",
          closeSearchLabel: "Props close search",
          searchArticlesPlaceholder: "Props search placeholder",
        }}
        showSidebarButton={false}
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    expect(screen.getByRole("button", { name: "Props mark all" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Props search" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Props close search" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Props mark all" })).toHaveAttribute("aria-label", "Props mark all");
    expect(screen.getByRole("button", { name: "Props search" })).toHaveAttribute("aria-label", "Props search");
    expect(screen.getByRole("button", { name: "Props close search" })).toHaveAttribute(
      "aria-label",
      "Props close search",
    );
    expect(screen.getByRole("textbox", { name: "Props search" })).toHaveAttribute(
      "placeholder",
      "Props search placeholder",
    );
  });

  it("maps translated header labels through the article list view props boundary", () => {
    const searchInputRef = createRef<HTMLInputElement>();
    const listRef = createRef<HTMLDivElement>();
    const viewportRef = createRef<HTMLDivElement>();
    const handleMarkAllRead = vi.fn();
    const handleSidebarToggle = vi.fn();
    const handleToggleSearch = vi.fn();
    const handleCloseSearch = vi.fn();
    const setSearchQuery = vi.fn();

    const { result } = renderHook(() =>
      useArticleListViewProps({
        t: i18n.getFixedT("en", "reader"),
        tc: i18n.getFixedT("en", "common"),
        selection: { type: "feed", feedId: "feed-1" },
        layoutMode: "wide",
        contentMode: "reader",
        showSearch: true,
        searchQuery: "query",
        searchInputRef,
        showSidebarButton: true,
        sidebarButtonLabel: "Hide sidebar",
        sidebarButtonText: undefined,
        isSidebarVisible: true,
        handleMarkAllRead,
        handleSidebarToggle,
        handleToggleSearch,
        handleCloseSearch,
        setSearchQuery,
        listRef,
        viewportRef,
        handleListKeyDownCapture: vi.fn(),
        displayState: emptyArticleListDisplayState,
        trimmedDebouncedQuery: "",
        contentMotionKey: "all|all|browse",
        articleGroups: [],
        isActivePane: true,
        dimArchived: "true",
        textPreview: "none",
        imagePreviews: "none",
        selectionStyle: "unread",
        selectArticle: vi.fn(),
        effectiveViewMode: "all",
        footerModes: ["all"],
        footerDisabledModes: [],
        setViewMode: vi.fn(),
      }),
    );

    expect(result.current.headerProps.labels).toEqual({
      markAllReadLabel: "Mark all as read",
      markAllReadButtonText: "Read",
      searchArticlesLabel: "Search articles",
      searchArticlesButtonText: "Search",
      closeSearchLabel: "Close search",
      searchArticlesPlaceholder: "Search literal words…",
      searchArticlesDescription:
        "Words are searched literally in titles and article text. Quotes, OR, NEAR, and * are not search operators.",
    });
    expect(result.current.headerProps.sidebarButtonLabel).toBe("Hide sidebar");
    expect(result.current.headerProps.onMarkAllRead).toBe(handleMarkAllRead);
    expect(result.current.headerProps.markAllReadDisabled).toBe(false);
    expect(result.current.headerProps.onToggleSidebar).toBe(handleSidebarToggle);
    expect(result.current.headerProps.onToggleSearch).toBe(handleToggleSearch);
    expect(result.current.headerProps.onCloseSearch).toBe(handleCloseSearch);
    expect(result.current.headerProps.onSearchQueryChange).toBe(setSearchQuery);
  });

  it.each([
    { name: "all articles", selection: { type: "all" } as const },
    { name: "tag", selection: { type: "tag", tagId: "tag-1" } as const },
    { name: "unread", selection: { type: "smart", kind: "unread" } as const },
  ])("disables mark all read for $name article lists", ({ selection }) => {
    const searchInputRef = createRef<HTMLInputElement>();
    const listRef = createRef<HTMLDivElement>();
    const viewportRef = createRef<HTMLDivElement>();

    const { result } = renderHook(() =>
      useArticleListViewProps({
        t: i18n.getFixedT("en", "reader"),
        tc: i18n.getFixedT("en", "common"),
        selection,
        layoutMode: "wide",
        contentMode: "reader",
        showSearch: false,
        searchQuery: "",
        searchInputRef,
        showSidebarButton: false,
        sidebarButtonLabel: "Show sidebar",
        sidebarButtonText: undefined,
        isSidebarVisible: false,
        handleMarkAllRead: vi.fn(),
        handleSidebarToggle: vi.fn(),
        handleToggleSearch: vi.fn(),
        handleCloseSearch: vi.fn(),
        setSearchQuery: vi.fn(),
        listRef,
        viewportRef,
        handleListKeyDownCapture: vi.fn(),
        displayState: emptyArticleListDisplayState,
        trimmedDebouncedQuery: "",
        contentMotionKey: "smart:unread|all|browse",
        articleGroups: [],
        isActivePane: true,
        dimArchived: "true",
        textPreview: "none",
        imagePreviews: "none",
        selectionStyle: "unread",
        selectArticle: vi.fn(),
        effectiveViewMode: "all",
        footerModes: ["all"],
        footerDisabledModes: [],
        setViewMode: vi.fn(),
      }),
    );

    expect(result.current.headerProps.labels.markAllReadLabel).toBe("Available for feeds and folders");
    expect(result.current.headerProps.markAllReadDisabled).toBe(true);
  });

  it("closes search when pressing Escape in the focused search input", async () => {
    const user = userEvent.setup();
    const onCloseSearch = vi.fn();

    render(
      <ArticleListHeader
        showSearch
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton={false}
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={onCloseSearch}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    const searchInput = screen.getByRole("textbox", {
      name: "Search articles",
    });
    searchInput.focus();

    await user.keyboard("{Escape}");

    expect(onCloseSearch).toHaveBeenCalledTimes(1);
  });

  it("keeps search open when Escape cancels an IME candidate", () => {
    const onCloseSearch = vi.fn();

    render(
      <ArticleListHeader
        showSearch
        searchQuery="けんさく"
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton={false}
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={onCloseSearch}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    const searchInput = screen.getByRole("textbox", { name: "Search articles" });

    fireEvent.keyDown(searchInput, { key: "Escape", isComposing: true });

    expect(onCloseSearch).not.toHaveBeenCalled();

    // macOS WebKit reports the commit keystroke with isComposing false and legacy keyCode 229.
    fireEvent.keyDown(searchInput, { key: "Escape", keyCode: 229 });

    expect(onCloseSearch).not.toHaveBeenCalled();

    fireEvent.keyDown(searchInput, { key: "Escape" });

    expect(onCloseSearch).toHaveBeenCalledTimes(1);
  });

  it("returns focus to the search toggle when Escape closes the search input", async () => {
    const user = userEvent.setup();

    function ControlledHeader() {
      const [showSearch, setShowSearch] = useState(true);
      const searchInputRef = useRef<HTMLInputElement>(null);

      return (
        <ArticleListHeader
          showSearch={showSearch}
          searchQuery=""
          searchInputRef={searchInputRef}
          labels={articleListHeaderLabels}
          showSidebarButton={false}
          sidebarButtonLabel="Show sidebar"
          onMarkAllRead={vi.fn()}
          onToggleSidebar={vi.fn()}
          onToggleSearch={() => setShowSearch(true)}
          onCloseSearch={() => setShowSearch(false)}
          onSearchQueryChange={vi.fn()}
        />
      );
    }

    render(<ControlledHeader />, { wrapper: createWrapper() });

    const searchInput = screen.getByRole("textbox", {
      name: /^(Search articles|search_articles)$/,
    });
    searchInput.focus();

    await user.keyboard("{Escape}");

    expect(
      screen.queryByRole("textbox", {
        name: /^(Search articles|search_articles)$/,
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /^(Search articles|search_articles)$/,
      }),
    ).toHaveFocus();
  });

  it("returns focus to the exact search toggle without depending on the aria label string", async () => {
    const user = userEvent.setup();

    function ControlledHeader() {
      const [showSearch, setShowSearch] = useState(true);
      const searchInputRef = useRef<HTMLInputElement>(null);

      return (
        <>
          <button type="button" aria-label="Search articles">
            External search button
          </button>
          <ArticleListHeader
            showSearch={showSearch}
            searchQuery=""
            searchInputRef={searchInputRef}
            labels={articleListHeaderLabels}
            showSidebarButton={false}
            sidebarButtonLabel="Show sidebar"
            onMarkAllRead={vi.fn()}
            onToggleSidebar={vi.fn()}
            onToggleSearch={() => setShowSearch(true)}
            onCloseSearch={() => setShowSearch(false)}
            onSearchQueryChange={vi.fn()}
          />
        </>
      );
    }

    render(<ControlledHeader />, { wrapper: createWrapper() });

    const searchButtons = screen.getAllByRole("button", { name: "Search articles" });
    const headerSearchToggle = searchButtons[1];
    screen.getByRole("textbox", { name: "Search articles" }).focus();

    await user.keyboard("{Escape}");

    expect(headerSearchToggle).toHaveFocus();
  });

  it("shows a sidebar toggle button when requested", async () => {
    const user = userEvent.setup();
    const onToggleSidebar = vi.fn();

    render(
      <ArticleListHeader
        showSearch={false}
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton
        sidebarButtonLabel="Hide sidebar"
        isSidebarVisible
        onMarkAllRead={vi.fn()}
        onToggleSidebar={onToggleSidebar}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    const button = screen.getByRole("button", { name: "Hide sidebar" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(button).toHaveClass("bg-transparent", "text-foreground");

    await user.click(button);

    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it("places the sidebar toggle on the left edge of the header", () => {
    const { container } = render(
      <ArticleListHeader
        showSearch={false}
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton
        sidebarButtonLabel="Hide sidebar"
        isSidebarVisible
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    const header = container.firstElementChild;
    expect(header?.firstElementChild).toContainElement(screen.getByRole("button", { name: "Hide sidebar" }));
  });

  it("can show a compact sidebar affordance label next to the icon", () => {
    render(
      <ArticleListHeader
        showSearch={false}
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton
        sidebarButtonLabel="Show sidebar"
        sidebarButtonText="Subscriptions"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    const button = screen.getByRole("button", { name: "Show sidebar" });

    expect(button).toHaveTextContent("Subscriptions");
    expect(button).toHaveClass("h-8", "touch:h-11");
    expect(button).toHaveClass("text-foreground-soft");
  });

  it("uses icon-dominant toolbar controls in mobile layout", () => {
    useUiStore.setState({ layoutMode: "mobile" });

    render(
      <ArticleListHeader
        showSearch={false}
        searchQuery=""
        searchInputRef={createRef<HTMLInputElement>()}
        labels={articleListHeaderLabels}
        showSidebarButton={false}
        sidebarButtonLabel="Show sidebar"
        onMarkAllRead={vi.fn()}
        onToggleSidebar={vi.fn()}
        onToggleSearch={vi.fn()}
        onCloseSearch={vi.fn()}
        onSearchQueryChange={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    expect(screen.getByRole("button", { name: "Mark all as read" })).not.toHaveTextContent("Read");
    expect(screen.getByRole("button", { name: "Mark all as read" })).toHaveClass(
      "size-8",
      "touch:size-11",
      "rounded-md",
    );
    expect(screen.getByRole("button", { name: "Mark all as read" })).toHaveClass("text-foreground-soft");
    expect(screen.getByRole("button", { name: "Search articles" })).not.toHaveTextContent("Search");
    expect(screen.getByRole("button", { name: "Search articles" })).toHaveClass(
      "size-8",
      "touch:size-11",
      "rounded-md",
    );
    expect(screen.getByRole("button", { name: "Search articles" })).toHaveClass("text-foreground-soft");
  });
});

describe("mark-all-read from the markAllRead event", () => {
  const feedSelectionParams = {
    feeds: [sampleFeedSeeds[0]],
    feedId: sampleFeedSeeds[0].id,
    selectedFeed: sampleFeedSeeds[0],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  function mountMarkAllReadListener(selection: Parameters<typeof useArticleListHeaderActions>[0]["selection"]) {
    return renderHook(
      () => {
        const { handleMarkAllRead } = useArticleListHeaderActions({ ...feedSelectionParams, selection });
        useArticleListGlobalEvents({
          onNavigateArticle: vi.fn(),
          onFocusSearch: vi.fn(),
          onMarkAllRead: handleMarkAllRead,
        });
      },
      { wrapper: createWrapper() },
    );
  }

  it.each([
    { name: "all articles", selection: { type: "all" } as const },
    { name: "tag", selection: { type: "tag", tagId: "tag-1" } as const },
    { name: "smart view", selection: { type: "smart", kind: "unread" } as const },
  ])("toasts and marks nothing read for $name", ({ selection }) => {
    mountMarkAllReadListener(selection);

    act(() => {
      window.dispatchEvent(new Event(keyboardEvents.markAllRead));
    });

    expect(useUiStore.getState().toastMessage).toEqual({
      message: i18n.getFixedT("en", "reader")("mark_all_read_unavailable_in_view"),
    });
    expect(useUiStore.getState().confirmDialog.open).toBe(false);
    expect(markFeedReadMutateMock).not.toHaveBeenCalled();
    expect(markFolderReadMutateMock).not.toHaveBeenCalled();
  });

  it("opens the confirmation for a selected feed without a toast", () => {
    mountMarkAllReadListener({ type: "feed", feedId: sampleFeedSeeds[0].id });

    act(() => {
      window.dispatchEvent(new Event(keyboardEvents.markAllRead));
    });

    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(useUiStore.getState().confirmDialog.open).toBe(true);
    expect(markFeedReadMutateMock).not.toHaveBeenCalled();
  });
});
