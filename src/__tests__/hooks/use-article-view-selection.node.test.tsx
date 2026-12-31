import { cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { sampleArticles, sampleFeeds, sampleFolders } from "@tests/helpers/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useArticleViewSelection } from "@/components/reader/hooks/article/use-article-view-selection";
import type { PreferenceRecord } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

const {
  useAccountsMock,
  useArticleMock,
  useArticleListDataMock,
  useArticleListSourcesMock,
  useArticlesMock,
  useFolderArticlesMock,
  useFoldersMock,
  useArticlesByTagMock,
  useTagsMock,
  useRecentArticlesMock,
} = vi.hoisted(() => ({
  useAccountsMock: vi.fn(),
  useArticleMock: vi.fn(),
  useArticleListDataMock: vi.fn(),
  useArticleListSourcesMock: vi.fn(),
  useArticlesMock: vi.fn(),
  useFolderArticlesMock: vi.fn(),
  useFoldersMock: vi.fn(),
  useArticlesByTagMock: vi.fn(),
  useTagsMock: vi.fn(),
  useRecentArticlesMock: vi.fn(),
}));

vi.mock("@/hooks/use-accounts", () => ({
  useAccounts: useAccountsMock,
}));

vi.mock("@/hooks/use-articles", () => ({
  useArticle: useArticleMock,
  useArticles: useArticlesMock,
  useFolderArticles: useFolderArticlesMock,
  useRecentArticles: useRecentArticlesMock,
}));

vi.mock("@/hooks/use-folders", () => ({
  useFolders: useFoldersMock,
}));

vi.mock("@/hooks/use-tags", () => ({
  useArticlesByTag: useArticlesByTagMock,
  useTags: useTagsMock,
}));

vi.mock("@/components/reader/hooks/article-list/use-article-list-data", () => ({
  useArticleListData: useArticleListDataMock,
}));

vi.mock("@/components/reader/hooks/article-list/use-article-list-sources", () => ({
  useArticleListSources: useArticleListSourcesMock,
}));

function setArticleViewState(contentMode: "browser" | "reader", browserUrl: string | null) {
  useUiStore.setState({
    contentMode,
    browserUrl,
    selectedArticleId: "missing-article",
    selection: { type: "all" },
    subscriptionsWorkspace: null,
    selectedAccountId: "acc-1",
    retainedArticleIds: new Set(),
    viewMode: "all",
  });
}

describe("useArticleViewSelection", () => {
  beforeEach(() => {
    useAccountsMock.mockReturnValue({ data: [{ id: "acc-1" }] });
    useFoldersMock.mockReturnValue({ data: [] });
    useTagsMock.mockReturnValue({ data: [] });
    useArticlesMock.mockReturnValue({ data: [] });
    useArticleMock.mockReturnValue({ data: undefined });
    useFolderArticlesMock.mockReturnValue({ data: [] });
    useArticlesByTagMock.mockReturnValue({ data: [] });
    useRecentArticlesMock.mockReturnValue({ data: [] });
    useArticleListSourcesMock.mockReturnValue({
      articles: [],
      feeds: [],
      sourcePlan: { kind: "account", mode: "all" },
      tagId: null,
    });
    useArticleListDataMock.mockReturnValue({
      feedId: null,
      filteredArticles: [],
      tagId: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    useUiStore.setState({
      contentMode: "empty",
      browserUrl: null,
      selectedArticleId: null,
      selection: { type: "all" },
      subscriptionsWorkspace: null,
      selectedAccountId: null,
      retainedArticleIds: new Set(),
      viewMode: "unread",
      hasNextArticle: false,
    });
  });

  it("prioritizes the subscriptions index over browser and first-run content", () => {
    useAccountsMock.mockReturnValue({ isSuccess: true, fetchStatus: "idle", data: [] });
    useUiStore.setState({
      subscriptionsWorkspace: { kind: "index", accountId: null },
      contentMode: "browser",
      browserUrl: "https://example.com",
      selectedArticleId: null,
    });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({ kind: "subscriptions-index" });
  });

  it("keeps a standalone browser URL open on first run without a selected article", () => {
    useAccountsMock.mockReturnValue({ isSuccess: true, fetchStatus: "idle", data: [] });
    useUiStore.setState({ contentMode: "browser", browserUrl: "https://example.com", selectedArticleId: null });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({ kind: "browser-only", browserUrl: "https://example.com" });
  });

  it("shows account setup before resolving a stale article selection on first run", () => {
    useAccountsMock.mockReturnValue({ isSuccess: true, fetchStatus: "idle", data: [] });
    useUiStore.setState({ contentMode: "reader", selectedArticleId: "stale" });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({ kind: "empty", emptyReason: "no-accounts" });
  });

  it("prefers browser-only fallback when browser mode has a URL and the selected article is missing", () => {
    setArticleViewState("browser", "https://example.com/article");

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({
      kind: "browser-only",
      browserUrl: "https://example.com/article",
    });
  });

  it("keeps the article view when the by-id fetch resolves even in browser mode", () => {
    const browserResolvedArticle = {
      ...sampleArticles[0],
      id: "browser-mode-article",
      feed_id: "feed-1",
    };

    useUiStore.setState({
      contentMode: "browser",
      browserUrl: "https://example.com/x",
      selectedArticleId: "browser-mode-article",
      selection: { type: "all" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "all",
    });
    // The list does not contain the selected article; only the by-id fetch resolves it.
    useArticleListDataMock.mockReturnValue({
      feedId: null,
      filteredArticles: [],
      tagId: null,
    });
    useArticleMock.mockReturnValue({ data: browserResolvedArticle, isPending: false });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({
      kind: "article",
      article: { id: "browser-mode-article" },
    });
  });

  it("returns not-found when reader mode cannot resolve the selected article", () => {
    setArticleViewState("reader", "https://example.com/article");

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({ kind: "not-found" });
  });

  it("returns not-found when browser mode has no URL for the browser-only fallback", () => {
    setArticleViewState("browser", null);

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({ kind: "not-found" });
  });

  it("uses the full selected article body when list rows are lightweight", () => {
    const listArticle = {
      ...sampleArticles[0],
      id: "selected-article",
      content_sanitized: "",
    };
    const fullArticle = {
      ...listArticle,
      content_sanitized: "<p>Full body</p>",
    };

    useUiStore.setState({
      contentMode: "reader",
      browserUrl: null,
      selectedArticleId: "selected-article",
      selection: { type: "all" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "all",
    });
    useArticleListDataMock.mockReturnValue({
      feedId: null,
      filteredArticles: [listArticle],
      tagId: null,
    });
    useArticleMock.mockReturnValue({ data: fullArticle });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({
      kind: "article",
      article: {
        id: "selected-article",
        content_sanitized: "<p>Full body</p>",
      },
    });
  });

  it("resolves a search-clicked article via the by-id fetch even when it is absent from the reconstructed list", () => {
    const searchOnlyArticle = {
      ...sampleArticles[0],
      id: "search-only-article",
      feed_id: "feed-1",
      content_sanitized: "<p>Search body</p>",
    };

    useUiStore.setState({
      contentMode: "reader",
      browserUrl: null,
      selectedArticleId: "search-only-article",
      selection: { type: "all" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "unread",
    });
    // The reconstructed (search-less) list does not include the clicked article.
    useArticleListDataMock.mockReturnValue({
      feedId: null,
      filteredArticles: [],
      tagId: null,
    });
    useArticleMock.mockReturnValue({ data: searchOnlyArticle, isPending: false });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({
      kind: "article",
      article: { id: "search-only-article", content_sanitized: "<p>Search body</p>" },
    });
  });

  // hasNextArticle is published by the article list pane, which owns the list navigation walks
  // (search results included). This hook's own list is source-agnostic and must not decide it.
  it("reports hasNextArticle true when the list pane published a next article", () => {
    const currentArticle = { ...sampleArticles[0], id: "selected-article" };

    useUiStore.setState({
      contentMode: "reader",
      browserUrl: null,
      selectedArticleId: "selected-article",
      selection: { type: "all" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "all",
      hasNextArticle: true,
    });
    useArticleListDataMock.mockReturnValue({
      feedId: null,
      // Deliberately the last entry of this hook's own list: the published value still wins.
      filteredArticles: [currentArticle],
      tagId: null,
    });
    useArticleMock.mockReturnValue({ data: currentArticle });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({ kind: "article", hasNextArticle: true });
  });

  it("reports hasNextArticle false when the list pane published no next article", () => {
    const currentArticle = { ...sampleArticles[0], id: "selected-article" };
    const nextArticleInOwnList = { ...sampleArticles[0], id: "next-article" };

    useUiStore.setState({
      contentMode: "reader",
      browserUrl: null,
      selectedArticleId: "selected-article",
      selection: { type: "all" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "all",
      hasNextArticle: false,
    });
    useArticleListDataMock.mockReturnValue({
      feedId: null,
      // This hook's own list has a later article, but navigation would not go there.
      filteredArticles: [currentArticle, nextArticleInOwnList],
      tagId: null,
    });
    useArticleMock.mockReturnValue({ data: currentArticle });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({ kind: "article", hasNextArticle: false });
  });

  it("returns loading instead of not-found while the by-id fetch for a list-absent article is pending", () => {
    setArticleViewState("reader", null);
    useArticleMock.mockReturnValue({ data: undefined, isPending: true });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({ kind: "loading" });
  });

  it("uses the account switch reset instead of surfacing a stale not-found state", () => {
    setArticleViewState("browser", "https://example.com/stale-article");

    useUiStore.getState().selectAccount("acc-2");

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toEqual({
      kind: "empty",
      emptyReason: "no-feeds",
      summary: undefined,
    });
  });

  it("keeps empty-state landing in reader mode when Web Preview was closed for the session", () => {
    const landingArticle = {
      ...sampleArticles[0],
      feed_id: "feed-1",
      url: "https://example.com/landing",
    };
    const previewFeed = {
      ...sampleFeeds[0],
      id: "feed-1",
      reader_mode: "on",
      web_preview_mode: "on",
    };

    useUiStore.setState({
      contentMode: "empty",
      browserUrl: null,
      selectedArticleId: null,
      selection: { type: "feed", feedId: "feed-1" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "unread",
      webPreviewSessionMode: "forced-off",
    });
    useArticleListSourcesMock.mockReturnValue({
      articles: [],
      feeds: [previewFeed],
      sourcePlan: { kind: "feed", mode: "unread" },
      tagId: null,
    });
    useArticleListDataMock.mockReturnValue({
      feedId: "feed-1",
      filteredArticles: [landingArticle],
      tagId: null,
    });
    useArticlesMock.mockReturnValue({ data: [landingArticle] });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({
      kind: "empty",
      landingCandidate: {
        article: { id: landingArticle.id },
        browserUrl: null,
      },
    });
  });

  it("keeps empty-state landing in Web Preview when Web Preview was opened for the session", () => {
    const landingArticle = {
      ...sampleArticles[0],
      feed_id: "feed-1",
      url: "https://example.com/landing",
    };
    const standardFeed = {
      ...sampleFeeds[0],
      id: "feed-1",
      reader_mode: "on",
      web_preview_mode: "off",
    };

    useUiStore.setState({
      contentMode: "empty",
      browserUrl: null,
      selectedArticleId: null,
      selection: { type: "feed", feedId: "feed-1" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "unread",
      webPreviewSessionMode: "forced-on",
    });
    useArticleListSourcesMock.mockReturnValue({
      articles: [],
      feeds: [standardFeed],
      sourcePlan: { kind: "feed", mode: "unread" },
      tagId: null,
    });
    useArticleListDataMock.mockReturnValue({
      feedId: "feed-1",
      filteredArticles: [landingArticle],
      tagId: null,
    });
    useArticlesMock.mockReturnValue({ data: [landingArticle] });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({
      kind: "empty",
      landingCandidate: {
        article: { id: landingArticle.id },
        browserUrl: "https://example.com/landing",
      },
    });
  });

  it("builds empty folder summaries from all folder articles and feed unread totals", () => {
    const visibleArticle = {
      ...sampleArticles[0],
      feed_id: "feed-1",
      is_read: false,
      published_at: "2026-03-01T10:00:00Z",
    };
    const hiddenLatestArticle = {
      ...sampleArticles[1],
      id: "hidden-folder-latest",
      feed_id: "feed-2",
      is_read: false,
      published_at: "2026-04-01T10:00:00Z",
    };
    const folderFeeds = sampleFeeds.slice(0, 2).map((feed) => ({
      ...feed,
      folder_id: "folder-1",
    }));

    useUiStore.setState({
      contentMode: "empty",
      browserUrl: null,
      selectedArticleId: null,
      selection: { type: "folder", folderId: "folder-1" },
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      retainedArticleIds: new Set(),
      viewMode: "unread",
    });
    useFoldersMock.mockReturnValue({
      data: [{ ...sampleFolders[0], id: "folder-1" }],
    });
    useArticleListSourcesMock.mockReturnValue({
      articles: [],
      feeds: folderFeeds,
      sourcePlan: { kind: "folder", mode: "unread" },
      tagId: null,
    });
    useArticleListDataMock.mockReturnValue({
      feedId: null,
      filteredArticles: [visibleArticle],
      tagId: null,
    });
    useFolderArticlesMock.mockReturnValue({
      data: [visibleArticle, hiddenLatestArticle],
    });

    const { result } = renderHook(() => useArticleViewSelection());

    expect(result.current).toMatchObject({
      kind: "empty",
      emptyReason: "default",
      summary: {
        kind: "folder",
        feedCount: 2,
        unreadCount: 5,
        latestArticlePublishedAt: "2026-04-01T10:00:00Z",
      },
    });
  });

  describe("list ordering and grouping from stored preferences", () => {
    const stored: Array<{ name: string; prefs: PreferenceRecord; oldestFirst: boolean; groupBy: string }> = [
      { name: "unset", prefs: {}, oldestFirst: false, groupBy: "date" },
      { name: "legacy sort_unread only", prefs: { sort_unread: "oldest_first" }, oldestFirst: true, groupBy: "date" },
      {
        name: "reading_sort over legacy sort_unread",
        prefs: { reading_sort: "newest_first", sort_unread: "oldest_first" },
        oldestFirst: false,
        groupBy: "date",
      },
      {
        name: "reading_sort oldest_first",
        prefs: { reading_sort: "oldest_first" },
        oldestFirst: true,
        groupBy: "date",
      },
      { name: "invalid reading_sort", prefs: { reading_sort: "bogus" }, oldestFirst: false, groupBy: "date" },
      {
        name: "invalid reading_sort with legacy oldest_first",
        prefs: { reading_sort: "bogus", sort_unread: "oldest_first" },
        oldestFirst: false,
        groupBy: "date",
      },
      { name: "invalid sort_unread", prefs: { sort_unread: "bogus" }, oldestFirst: false, groupBy: "date" },
      { name: "group_by feed", prefs: { group_by: "feed" }, oldestFirst: false, groupBy: "feed" },
      { name: "group_by none", prefs: { group_by: "none" }, oldestFirst: false, groupBy: "none" },
      { name: "invalid group_by", prefs: { group_by: "bogus" }, oldestFirst: false, groupBy: "date" },
      { name: "empty group_by", prefs: { group_by: "" }, oldestFirst: false, groupBy: "date" },
    ];

    it.each(stored)("keeps the list order and grouping for $name", ({ prefs, oldestFirst, groupBy }) => {
      usePreferencesStore.setState({ prefs, loaded: true });

      renderHook(() => useArticleViewSelection());

      const params = useArticleListDataMock.mock.calls[0]?.[0];
      expect(params.sortUnread === "oldest_first").toBe(oldestFirst);
      expect(["none", "feed"].includes(params.groupBy) ? params.groupBy : "date").toBe(groupBy);
    });
  });
});
