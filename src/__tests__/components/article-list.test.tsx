import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts, sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { MockTauriCommandCall } from "@tests/helpers/tauri-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppError } from "@/api/schemas/error";
import { AppConfirmDialog } from "@/components/app-confirm-dialog";
import { ArticleList } from "@/components/reader/article-list";
import { ArticleView } from "@/components/reader/article-view";
import { Sidebar } from "@/components/reader/sidebar";
import { APP_EVENTS } from "@/constants/events";
import * as articleHooks from "@/hooks/use-articles";
import * as tagHooks from "@/hooks/use-tags";
import { executeAction } from "@/lib/actions";
import { keyboardEvents } from "@/lib/keyboard/keyboard-shortcuts";
import { queryKeys } from "@/lib/query/query-invalidation";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const asHtmlDivElementOrNull = (element: Element | null, message: string): HTMLDivElement | null => {
  if (element === null) {
    return null;
  }
  expect(element).toBeInstanceOf(HTMLDivElement);
  if (!(element instanceof HTMLDivElement)) {
    throw new Error(message);
  }
  return element;
};

function requireStringArray(value: unknown, fieldName: string): string[] {
  if (Array.isArray(value) && value.every((item): item is string => typeof item === "string")) {
    return value;
  }

  throw new Error(`${fieldName} must be a string array`);
}

type ArticlesResult = ReturnType<typeof articleHooks.useArticles>;
type AccountArticlesResult = ReturnType<typeof articleHooks.useAccountArticles>;
type RecentArticlesResult = ReturnType<typeof articleHooks.useRecentArticles>;
type TagArticlesResult = ReturnType<typeof tagHooks.useArticlesByTag>;

function articlesResult(result: Pick<ArticlesResult, "data" | "isLoading">): ArticlesResult {
  return result as ArticlesResult;
}

function accountArticlesResult(result: Pick<AccountArticlesResult, "data" | "isLoading">): AccountArticlesResult {
  return result as AccountArticlesResult;
}

function recentArticlesResult(result: Pick<RecentArticlesResult, "data" | "isLoading">): RecentArticlesResult {
  return result as RecentArticlesResult;
}

function tagArticlesResult(result: Pick<TagArticlesResult, "data" | "isLoading">): TagArticlesResult {
  return result as TagArticlesResult;
}

function createDomRect({
  left = 0,
  top,
  width = 0,
  height,
}: {
  left?: number;
  top: number;
  width?: number;
  height: number;
}) {
  return new DOMRect(left, top, width, height);
}

describe("ArticleList", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: false });
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return sampleArticles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return sampleArticles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_starred_articles":
          return sampleArticles.filter(
            (article) =>
              article.is_starred &&
              sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles_by_tag":
          return [sampleArticles[0]];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });
  });

  it.each([
    {
      label: "feed",
      selection: { type: "feed", feedId: "feed-1" } as const,
      initialArticle: { ...sampleArticles[0], id: "feed-snapshot", title: "Feed Snapshot Article" },
    },
    {
      label: "all",
      selection: { type: "all" } as const,
      initialArticle: { ...sampleArticles[0], id: "all-snapshot", title: "All Snapshot Article" },
    },
    {
      label: "recent",
      selection: { type: "smart", kind: "recent" } as const,
      initialArticle: { ...sampleArticles[0], id: "recent-snapshot", title: "Recent Snapshot Article" },
    },
    {
      label: "tag",
      selection: { type: "tag", tagId: "tag-1" } as const,
      initialArticle: { ...sampleArticles[0], id: "tag-snapshot", title: "Tag Snapshot Article" },
    },
  ])(
    "keeps the $label list visible while the primary source revalidates",
    async ({ label, selection, initialArticle }) => {
      const articlesSpy = vi.spyOn(articleHooks, "useArticles");
      const accountArticlesSpy = vi.spyOn(articleHooks, "useAccountArticles");
      const recentArticlesSpy = vi.spyOn(articleHooks, "useRecentArticles");
      const tagArticlesSpy = vi.spyOn(tagHooks, "useArticlesByTag");

      articlesSpy.mockReturnValue(articlesResult({ data: undefined, isLoading: false }));
      accountArticlesSpy.mockReturnValue(accountArticlesResult({ data: undefined, isLoading: false }));
      recentArticlesSpy.mockReturnValue(recentArticlesResult({ data: undefined, isLoading: false }));
      tagArticlesSpy.mockReturnValue(tagArticlesResult({ data: undefined, isLoading: false }));

      if (label === "feed") {
        articlesSpy.mockReturnValue(
          articlesResult({
            data: [initialArticle],
            isLoading: false,
          }),
        );
      } else if (label === "all") {
        accountArticlesSpy.mockReturnValue(
          accountArticlesResult({
            data: [initialArticle],
            isLoading: false,
          }),
        );
      } else if (label === "recent") {
        recentArticlesSpy.mockReturnValue(
          recentArticlesResult({
            data: [initialArticle],
            isLoading: false,
          }),
        );
      } else {
        tagArticlesSpy.mockReturnValue(
          tagArticlesResult({
            data: [initialArticle],
            isLoading: false,
          }),
        );
      }

      useUiStore.setState({
        ...useUiStore.getInitialState(),
        selectedAccountId: "acc-1",
        selection,
        viewMode: "all",
      });

      const { rerender } = render(<ArticleList />, { wrapper: createWrapper() });

      await waitFor(() => {
        expect(screen.getByText(initialArticle.title)).toBeInTheDocument();
      });

      if (label === "feed") {
        articlesSpy.mockReturnValue(
          articlesResult({
            data: undefined,
            isLoading: true,
          }),
        );
      } else if (label === "all") {
        accountArticlesSpy.mockReturnValue(
          accountArticlesResult({
            data: undefined,
            isLoading: true,
          }),
        );
      } else if (label === "recent") {
        recentArticlesSpy.mockReturnValue(
          recentArticlesResult({
            data: undefined,
            isLoading: true,
          }),
        );
      } else {
        tagArticlesSpy.mockReturnValue(
          tagArticlesResult({
            data: undefined,
            isLoading: true,
          }),
        );
      }

      rerender(<ArticleList />);

      await waitFor(() => {
        expect(screen.getByText(initialArticle.title)).toBeInTheDocument();
      });
    },
  );

  it("does not reuse a feed snapshot after switching to the all-articles context", async () => {
    const articlesSpy = vi.spyOn(articleHooks, "useArticles");
    const accountArticlesSpy = vi.spyOn(articleHooks, "useAccountArticles");
    const tagArticlesSpy = vi.spyOn(tagHooks, "useArticlesByTag");

    articlesSpy.mockReturnValue(articlesResult({ data: undefined, isLoading: false }));
    accountArticlesSpy.mockReturnValue(accountArticlesResult({ data: undefined, isLoading: false }));
    tagArticlesSpy.mockReturnValue(tagArticlesResult({ data: undefined, isLoading: false }));

    articlesSpy.mockImplementation((feedId) => {
      if (feedId === "feed-1") {
        return articlesResult({
          data: [{ ...sampleArticles[0], id: "feed-1-snapshot", title: "Feed 1 Snapshot Article" }],
          isLoading: false,
        });
      }

      return articlesResult({
        data: undefined,
        isLoading: false,
      });
    });
    accountArticlesSpy.mockImplementation((accountId) => {
      if (accountId === "acc-1" && useUiStore.getState().selection.type === "all") {
        return accountArticlesResult({
          data: undefined,
          isLoading: true,
        });
      }

      return accountArticlesResult({
        data: undefined,
        isLoading: false,
      });
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectFeed("feed-1");

    const { rerender } = render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText("Feed 1 Snapshot Article")).toBeInTheDocument();
    });

    useUiStore.getState().selectAll();
    rerender(<ArticleList />);

    await waitFor(() => {
      expect(screen.queryByText("Feed 1 Snapshot Article")).not.toBeInTheDocument();
    });
  });

  it("renders tagged articles in the list", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectTag("tag-1");

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });
  });

  it.each(["unread", "starred"] as const)(
    "opens a read-only tagged article from the sidebar with all selected after the %s filter",
    async (priorFilter) => {
      const tag = { id: "tag-1", name: "Later", color: "#3b82f6" };
      const readArticle = {
        ...sampleArticles[0],
        id: "tag-read",
        title: "Read-only tagged article",
        is_read: true,
        is_starred: false,
      };
      setupTauriMocks((cmd, args) => {
        switch (cmd) {
          case "list_accounts":
            return sampleAccounts;
          case "list_feeds":
            return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
          case "list_folders":
          case "list_feed_tags":
            return [];
          case "list_tags":
            return [tag];
          case "get_tag_article_counts":
            return { [tag.id]: 1 };
          case "list_articles_by_tag":
            return args.mode === "all" ? [readArticle] : [];
          case "list_account_articles":
          case "list_starred_articles":
          case "list_articles":
          case "search_articles":
            return [];
          default:
            return undefined;
        }
      });
      const user = userEvent.setup();
      useUiStore.getState().selectAccount("acc-1");
      useUiStore.getState().setViewMode(priorFilter);

      render(
        <>
          <Sidebar />
          <ArticleList />
        </>,
        { wrapper: createWrapper() },
      );

      await user.click(await screen.findByRole("button", { name: /Later/ }));

      await waitFor(() => {
        expect(useUiStore.getState().selection).toEqual({ type: "tag", tagId: "tag-1" });
        expect(useUiStore.getState().viewMode).toBe("all");
      });
      expect(screen.getByRole("button", { name: "ALL" })).toHaveAttribute("aria-pressed", "true");
      expect(await screen.findByText("Read-only tagged article")).toBeInTheDocument();
    },
  );

  it("keeps manual footer filters after tagged article list refreshes", async () => {
    const tag = { id: "tag-1", name: "Later", color: "#3b82f6" };
    const readArticle = {
      ...sampleArticles[0],
      id: "tag-read",
      title: "Tagged read article",
      is_read: true,
      is_starred: false,
    };
    const unreadArticle = {
      ...sampleArticles[0],
      id: "tag-unread",
      title: "Tagged unread article",
      is_read: false,
      is_starred: false,
    };
    const starredArticle = {
      ...sampleArticles[1],
      id: "tag-starred",
      title: "Tagged starred article",
      is_read: true,
      is_starred: true,
    };
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_folders":
        case "list_feed_tags":
          return [];
        case "list_tags":
          return [tag];
        case "get_tag_article_counts":
          return { [tag.id]: 3 };
        case "list_articles_by_tag": {
          const mode = args.mode ?? "all";
          return [readArticle, unreadArticle, starredArticle].filter((article) => {
            if (mode === "unread") return !article.is_read;
            if (mode === "starred") return article.is_starred;
            return true;
          });
        }
        case "list_account_articles":
        case "list_starred_articles":
        case "list_articles":
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper();
    useUiStore.getState().selectAccount("acc-1");

    render(
      <>
        <Sidebar />
        <ArticleList />
      </>,
      { wrapper },
    );

    await user.click(await screen.findByRole("button", { name: /Later/ }));
    expect(await screen.findByText("Tagged read article")).toBeInTheDocument();
    expect(screen.getByText("Tagged unread article")).toBeInTheDocument();
    expect(screen.getByText("Tagged starred article")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "UNREAD" }));
    await waitFor(() => expect(useUiStore.getState().viewMode).toBe("unread"));
    expect(await screen.findByText("Tagged unread article")).toBeInTheDocument();
    expect(screen.queryByText("Tagged read article")).not.toBeInTheDocument();
    expect(screen.queryByText("Tagged starred article")).not.toBeInTheDocument();

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.articlesByTag.root });
    });
    expect(useUiStore.getState().viewMode).toBe("unread");
    expect(screen.getByRole("button", { name: "UNREAD" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Tagged unread article")).toBeInTheDocument();
    expect(screen.queryByText("Tagged read article")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "STARRED" }));
    await waitFor(() => expect(useUiStore.getState().viewMode).toBe("starred"));
    expect(await screen.findByText("Tagged starred article")).toBeInTheDocument();
    expect(screen.queryByText("Tagged read article")).not.toBeInTheDocument();
    expect(screen.queryByText("Tagged unread article")).not.toBeInTheDocument();

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.articlesByTag.root });
    });
    expect(useUiStore.getState().viewMode).toBe("starred");
    expect(screen.getByRole("button", { name: "STARRED" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Tagged starred article")).toBeInTheDocument();
    expect(screen.queryByText("Tagged unread article")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "ALL" }));
    await waitFor(() => expect(useUiStore.getState().viewMode).toBe("all"));
    expect(await screen.findByText("Tagged read article")).toBeInTheDocument();
    expect(screen.getByText("Tagged unread article")).toBeInTheDocument();
    expect(screen.getByText("Tagged starred article")).toBeInTheDocument();
  });

  it.each(["unread", "starred"] as const)(
    "shows a read-only tagged article when mouse back and forward restore the tag from a %s context",
    async (priorContext) => {
      const tag = { id: "tag-1", name: "Later", color: "#3b82f6" };
      const readArticle = {
        ...sampleArticles[0],
        id: "tag-read-history",
        title: "Read-only history tagged article",
        is_read: true,
        is_starred: false,
      };
      setupTauriMocks((cmd, args) => {
        switch (cmd) {
          case "list_accounts":
            return sampleAccounts;
          case "list_feeds":
            return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
          case "list_folders":
          case "list_feed_tags":
            return [];
          case "list_tags":
            return [tag];
          case "get_tag_article_counts":
            return { [tag.id]: 1 };
          case "list_articles_by_tag":
            return args.mode === "all" ? [readArticle] : [];
          case "list_account_articles":
          case "list_starred_articles":
          case "list_articles":
          case "search_articles":
            return [];
          default:
            return undefined;
        }
      });
      useUiStore.getState().selectAccount("acc-1");
      useUiStore.getState().selectSmartView(priorContext);
      useUiStore.getState().selectTagFromCurrentContext("tag-1");
      useUiStore.getState().selectSmartView(priorContext === "unread" ? "starred" : "unread");

      render(<ArticleList />, { wrapper: createWrapper() });

      act(() => executeAction("mouse-back"));

      await waitFor(() => {
        expect(useUiStore.getState().selection).toEqual({ type: "tag", tagId: "tag-1" });
        expect(useUiStore.getState().viewMode).toBe("all");
      });
      expect(await screen.findByText("Read-only history tagged article")).toBeInTheDocument();

      act(() => executeAction("mouse-back"));

      await waitFor(() => {
        expect(useUiStore.getState().selection).toEqual({ type: "smart", kind: priorContext });
        expect(useUiStore.getState().viewMode).toBe(priorContext);
      });

      act(() => executeAction("mouse-forward"));

      await waitFor(() => {
        expect(useUiStore.getState().selection).toEqual({ type: "tag", tagId: "tag-1" });
        expect(useUiStore.getState().viewMode).toBe("all");
      });
      expect(await screen.findByText("Read-only history tagged article")).toBeInTheDocument();
    },
  );

  it("keeps the article list pane dark-surface ready in dark mode", () => {
    const { container } = render(<ArticleList />, { wrapper: createWrapper() });

    expect(container.firstElementChild).toHaveClass(
      "border-r",
      "border-[var(--subscriptions-pane-divider)]",
      "bg-[image:var(--reader-list-pane-surface)]",
    );
  });

  it("renders only articles from the selected folder", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-tech" },
      viewMode: "all",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_folders":
          return [{ id: "folder-comic", account_id: "acc-1", name: "Comics", sort_order: 1 }];
        case "list_feeds":
          return [
            { ...sampleFeeds[0], id: "feed-tech", folder_id: "folder-tech", account_id: args.accountId },
            { ...sampleFeeds[1], id: "feed-news", folder_id: "folder-news", account_id: args.accountId },
          ];
        case "list_account_articles":
          return [
            { ...sampleArticles[0], id: "art-tech", title: "Tech Article", feed_id: "feed-tech" },
            { ...sampleArticles[1], id: "art-news", title: "News Article", feed_id: "feed-news" },
          ];
        case "list_folder_articles":
          return [{ ...sampleArticles[0], id: "art-tech", title: "Tech Article", feed_id: "feed-tech" }];
        case "list_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText("Tech Article")).toBeInTheDocument();
      expect(screen.queryByText("News Article")).not.toBeInTheDocument();
    });
  });

  it("keeps folder scope when showing search results", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-tech" },
      viewMode: "all",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            { ...sampleFeeds[0], id: "feed-tech", folder_id: "folder-tech", account_id: args.accountId },
            { ...sampleFeeds[1], id: "feed-news", folder_id: "folder-news", account_id: args.accountId },
          ];
        case "list_account_articles":
          return [];
        case "list_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          expect(args.scope).toEqual({ kind: "folder", id: "folder-tech" });
          return [{ ...sampleArticles[0], id: "art-tech", title: "Tech Article", feed_id: "feed-tech" }];
        default:
          return undefined;
      }
    });

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Search articles" }));
    await user.type(screen.getByRole("textbox", { name: "Search articles" }), "Article");

    await waitFor(() => {
      expect(screen.getByText("Tech Article")).toBeInTheDocument();
      expect(screen.queryByText("News Article")).not.toBeInTheDocument();
    });
  });

  it("keeps article list content mounted while search results change", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "all" },
      viewMode: "all",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
        case "list_articles":
          return [];
        case "search_articles": {
          const query = typeof args.query === "string" ? args.query.toLowerCase() : "";
          return query.includes("second")
            ? [{ ...sampleArticles[1], id: "search-second", title: "Second search match", is_read: false }]
            : [{ ...sampleArticles[0], id: "search-first", title: "First search match" }];
        }
        default:
          return undefined;
      }
    });

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Search articles" }));
    const searchInput = screen.getByRole("textbox", { name: "Search articles" });
    await user.type(searchInput, "first");
    await waitFor(() => expect(screen.getByText("First search match")).toBeInTheDocument());

    const scrollContent = screen.getByTestId("article-list-scroll-content");
    await user.clear(searchInput);
    await user.type(searchInput, "second");

    await waitFor(() => {
      expect(screen.getByText("Second search match")).toBeInTheDocument();
      expect(screen.queryByText("First search match")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("article-list-scroll-content")).toBe(scrollContent);
  });

  it("focuses the article search input when clicking the active search button", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "unread" },
      viewMode: "unread",
    });

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    const searchButton = await screen.findByRole("button", { name: "Search articles" });
    await user.click(searchButton);

    const searchInput = screen.getByRole("textbox", { name: "Search articles" });
    await waitFor(() => expect(searchInput).toHaveFocus());

    const closeSearchButton = screen.getByRole("button", { name: "Close search" });
    closeSearchButton.focus();
    expect(closeSearchButton).toHaveFocus();

    await user.click(searchButton);

    await waitFor(() => expect(searchInput).toHaveFocus());
    expect(searchInput).toBeInTheDocument();
  });

  it("keeps smart starred search results limited to starred articles while all mode shows both read and unread matches", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "starred" },
      viewMode: "all",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
          return [];
        case "list_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          expect(args.scope).toEqual({ kind: "account", mode: "starred" });
          return [
            {
              ...sampleArticles[0],
              id: "smart-starred-unread",
              title: "Smart Search Starred Unread",
              is_read: false,
              is_starred: true,
            },
            {
              ...sampleArticles[1],
              id: "smart-starred-read",
              title: "Smart Search Starred Read",
              is_read: true,
              is_starred: true,
            },
          ];
        default:
          return undefined;
      }
    });

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Search articles" }));
    await user.type(screen.getByRole("textbox", { name: "Search articles" }), "Smart");

    await waitFor(() => {
      expect(screen.getByText("Smart Search Starred Unread")).toBeInTheDocument();
      expect(screen.getByText("Smart Search Starred Read")).toBeInTheDocument();
    });
  });

  it("only broadens a settled empty search, keeps the query, and restores the original unread feed scope", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");

    const user = userEvent.setup();
    const { wrapper, queryClient } = createQueryWrapper();
    const available = createDeferred<never[]>();
    const refetch = createDeferred<never[]>();
    const otherMatch = {
      ...sampleArticles[0],
      id: "match-other-feed",
      feed_id: "feed-2",
      title: "Read match from another feed",
      is_read: true,
    };
    const searchRequests: { accountId: unknown; query: unknown; scope: unknown }[] = [];
    let stage: "pending" | "failure" | "empty" | "refetch" = "pending";
    setupTauriMocks((cmd, args) => {
      if (cmd === "list_accounts") return sampleAccounts;
      if (cmd === "list_feeds") return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
      if (cmd === "search_articles") {
        searchRequests.push({ accountId: args.accountId, query: args.query, scope: args.scope });
        if (!args.scope) return [otherMatch];
        if (stage === "pending") return available.promise;
        if (stage === "refetch") return refetch.promise;
        if (stage === "failure") throw { type: "Retryable", message: "Network offline" } satisfies AppError;
        return [];
      }
      return undefined;
    });
    render(<ArticleList />, { wrapper });

    await user.click(await screen.findByRole("button", { name: "Search articles" }));
    const input = screen.getByRole("textbox", { name: "Search articles" });
    const broadenLabel = "Search all articles in this account";
    await user.type(input, "Nope");
    await waitFor(() => expect(searchRequests).toHaveLength(1));
    expect(input).toHaveAccessibleDescription(/Search scope:.*Unread/i);
    expect(screen.queryByRole("button", { name: broadenLabel })).not.toBeInTheDocument();

    stage = "failure";
    await act(async () => {
      available.reject({ type: "Retryable", message: "Network offline" } satisfies AppError);
    });
    expect(await screen.findByText("Cannot refresh articles")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: broadenLabel })).not.toBeInTheDocument();
    stage = "empty";
    await act(async () => queryClient.invalidateQueries());

    const beforeRefetch = searchRequests.length;
    stage = "refetch";
    act(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.search.root });
    });
    await waitFor(() => expect(searchRequests).toHaveLength(beforeRefetch + 1));
    await user.click(screen.getByRole("button", { name: broadenLabel }));
    stage = "empty";
    await act(async () => refetch.resolve([]));
    expect(await screen.findByText(otherMatch.title)).toBeInTheDocument();
    expect(input).toHaveValue("Nope");
    expect(input).toHaveAccessibleDescription(/Search scope:.*All articles.*All/i);
    expect(searchRequests).toContainEqual({ accountId: "acc-1", query: "Nope", scope: undefined });
    expect(useUiStore.getState()).toMatchObject({ selection: { type: "feed", feedId: "feed-1" }, viewMode: "unread" });

    act(() => useUiStore.getState().selectFeed("feed-1"));
    expect(screen.getByText(otherMatch.title)).toBeInTheDocument();
    expect(input).toHaveAccessibleDescription(/Search scope:.*All articles.*All/i);

    await user.click(screen.getByRole("button", { name: "Return to the original search scope" }));
    expect(await screen.findByRole("button", { name: broadenLabel })).toBeInTheDocument();
    expect(input).toHaveValue("Nope");
    expect(input).toHaveAccessibleDescription(/Search scope:.*Unread/i);

    await user.click(screen.getByRole("button", { name: broadenLabel }));
    expect(
      screen.getByRole("button", { name: "Mark all as read is unavailable during account-wide search" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "ALL" })).toBeDisabled();
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveAttribute("data-selected-mode", "all");
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveClass("opacity-[0.45]");
    await user.clear(input);
    expect(screen.getByRole("button", { name: "UNREAD" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("sliding-selection-indicator")).not.toHaveClass("opacity-[0.45]");
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Return to the original search scope" })).not.toBeInTheDocument();
    expect(input).toHaveAccessibleDescription(/Search scope:.*Unread/i);
    await user.type(input, "Nope");
    await user.click(await screen.findByRole("button", { name: broadenLabel }));
    act(() => useUiStore.getState().selectAccount("acc-2"));
    expect(screen.queryByRole("textbox", { name: "Search articles" })).not.toBeInTheDocument();
    expect(searchRequests.some(({ accountId }) => accountId === "acc-2")).toBe(false);
  });

  it.each(["unread", "starred"] as const)(
    "exits expanded search when switching between all articles and the equivalent %s smart view",
    async (mode) => {
      useUiStore.setState({ selectedAccountId: "acc-1", selection: { type: "all" }, viewMode: mode });
      const outsideScope = {
        ...sampleArticles[0],
        id: "outside-filter",
        title: "Read unstarred match",
        is_read: true,
        is_starred: false,
      };
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_accounts") return sampleAccounts;
        if (cmd === "list_feeds") return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        if (cmd === "search_articles") return args.scope ? [] : [outsideScope];
        return undefined;
      });

      const user = userEvent.setup();
      render(<ArticleList />, { wrapper: createWrapper() });
      await user.click(await screen.findByRole("button", { name: "Search articles" }));
      const input = screen.getByRole("textbox", { name: "Search articles" });
      const broadenLabel = "Search all articles in this account";
      const restoreLabel = "Return to the original search scope";
      await user.type(input, "Nope");

      for (const navigate of [
        () => useUiStore.getState().selectSmartView(mode),
        () => useUiStore.getState().selectAll(),
      ]) {
        await user.click(await screen.findByRole("button", { name: broadenLabel }));
        expect(await screen.findByText(outsideScope.title)).toBeInTheDocument();

        act(navigate);

        expect(screen.queryByRole("button", { name: restoreLabel })).not.toBeInTheDocument();
        expect(screen.queryByText(outsideScope.title)).not.toBeInTheDocument();
        expect(input).toHaveValue("Nope");
        expect(input).toHaveAccessibleDescription(new RegExp(mode, "i"));
      }
    },
  );

  it("describes the actual folder and subscription tag used by a search", async () => {
    const selection = { type: "folder", folderId: "folder-tech", feedTagIds: ["work"] } satisfies ReturnType<
      typeof useUiStore.getState
    >["selection"];
    useUiStore.setState({ selectedAccountId: "acc-1", selection, viewMode: "starred" });
    const taggedSearch = vi.fn((_args: Record<string, unknown>) => []);
    setupTauriMocks((cmd, args) => {
      if (cmd === "list_accounts") return sampleAccounts;
      if (cmd === "list_feeds") return [{ ...sampleFeeds[0], folder_id: "folder-tech" }];
      if (cmd === "list_folders") return [{ id: "folder-tech", account_id: "acc-1", name: "Tech", sort_order: 1 }];
      if (cmd === "list_feed_tags")
        return [{ id: "work", account_id: "acc-1", name: "Work tag", feed_ids: ["feed-1"] }];
      if (cmd === "list_feed_tagged_articles") return [];
      if (cmd === "count_feed_tagged_unread_articles") return 0;
      if (cmd === "search_feed_tagged_articles") return taggedSearch(args);
      return undefined;
    });

    render(<ArticleList />, { wrapper: createWrapper() });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Search articles" }));
    const input = screen.getByRole("textbox", { name: "Search articles" });
    await user.type(input, "term");
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("button", { name: "Search all articles in this account" })).toBeInTheDocument();
    expect(input).toHaveValue("term");
    expect(input).toHaveFocus();
    expect(input).toHaveAccessibleDescription(/Search scope: Local › Tech › Feed tags: Work tag \| Starred/i);
    expect(taggedSearch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        scope: { kind: "folder", accountId: "acc-1", folderId: "folder-tech", tagIds: ["work"] },
        mode: "starred",
        query: "term",
      }),
    );
  });

  // The next-article control must follow the list that navigation actually walks. While search is
  // active that list is the search result list, even though the article itself is fetched by id.
  function setupSearchNavigationMocks(searchMatches: typeof sampleArticles) {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return sampleArticles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return sampleArticles;
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return searchMatches;
        case "get_article":
          return (
            searchMatches.find((article) => article.id === args.articleId) ??
            sampleArticles.find((article) => article.id === args.articleId)
          );
        default:
          return undefined;
      }
    });
  }

  async function openSearchResultInReader(query: string, matchTitle: string) {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().setViewMode("all");

    const user = userEvent.setup();
    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    await user.click(await screen.findByRole("button", { name: "Search articles" }));
    await user.type(screen.getByRole("textbox", { name: "Search articles" }), query);

    const matchRow = await screen.findByRole("option", { name: new RegExp(matchTitle, "i") });
    await user.click(matchRow);

    // Guard against a vacuous assertion: the reader body must actually be rendered before
    // checking whether it shows the next-article control.
    await screen.findByTestId("article-reader-scroll-area");
  }

  it("hides the next-article control when the selected search result is the last match", async () => {
    const onlyMatch = { ...sampleArticles[0], id: "search-only-match", title: "Only Search Match" };
    setupSearchNavigationMocks([onlyMatch]);

    await openSearchResultInReader("Only", "Only Search Match");

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("search-only-match");
    });
    expect(screen.queryByRole("button", { name: "Next article" })).not.toBeInTheDocument();
  });

  it("keeps the next-article control when a later search result exists", async () => {
    const firstMatch = { ...sampleArticles[0], id: "search-match-1", title: "First Search Match" };
    const secondMatch = { ...sampleArticles[1], id: "search-match-2", title: "Second Search Match" };
    setupSearchNavigationMocks([firstMatch, secondMatch]);

    await openSearchResultInReader("Search Match", "First Search Match");

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("search-match-1");
    });
    expect(await screen.findByRole("button", { name: "Next article" })).toBeInTheDocument();
  });

  it("keeps the current list visible until the debounced search actually starts", async () => {
    useUiStore.getState().selectAccount("acc-1");

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Search articles" }));
    await user.type(screen.getByRole("textbox", { name: "Search articles" }), "Nope");

    expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    expect(screen.queryByText('No matches for "Nope"')).not.toBeInTheDocument();
  });

  it("lets mobile users navigate back to the sidebar", async () => {
    useUiStore.setState({ layoutMode: "mobile" });
    useUiStore.getState().selectAccount("acc-1");

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Show sidebar" }));

    expect(useUiStore.getState().focusedPane).toBe("sidebar");
  });

  it("shows a labeled compact sidebar affordance and navigates back to the sidebar", async () => {
    useUiStore.setState({ layoutMode: "compact", focusedPane: "list" });
    useUiStore.getState().selectAccount("acc-1");

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });

    expect(screen.getByText("Subscriptions")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show sidebar" }));

    expect(useUiStore.getState().focusedPane).toBe("sidebar");
  });

  it("keeps the article list header aligned while web preview owns the content pane", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.setState({
      layoutMode: "wide",
      focusedPane: "content",
      sidebarOpen: true,
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/1",
      webPreviewSessionMode: "forced-on",
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: "Show sidebar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hide sidebar" })).not.toBeInTheDocument();
    expect(screen.getByRole("listbox", { name: "Article list" })).toBeInTheDocument();
  });

  it("selects the clicked article row immediately while web preview loads the next article", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
          return sampleArticles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles":
          return sampleArticles.filter((article) => article.feed_id === args.feedId);
        case "create_or_update_browser_webview":
          return {
            url: args.url,
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
            load_generation: 1,
          };
        case "set_browser_webview_bounds":
        case "close_browser_webview":
          return null;
        default:
          return undefined;
      }
    });
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.setState({
      layoutMode: "wide",
      focusedPane: "content",
      sidebarOpen: true,
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/1",
      webPreviewSessionMode: "forced-on",
      viewMode: "all",
    });

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    const firstRow = await screen.findByRole("option", { name: /First Article/ });
    const secondRow = await screen.findByRole("option", { name: /Second Article/ });
    expect(firstRow).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByTestId("browser-loading-state")).toHaveTextContent("Loading First Article");

    await userEvent.setup().click(secondRow);

    expect(secondRow).toHaveAttribute("aria-selected", "true");
    expect(firstRow).toHaveAttribute("aria-selected", "false");
    expect(useUiStore.getState().selectedArticleId).toBe("art-2");
    await waitFor(() => {
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/2");
    });
    expect(await screen.findByTestId("browser-loading-state")).toHaveTextContent("Loading Second Article");
  });

  it("returns focus to the web preview toggle when closing web preview", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    const openBrowserButton = await screen.findByRole("button", { name: "Open Web Preview" });
    openBrowserButton.focus();

    window.dispatchEvent(new Event(keyboardEvents.openInAppBrowser));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
    });

    const host = await screen.findByTestId("browser-webview-host");
    host.setAttribute("tabindex", "-1");
    host.focus();
    expect(host).toHaveFocus();

    window.dispatchEvent(new Event(keyboardEvents.closeBrowserOverlay));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().focusedPane).toBe("list");
      expect(screen.getByRole("button", { name: "Open Web Preview" })).toHaveFocus();
    });
  });

  it("navigates articles from a focused list option using local key handling", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(<ArticleList />, { wrapper: createWrapper() });

    const firstOption = await screen.findByRole("option", { name: /First Article/ });
    firstOption.focus();
    expect(firstOption).toHaveFocus();

    fireEvent.keyDown(firstOption, { key: "j" });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
      expect(useUiStore.getState().articleNavigationDirection).toBe(1);
      expect(screen.getByRole("option", { name: /Second Article/ })).toHaveFocus();
    });
  });

  it("does not emit toggle-read for an IME-owned keyCode from a focused list option", async () => {
    const toggleRead = vi.fn();
    window.addEventListener(keyboardEvents.toggleRead, toggleRead);

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(<ArticleList />, { wrapper: createWrapper() });

    const firstOption = await screen.findByRole("option", { name: /First Article/ });
    firstOption.focus();
    expect(firstOption).toHaveFocus();

    try {
      fireEvent.keyDown(firstOption, { key: "m", keyCode: 229 });

      expect(toggleRead).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(keyboardEvents.toggleRead, toggleRead);
    }
  });

  it("navigates articles with arrow keys from a focused list option", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(<ArticleList />, { wrapper: createWrapper() });

    const firstOption = await screen.findByRole("option", { name: /First Article/ });
    firstOption.focus();
    expect(firstOption).toHaveFocus();

    fireEvent.keyDown(firstOption, { key: "ArrowDown" });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
      expect(useUiStore.getState().articleNavigationDirection).toBe(1);
      expect(screen.getByRole("option", { name: /Second Article/ })).toHaveFocus();
    });

    fireEvent.keyDown(screen.getByRole("option", { name: /Second Article/ }), { key: "ArrowUp" });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().articleNavigationDirection).toBe(-1);
      expect(screen.getByRole("option", { name: /First Article/ })).toHaveFocus();
    });
  });

  it("moves from the focused article row to the article pane with ArrowRight", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    const firstOption = await screen.findByRole("option", { name: /First Article/ });
    firstOption.focus();
    expect(firstOption).toHaveFocus();

    fireEvent.keyDown(firstOption, { key: "ArrowRight" });

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().focusedPane).toBe("content");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(screen.getByTestId("article-pane")).toHaveFocus();
    });
  });

  it("selects a focused unselected article and moves to the article pane with ArrowRight", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().clearArticle();

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    const secondOption = await screen.findByRole("option", { name: /Second Article/ });
    secondOption.focus();
    expect(secondOption).toHaveFocus();

    fireEvent.keyDown(secondOption, { key: "ArrowRight" });

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().focusedPane).toBe("content");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(screen.getByTestId("article-pane")).toHaveFocus();
    });
  });

  it("returns focus from the article list to the selected feed with ArrowLeft", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_folders":
        case "list_tags":
          return [];
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return sampleArticles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return sampleArticles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "get_tag_article_counts":
          return {};
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");
    useUiStore.setState({ focusedPane: "list" });

    render(
      <>
        <Sidebar />
        <ArticleList />
      </>,
      { wrapper: createWrapper() },
    );

    const firstOption = await screen.findByRole("option", { name: /First Article/ });
    firstOption.focus();
    expect(firstOption).toHaveFocus();

    fireEvent.keyDown(firstOption, { key: "ArrowLeft" });

    await waitFor(() => {
      expect(useUiStore.getState().focusedPane).toBe("sidebar");
      expect(document.querySelector('[data-feed-id="feed-1"]')).toHaveFocus();
    });
  });

  it("returns focus from the article list to the selected smart view with ArrowLeft", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_folders":
        case "list_tags":
          return [];
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
          return sampleArticles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "get_tag_article_counts":
          return {};
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectSmartView("unread");
    useUiStore.getState().selectArticle("art-1");
    useUiStore.setState({ focusedPane: "list" });

    render(
      <>
        <Sidebar />
        <ArticleList />
      </>,
      { wrapper: createWrapper() },
    );

    const firstOption = await screen.findByRole("option", { name: /First Article/ });
    firstOption.focus();
    expect(firstOption).toHaveFocus();

    fireEvent.keyDown(firstOption, { key: "ArrowLeft" });

    await waitFor(() => {
      expect(useUiStore.getState().focusedPane).toBe("sidebar");
      expect(screen.getByRole("button", { name: /Unread/ })).toHaveFocus();
    });
  });

  it("focuses the first article row and opens it with Enter when the list pane becomes active", async () => {
    const user = userEvent.setup();

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    const firstOption = await screen.findByRole("option", { name: /First Article/ });

    await waitFor(() => {
      expect(firstOption).toHaveFocus();
    });

    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).toBe("reader");
    });
  });

  it("queues focused-row navigation while browser close is in flight", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");
    useUiStore.setState({
      browserCloseInFlight: true,
      pendingBrowserCloseAction: null,
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    const firstOption = await screen.findByRole("option", { name: /First Article/ });
    firstOption.focus();
    expect(firstOption).toHaveFocus();

    fireEvent.keyDown(firstOption, { key: "j" });

    await waitFor(() => {
      expect(useUiStore.getState().pendingBrowserCloseAction).toBe("next-article");
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
    });
  });

  it("keeps web preview open when navigating to the next article", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    await screen.findByRole("button", { name: "Open Web Preview" });
    await screen.findByRole("option", { name: /First Article/ });
    window.dispatchEvent(new Event(keyboardEvents.openInAppBrowser));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    window.dispatchEvent(new CustomEvent(APP_EVENTS.navigateArticle, { detail: 1 as const }));

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
      expect(useUiStore.getState().articleNavigationDirection).toBe(1);
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/2");
    });
  });

  it("keeps web preview open when selecting another article directly", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    await screen.findByRole("button", { name: "Open Web Preview" });
    await screen.findByRole("option", { name: /First Article/ });
    window.dispatchEvent(new Event(keyboardEvents.openInAppBrowser));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    useUiStore.getState().selectArticle("art-2");

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/2");
    });
  });

  it("keeps reader mode after web preview was explicitly closed and then navigating articles", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    await screen.findByRole("button", { name: "Open Web Preview" });
    await screen.findByRole("option", { name: /First Article/ });
    window.dispatchEvent(new Event(keyboardEvents.openInAppBrowser));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
    });

    window.dispatchEvent(new Event(keyboardEvents.closeBrowserOverlay));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });

    useUiStore.getState().selectArticle("art-2");

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });
  });

  it.each(["Edit source feed…", "Edit feed…"])("waits for Web Preview to close before %s", async (label) => {
    const close = createDeferred<null>();
    const requestClose = vi.fn(() => close.promise);
    setupTauriMocks((cmd) => (cmd === "close_browser_webview" ? requestClose() : undefined));
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().openBrowser("https://example.com/preview");
    render(<ArticleList />, { wrapper: createWrapper() });
    const row = await screen.findByRole("option", { name: /First Article/ });
    fireEvent.contextMenu(label === "Edit feed…" ? screen.getByTestId("article-list-scroll-content") : row);
    await userEvent.setup().click(await screen.findByRole("menuitem", { name: label }));
    expect(screen.queryByRole("dialog", { name: "Edit feed" })).not.toBeInTheDocument();
    expect(requestClose).toHaveBeenCalledTimes(1);
    await act(async () => close.resolve(null));
    expect(await screen.findByRole("dialog", { name: "Edit feed" })).toBeInTheDocument();
    expect(useUiStore.getState().browserUrl).toBeNull();
  });

  it("edits the selected feed in place from the list menu and restores list focus on cancel", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });

    expect(screen.queryByRole("combobox", { name: "Article display" })).not.toBeInTheDocument();

    const user = userEvent.setup();
    const row = screen.getByRole("option", { name: /First Article/ });
    row.focus();
    fireEvent.contextMenu(screen.getByTestId("article-list-scroll-content"));
    await user.click(await screen.findByRole("menuitem", { name: "Edit feed…" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit feed" });
    const title = within(dialog).getByRole("textbox", { name: "Title" });
    expect(title).toHaveValue(sampleFeeds[0].title);
    await waitFor(() => expect(title).toHaveFocus());
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(row).toHaveFocus());

    fireEvent.contextMenu(screen.getByTestId("article-list-scroll-content"));
    await user.click(await screen.findByRole("menuitem", { name: "Edit feed…" }));
    await screen.findByRole("dialog", { name: "Edit feed" });
    act(() => useUiStore.getState().selectAccount("acc-2"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit feed" })).not.toBeInTheDocument());
    act(() => useUiStore.getState().selectAccount("acc-1"));
    await screen.findByText(sampleArticles[0].title);
    expect(screen.queryByRole("dialog", { name: "Edit feed" })).not.toBeInTheDocument();
  });

  it("renders feed articles even when account-wide loading is still pending", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return sampleArticles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return new Promise(() => {
            // Keep the unrelated account query pending to reproduce the stuck loading state.
          });
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });
  });

  it("clears the selected article when the active filter excludes it", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    const user = userEvent.setup();
    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "STARRED" }));

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBeNull();
      expect(useUiStore.getState().contentMode).toBe("empty");
    });
  });

  it("scrolls the viewport with a sticky-header inset when navigating upward", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-2");

    render(<ArticleList />, { wrapper: createWrapper() });

    const list = await screen.findByRole("listbox", { name: "Article list" });
    await waitFor(() => {
      expect(within(list).getByRole("option", { name: /First Article/i })).toBeInTheDocument();
    });

    const viewport = asHtmlDivElementOrNull(
      list.closest('[data-slot="scroll-area-viewport"]'),
      "Expected article list viewport to be a div",
    );
    const header = asHtmlDivElementOrNull(
      list.querySelector('[data-group-header="true"]'),
      "Expected article list sticky header to be a div",
    );
    const firstArticle = within(list).getByRole("option", { name: /First Article/i });

    expect(viewport).not.toBeNull();
    expect(header).not.toBeNull();
    expect(header).toHaveClass("select-none");
    if (!viewport || !header) {
      throw new Error("Expected article list viewport and sticky header to be rendered");
    }

    Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 360 });
    Object.defineProperty(viewport, "scrollHeight", { configurable: true, value: 1200 });
    viewport.scrollTop = 240;
    viewport.getBoundingClientRect = () => createDomRect({ top: 100, height: 360 });
    header.getBoundingClientRect = () => createDomRect({ top: 100, height: 32 });
    firstArticle.getBoundingClientRect = () => createDomRect({ top: 220, height: 72 });

    window.dispatchEvent(new CustomEvent(APP_EVENTS.navigateArticle, { detail: -1 as const }));

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().articleNavigationDirection).toBe(-1);
      expect(viewport.scrollTop).toBe(240);
    });
  });

  it("keeps bulk-read rows visible in the unread view after confirming mark all read", async () => {
    let articles = [
      { ...sampleArticles[0], is_read: false },
      { ...sampleArticles[1], is_read: true },
    ];
    let feeds = sampleFeeds.map((feed) =>
      feed.id === "feed-1"
        ? {
            ...feed,
            unread_count: articles.filter((article) => article.feed_id === feed.id && !article.is_read).length,
          }
        : feed,
    );

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return feeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return articles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return articles.filter((article) =>
            feeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        case "mark_feed_read": {
          const feedId = String(args.feedId);
          const markedArticleIds = articles
            .filter((article) => article.feed_id === feedId && !article.is_read)
            .map((article) => article.id);
          articles = articles.map((article) => (article.feed_id === feedId ? { ...article, is_read: true } : article));
          feeds = feeds.map((feed) => ({
            ...feed,
            unread_count: articles.filter((article) => article.feed_id === feed.id && !article.is_read).length,
          }));
          return markedArticleIds;
        }
        case "mark_articles_read": {
          const ids = new Set(requireStringArray(args.articleIds, "articleIds"));
          articles = articles.map((article) => (ids.has(article.id) ? { ...article, is_read: true } : article));
          feeds = feeds.map((feed) => ({
            ...feed,
            unread_count: articles.filter((article) => article.feed_id === feed.id && !article.is_read).length,
          }));
          return null;
        }
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("unread");

    const user = userEvent.setup();
    render(
      <>
        <ArticleList />
        <AppConfirmDialog />
      </>,
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(screen.getByText("First Article")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    await user.click(
      screen.getByRole("button", {
        name: "Mark 1 article as read. Use Mark as unread to reverse individual articles.",
      }),
    );

    // Bulk mark-read matches the single-article read-in-place UX: the row stays
    // visible via retention while its unread state clears.
    await waitFor(() => {
      expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));
    });
    await waitFor(() => {
      expect(screen.getByText("First Article")).toBeInTheDocument();
    });
  });

  it("marks the selected feed as read from the header even when the visible list is empty", async () => {
    const commands: MockTauriCommandCall[] = [];
    const feeds = sampleFeeds.map((feed) =>
      feed.id === "feed-1"
        ? {
            ...feed,
            unread_count: 48,
          }
        : feed,
    );

    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      switch (cmd) {
        case "list_feeds":
          return feeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return [];
        case "list_account_articles":
          return sampleArticles.filter((article) =>
            feeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        case "mark_feed_read":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");

    const user = userEvent.setup();
    render(
      <>
        <ArticleList />
        <AppConfirmDialog />
      </>,
      { wrapper: createWrapper() },
    );

    const markAllReadButton = await screen.findByRole("button", { name: "Mark all as read" });

    await user.click(markAllReadButton);
    expect(screen.getAllByText("Mark 48 articles in this feed as read?").length).toBeGreaterThan(0);
    await user.click(
      screen.getByRole("button", {
        name: "Mark 48 articles as read. Use Mark as unread to reverse individual articles.",
      }),
    );

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "mark_feed_read",
        args: { feedId: "feed-1" },
      });
    });
    expect(commands.some((command) => command.cmd === "mark_articles_read")).toBe(false);
  });

  it("marks the selected folder as read from the header using the folder unread total", async () => {
    const commands: MockTauriCommandCall[] = [];
    const folderFeeds = [
      { ...sampleFeeds[0], id: "feed-folder-1", folder_id: "folder-1", unread_count: 3 },
      { ...sampleFeeds[0], id: "feed-folder-2", folder_id: "folder-1", unread_count: 4 },
      { ...sampleFeeds[0], id: "feed-other", folder_id: "folder-2", unread_count: 9 },
    ];

    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      switch (cmd) {
        case "list_feeds":
          return folderFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return [];
        case "list_account_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        case "mark_folder_read":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-1" },
      viewMode: "unread",
    });

    const user = userEvent.setup();
    render(
      <>
        <ArticleList />
        <AppConfirmDialog />
      </>,
      { wrapper: createWrapper() },
    );

    const markAllReadButton = await screen.findByRole("button", { name: "Mark all as read" });

    await user.click(markAllReadButton);
    expect(screen.getAllByText("Mark 7 articles in this folder as read?").length).toBeGreaterThan(0);
    await user.click(
      screen.getByRole("button", {
        name: "Mark 7 articles as read. Use Mark as unread to reverse individual articles.",
      }),
    );

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "mark_folder_read",
        args: { folderId: "folder-1" },
      });
    });
    expect(commands.some((command) => command.cmd === "mark_articles_read")).toBe(false);
  });

  it("does not open confirmation when the selected feed has no unread articles", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.map((feed) =>
            feed.account_id === args.accountId && feed.id === "feed-1" ? { ...feed, unread_count: 0 } : feed,
          );
        case "list_articles":
          return [];
        case "list_account_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");

    const user = userEvent.setup();
    render(
      <>
        <ArticleList />
        <AppConfirmDialog />
      </>,
      { wrapper: createWrapper() },
    );

    const markAllReadButton = await screen.findByRole("button", { name: "Mark all as read" });

    await user.click(markAllReadButton);

    expect(screen.queryByText(/articles? in this feed as read\?/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Mark \d+ articles? as read/ })).not.toBeInTheDocument();
  });

  it("does not render read articles in unread view even when recentlyReadIds contains them", async () => {
    const articles = [
      { ...sampleArticles[0], id: "art-read", title: "Read Article", is_read: true },
      { ...sampleArticles[1], id: "art-unread", title: "Unread Article", is_read: false, is_starred: false },
    ];

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return articles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return articles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_starred_articles":
          return articles.filter(
            (article) =>
              article.is_starred &&
              sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "all" },
      viewMode: "unread",
      recentlyReadIds: new Set(["art-read"]),
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText("Unread Article")).toBeInTheDocument();
      expect(screen.queryByText("Read Article")).not.toBeInTheDocument();
    });
  });

  it("keeps an auto-marked article in unread view until the user changes screens", async () => {
    let articles = [
      { ...sampleArticles[0], is_read: false, is_starred: false },
      { ...sampleArticles[1], is_read: true, is_starred: true },
    ];

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return articles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return articles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_starred_articles":
          return articles.filter(
            (article) =>
              article.is_starred &&
              sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles_by_tag":
          return [];
        case "list_tags":
        case "get_article_tags":
          return [];
        case "search_articles":
          return [];
        case "update_feed_display_settings":
          return null;
        case "mark_article_read":
          articles = articles.map((article) =>
            article.id === args.articleId ? { ...article, is_read: Boolean(args.read) } : article,
          );
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    const user = userEvent.setup();
    const view = (
      <>
        <ArticleList />
        <ArticleView />
      </>
    );
    render(view, { wrapper: createWrapper() });

    const list = await screen.findByRole("listbox", { name: "Article list" });
    await waitFor(() => {
      expect(within(list).getByRole("option", { name: /First Article/ })).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(within(list).getByRole("option", { name: /First Article/ })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "STARRED" }));

    await waitFor(() => {
      expect(within(list).queryByRole("option", { name: /First Article/ })).not.toBeInTheDocument();
    });
  });

  it("keeps an unstarred article in starred view until the user changes screens", async () => {
    let articles = [
      { ...sampleArticles[0], is_read: false, is_starred: false },
      { ...sampleArticles[1], is_read: true, is_starred: true },
    ];
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "get_article":
          return articles.find((article) => article.id === args.articleId) ?? null;
        case "list_articles":
          return articles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return articles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_starred_articles":
          return articles.filter(
            (article) =>
              article.is_starred &&
              sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles_by_tag":
          return [];
        case "list_tags":
        case "get_article_tags":
          return [];
        case "search_articles":
          return [];
        case "update_feed_display_settings":
          return null;
        case "toggle_article_star":
          articles = articles.map((article) =>
            article.id === args.articleId ? { ...article, is_starred: Boolean(args.starred) } : article,
          );
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectSmartView("starred");
    useUiStore.getState().selectArticle("art-2");

    const user = userEvent.setup();
    const view = (
      <>
        <ArticleList />
        <ArticleView />
      </>
    );
    render(view, { wrapper: createWrapper() });

    expect((await screen.findAllByText("Second Article")).length).toBeGreaterThan(0);

    await user.click(await screen.findByRole("button", { name: "Toggle star" }));

    const articleList = screen.getByRole("listbox", { name: "Article list" });
    const selectedRow = within(articleList).getByRole("option", { name: /^Second Article(?: |$)/ });

    expect((await screen.findAllByText("Second Article")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Toggle star" })).toHaveAttribute("aria-pressed", "false");
    expect(within(selectedRow).queryByTestId("article-star-indicator")).not.toBeInTheDocument();

    useUiStore.getState().setViewMode("unread");

    await waitFor(() => {
      expect(screen.queryByText("Second Article")).not.toBeInTheDocument();
    });
  });

  it("focuses the selected article row after closing web preview", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_articles":
          return sampleArticles.filter((article) => article.feed_id === args.feedId);
        case "list_account_articles":
          return sampleArticles.filter((article) =>
            sampleFeeds.some((feed) => feed.id === article.feed_id && feed.account_id === args.accountId),
          );
        case "list_articles_by_tag":
          return [];
        case "list_tags":
        case "get_article_tags":
          return [];
        case "search_articles":
          return [];
        case "create_or_update_browser_webview":
          return {
            url: args.url,
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
          };
        case "set_browser_webview_bounds":
        case "close_browser_webview":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    // This test only covers focus restoration after the web preview closes. Disable the
    // delayed auto-mark so the row keeps its unread accessible name for the role query;
    // the timer now survives re-renders and would otherwise fire during the full run.
    usePreferencesStore.setState({ prefs: { after_reading: "never" }, loaded: true });

    const user = userEvent.setup();
    render(
      <>
        <ArticleList />
        <ArticleView />
      </>,
      { wrapper: createWrapper() },
    );

    const list = await screen.findByRole("listbox", { name: "Article list" });
    await waitFor(() => {
      expect(within(list).getByRole("option", { name: /First Article/ })).toBeInTheDocument();
    });

    await user.click(await screen.findByRole("button", { name: "Open Web Preview" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
    });

    const host = await screen.findByTestId("browser-webview-host");
    host.setAttribute("tabindex", "-1");
    host.focus();
    expect(host).toHaveFocus();

    window.dispatchEvent(new Event(keyboardEvents.closeBrowserOverlay));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().focusedPane).toBe("list");
      expect(within(list).getByRole("option", { name: /^First Article(?: |$)/ })).toHaveFocus();
    });
  });

  it("omits smart unread header context and locks every footer control while unread is active", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectSmartView("unread");

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    });

    expect(screen.queryByTestId("article-list-context-strip")).not.toBeInTheDocument();
    expect(screen.queryByText("Unread")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "UNREAD" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "UNREAD" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "ALL" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "STARRED" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "ALL" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "STARRED" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveAttribute("data-selected-mode", "unread");
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveClass("opacity-[0.45]");
  });

  it("omits smart starred header context and locks all footer controls while starred filter is active", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectSmartView("starred");

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[1].title)).toBeInTheDocument();
    });

    expect(screen.queryByTestId("article-list-context-strip")).not.toBeInTheDocument();
    expect(screen.queryByText("Starred")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "UNREAD" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "ALL" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "STARRED" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "STARRED" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveAttribute("data-selected-mode", "starred");
    expect(screen.getByTestId("sliding-selection-indicator")).toHaveClass("opacity-[0.45]");
  });

  it("shows starred smart-view articles even when the general account query does not include them", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "starred" },
      viewMode: "all",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
          return [];
        case "list_starred_articles":
          return [
            {
              ...sampleArticles[1],
              id: "older-starred",
              title: "Older Starred Article",
              is_read: true,
              is_starred: true,
            },
          ];
        case "list_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    expect(await screen.findByText("Older Starred Article")).toBeInTheDocument();
  });

  it("shows starred folder articles from the starred source when account articles do not include them", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-starred" },
      viewMode: "starred",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            { ...sampleFeeds[0], folder_id: "folder-starred" },
            { ...sampleFeeds[1], folder_id: "folder-other" },
          ].filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
          return [];
        case "list_folder_articles":
          return [
            {
              ...sampleArticles[1],
              id: "folder-starred-article",
              title: "Folder Starred Article",
              feed_id: "feed-1",
              is_read: true,
              is_starred: true,
            },
            {
              ...sampleArticles[1],
              id: "other-folder-starred-article",
              title: "Other Folder Starred Article",
              feed_id: "feed-2",
              is_read: true,
              is_starred: true,
            },
          ].filter((article) => article.feed_id === "feed-1" && args.mode === "starred");
        case "list_starred_articles":
          return [
            {
              ...sampleArticles[1],
              id: "folder-starred-article",
              title: "Folder Starred Article",
              feed_id: "feed-1",
              is_read: true,
              is_starred: true,
            },
            {
              ...sampleArticles[1],
              id: "other-folder-starred-article",
              title: "Other Folder Starred Article",
              feed_id: "feed-2",
              is_read: true,
              is_starred: true,
            },
          ];
        case "list_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    expect(await screen.findByText("Folder Starred Article")).toBeInTheDocument();
    expect(screen.queryByText("Other Folder Starred Article")).not.toBeInTheDocument();
  });

  it("shows starred feed articles from the feed source when account starred articles do not include them", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-2" },
      viewMode: "starred",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return sampleFeeds.filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
        case "list_starred_articles":
          return [];
        case "list_articles":
          if (args.feedId === "feed-2" && args.starredOnly) {
            return [
              {
                ...sampleArticles[1],
                id: "feed-starred-article",
                title: "Feed Starred Article",
                feed_id: "feed-2",
                is_read: true,
                is_starred: true,
              },
            ];
          }
          return [];
        case "list_articles_by_tag":
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    expect(await screen.findByText("Feed Starred Article")).toBeInTheDocument();
  });

  it("shows unread folder articles from the folder source when account articles do not include them", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-comic" },
      viewMode: "unread",
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            { ...sampleFeeds[0], folder_id: "folder-other" },
            { ...sampleFeeds[1], account_id: "acc-1", folder_id: "folder-comic" },
          ].filter((feed) => feed.account_id === args.accountId);
        case "list_account_articles":
          return [];
        case "list_folder_articles":
          return [
            {
              ...sampleArticles[0],
              id: "comic-unread-article",
              title: "Comic Unread Article",
              feed_id: "feed-2",
              is_read: false,
              is_starred: false,
            },
            {
              ...sampleArticles[1],
              id: "comic-read-article",
              title: "Comic Read Article",
              feed_id: "feed-2",
              is_read: true,
              is_starred: false,
            },
          ].filter((article) => args.mode !== "unread" || !article.is_read);
        case "list_articles":
          return [];
        case "list_articles_by_tag":
          return [];
        case "search_articles":
          return [];
        default:
          return undefined;
      }
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    expect(await screen.findByText("Comic Unread Article")).toBeInTheDocument();
    expect(screen.queryByText("Comic Read Article")).not.toBeInTheDocument();
  });

  it("clamps smart starred away from invalid starred mode", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "starred" },
      viewMode: "starred",
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText(sampleArticles[1].title)).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: "STARRED" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "UNREAD" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "ALL" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "UNREAD" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "ALL" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "STARRED" })).toBeDisabled();

    expect(screen.queryByTestId("article-list-context-strip")).not.toBeInTheDocument();
    expect(screen.queryByText("Starred")).not.toBeInTheDocument();
  });

  it("lets the recent smart view filter by unread, all, and starred articles", async () => {
    const user = userEvent.setup();
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "recent" },
      viewMode: "all",
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    expect(await screen.findByText(sampleArticles[1].title)).toBeInTheDocument();
    expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "UNREAD" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ALL" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "STARRED" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "UNREAD" }));

    expect(screen.getByText(sampleArticles[0].title)).toBeInTheDocument();
    expect(screen.queryByText(sampleArticles[1].title)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "STARRED" }));

    expect(screen.getByText(sampleArticles[1].title)).toBeInTheDocument();
    expect(screen.queryByText(sampleArticles[0].title)).not.toBeInTheDocument();
  });

  it("moves DOM focus to the newly selected row during keyboard article navigation", async () => {
    const user = userEvent.setup();

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      viewMode: "all",
    });

    render(<ArticleList />, { wrapper: createWrapper() });

    const secondRow = await screen.findByRole("option", { name: /Second Article/i });
    await user.click(secondRow);
    expect(secondRow).toHaveFocus();

    window.dispatchEvent(new CustomEvent(APP_EVENTS.navigateArticle, { detail: -1 as const }));

    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
    });

    await waitFor(() => {
      expect(screen.getByRole("option", { name: /First Article/i })).toHaveFocus();
    });
  });
});
