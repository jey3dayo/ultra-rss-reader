import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts, sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { FeedTagDto, TagDto } from "@/api/tauri-commands";
import { ArticleList } from "@/components/reader/article-list";
import i18n from "@/lib/i18n";
import { queryKeys, TAGS_QUERY_KEY } from "@/lib/query/query-keys";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

describe("browse scope in the article list header", () => {
  const primaryAccountName = "Local collection with a longer display name";
  const alternateAccountName = "Work collection";
  const primaryFeed = { ...sampleFeeds[0], folder_id: "folder-tech" };
  const alternateFeed = { ...sampleFeeds[0], id: "other-feed", account_id: "acc-2", title: "Other feed" };
  const primaryFeedTag: FeedTagDto = { id: "pick", account_id: "acc-1", name: "推し", feed_ids: [primaryFeed.id] };

  beforeEach(() => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-tech" },
      viewMode: "starred",
    });
    usePreferencesStore.setState({ prefs: {}, loaded: false });
  });

  afterEach(async () => {
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState(usePreferencesStore.getInitialState());
    await i18n.changeLanguage("en");
  });

  function mockReader({
    loadFeedTags = () => [primaryFeedTag],
    loadArticleTags = () => [],
  }: {
    loadFeedTags?: () => FeedTagDto[] | Promise<FeedTagDto[]>;
    loadArticleTags?: () => TagDto[] | Promise<TagDto[]>;
  } = {}) {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return [
            { ...sampleAccounts[0], name: "Local", display_name: primaryAccountName },
            { ...sampleAccounts[1], name: alternateAccountName, display_name: alternateAccountName },
          ];
        case "list_feeds":
          return [primaryFeed, alternateFeed].filter((feed) => feed.account_id === args.accountId);
        case "list_folders":
          return args.accountId === "acc-1"
            ? [{ id: "folder-tech", account_id: "acc-1", name: "Tech", sort_order: 1 }]
            : [];
        case "list_feed_tags":
          return args.accountId === "acc-1" ? loadFeedTags() : [];
        case "list_tags":
          return loadArticleTags();
        case "count_feed_tagged_unread_articles":
          return 1;
        case "search_articles":
        case "list_feed_tagged_articles":
        case "list_articles_by_tag":
          return [];
        default:
          return undefined;
      }
    });
  }

  it("shows the resolved folder and mode, switches accounts, and leaves search and header focus alone", async () => {
    mockReader();
    const user = userEvent.setup();
    const { wrapper } = createQueryWrapper();
    render(<ArticleList />, { wrapper });

    const label = `Tech | STARRED`;
    const fullScope = await screen.findByText(label);
    const dragRegion = fullScope.parentElement?.parentElement?.querySelector("[data-tauri-drag-region]");
    expect(dragRegion).toBeEmptyDOMElement();
    expect(fullScope).toHaveClass("sr-only");
    expect(fullScope.closest("[title]")).toHaveAttribute("title", label);
    expect(fullScope.parentElement?.querySelector("bdi")).toHaveClass("truncate");
    const search = screen.getByRole("button", { name: "Search articles" });
    search.focus();

    act(() => {
      useUiStore.getState().selectAccount("acc-2");
      useUiStore.getState().selectSmartView("starred");
      useUiStore.getState().setViewMode("unread");
    });
    expect(await screen.findByText(`All articles | Unread and starred`)).toBeInTheDocument();
    act(() => {
      useUiStore.getState().selectFeed("other-feed");
      useUiStore.getState().setViewMode("unread");
    });
    expect(await screen.findByText(`Other feed | UNREAD`)).toBeInTheDocument();
    expect(screen.queryByText(label)).not.toBeInTheDocument();
    expect(search).toHaveFocus();

    await user.click(search);
    expect(screen.queryByTestId("reader-browse-scope")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Search articles" })).toHaveAccessibleDescription(
      /Search scope: Work collection › Other feed \| UNREAD/,
    );
  });

  it("uses the selected label and read mode as the complete browse scope", async () => {
    await i18n.changeLanguage("ja");
    useUiStore.setState({ selection: { type: "all", feedTagIds: ["pick"] }, viewMode: "unread" });
    mockReader();
    const { wrapper } = createQueryWrapper();
    render(<ArticleList />, { wrapper });

    expect(await screen.findByText("推し ｜ 未読")).toBeInTheDocument();
    act(() => useUiStore.getState().setViewMode("all"));
    expect(await screen.findByText("推し ｜ すべて")).toBeInTheDocument();
  });

  it("shows Japanese names only while a matching subscription tag can be verified", async () => {
    await i18n.changeLanguage("ja");
    useUiStore.setState({ selection: { type: "folder", folderId: "folder-tech", feedTagIds: ["pick"] } });
    const lookup = createDeferred<FeedTagDto[]>();
    let failed = false;
    mockReader({
      loadFeedTags: () => {
        if (failed) throw { type: "UserVisible", message: "Synthetic tag lookup failure" };
        return lookup.promise;
      },
    });
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(queryKeys.accounts.root, [{ ...sampleAccounts[0], display_name: primaryAccountName }]);
    render(<ArticleList />, { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueryState(queryKeys.feedTags.byAccount("acc-1"))?.status).toBe("pending"),
    );
    expect(screen.queryByTestId("reader-browse-scope")).not.toBeInTheDocument();
    expect(useUiStore.getState().selection).toMatchObject({ type: "folder", feedTagIds: ["pick"] });
    await act(async () => lookup.resolve([primaryFeedTag]));
    const label = `Tech › フィードタグ: 推し ｜ スター`;
    expect(await screen.findByText(label)).toBeInTheDocument();

    failed = true;
    await act(async () => queryClient.invalidateQueries({ queryKey: queryKeys.feedTags.byAccount("acc-1") }));
    const scope = screen.getByTestId("reader-browse-scope");
    expect(await within(scope).findByText(`Tech › フィードタグ: 確認できません ｜ スター`)).toBeInTheDocument();
    expect(within(scope).queryByText(label)).not.toBeInTheDocument();
  });

  it("waits for the selected article tag without changing the selection", async () => {
    await i18n.changeLanguage("en");
    useUiStore.setState({ selection: { type: "tag", tagId: "legacy-tag" } });
    const lookup = createDeferred<TagDto[]>();
    mockReader({ loadArticleTags: () => lookup.promise });
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(queryKeys.accounts.root, [{ ...sampleAccounts[0], display_name: primaryAccountName }]);
    render(<ArticleList />, { wrapper });

    await waitFor(() => expect(queryClient.getQueryState(TAGS_QUERY_KEY)?.status).toBe("pending"));
    expect(screen.queryByTestId("reader-browse-scope")).not.toBeInTheDocument();
    expect(useUiStore.getState().selection).toEqual({ type: "tag", tagId: "legacy-tag" });
    await act(async () => lookup.resolve([{ id: "legacy-tag", name: "Legacy tag", color: null }]));
    expect(await screen.findByText(`Legacy tag | STARRED`)).toBeInTheDocument();
  });
});
