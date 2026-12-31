import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { flushMicrotasksAndRealTimer } from "@tests/helpers/async-flush";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts, sampleArticles, sampleFeeds, sampleTags } from "@tests/helpers/fixtures";
import {
  listSampleArticlesByAccountId,
  listSampleArticlesByFeedId,
  listSampleArticlesByTagId,
  listSampleFeedsByAccountId,
  requireSampleArticle,
  requireSampleFeed,
} from "@tests/helpers/reader-fixtures";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { MockTauriCommandCall } from "@tests/helpers/tauri-types";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { ArticlePane, ArticleToolbar, ArticleView } from "@/components/reader/article-view";
import { clearManualUnreadAutoMarkSuppressionsForTests } from "@/components/reader/hooks/article/use-article-auto-mark";
import { readerPassiveCardClassName, readerPassiveCardPaddingClassName } from "@/components/reader/reader-passive-card";
import { BROWSER_OVERLAY_CLOSE_DELAY_MS } from "@/constants/motion";
import { keyboardEvents } from "@/lib/keyboard/keyboard-shortcuts";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@/dev/use-resolved-dev-intent", () => ({
  useResolvedDevIntent: () => ({
    intent: null,
    ready: true,
  }),
}));

const ciWaitOptions = { timeout: 20_000 };
const readingListTestTimeout = 30_000;
const primaryArticle = requireSampleArticle("art-1");
const primaryFeed = requireSampleFeed("feed-1");
const autoMarkArticleReadCall = {
  cmd: "mark_article_read",
  args: { articleId: "art-1", read: true },
} as const satisfies MockTauriCommandCall;

function requirePrimaryArticlePaneProps() {
  if (!primaryArticle || !primaryFeed) {
    throw new Error("primary article fixtures are missing");
  }

  return {
    article: primaryArticle,
    feed: primaryFeed,
    feedName: "Feed One",
  } as const;
}

function setupAutoMarkMocks(calls: MockTauriCommandCall[]) {
  setupTauriMocks((cmd, args) => {
    calls.push({ cmd, args });

    switch (cmd) {
      case "list_articles":
        return listSampleArticlesByFeedId(args.feedId);
      case "list_feeds":
        return listSampleFeedsByAccountId(args.accountId);
      case "list_tags":
        return [];
      case "get_article_tags":
      case "mark_article_read":
        return null;
      default:
        return undefined;
    }
  });
}

it("names the focusable article content pane with the article title", () => {
  render(<ArticlePane {...requirePrimaryArticlePaneProps()} />, {
    wrapper: createWrapper(),
  });

  const pane = screen.getByTestId("article-pane");
  expect(screen.getByRole("region", { name: primaryArticle.title })).toBe(pane);
  expect(pane).toHaveAttribute("data-article-content-pane", "true");
});

function setupArticleViewRecordingMocks(calls: MockTauriCommandCall[]) {
  setupTauriMocks((cmd, args) => {
    calls.push({ cmd, args });

    switch (cmd) {
      case "get_article_tags":
        return [];
      case "record_article_view":
        return null;
      default:
        return undefined;
    }
  });
}

function expectSummaryMetricMotionValue(summary: HTMLElement, label: string, value: string) {
  const metrics = within(summary).getByTestId("article-selection-summary-metrics");
  const labelElement = within(metrics).getByText(new RegExp(`^${label}$`, "i"));
  const metricCell = labelElement.closest(".min-w-0");
  if (!(metricCell instanceof HTMLElement)) {
    throw new Error(`Summary metric cell for ${label} was not rendered`);
  }

  expect(within(metricCell).getByText(value)).toHaveClass("motion-content-swap", "tabular-nums");
}

function expectSummaryScopeLabel(summary: HTMLElement, label: string | RegExp) {
  expect(summary).toHaveAccessibleName(label);
  expect(within(summary).queryByRole("heading", { name: label })).not.toBeInTheDocument();
}

async function expectArticleAutoMarksAsRead({
  afterReading,
  delayMs,
}: {
  afterReading: "after_0_3s" | "after_0_5s" | "after_1s";
  delayMs: number;
}) {
  vi.useFakeTimers();

  try {
    const calls: MockTauriCommandCall[] = [];
    setupAutoMarkMocks(calls);

    usePreferencesStore.setState({
      prefs: { after_reading: afterReading },
      loaded: true,
    });

    render(<ArticlePane {...requirePrimaryArticlePaneProps()} />, {
      wrapper: createWrapper(),
    });

    expect(calls).not.toContainEqual(autoMarkArticleReadCall);

    await vi.advanceTimersByTimeAsync(delayMs - 1);
    expect(calls).not.toContainEqual(autoMarkArticleReadCall);

    await vi.advanceTimersByTimeAsync(1);
    await Promise.resolve();
    await Promise.resolve();

    const markCalls = calls.filter(
      (call) =>
        call.cmd === autoMarkArticleReadCall.cmd &&
        call.args.articleId === autoMarkArticleReadCall.args.articleId &&
        call.args.read === autoMarkArticleReadCall.args.read,
    );
    expect(markCalls).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
}

function setReadingListPlatformSupport(enabled: boolean) {
  usePlatformStore.setState({
    platform: {
      kind: enabled ? "macos" : "windows",
      capabilities: {
        supports_reading_list: enabled,
        supports_background_browser_open: false,
        supports_runtime_window_icon_replacement: true,
        supports_native_browser_navigation: true,
        uses_dev_file_credentials: false,
      },
    },
    loaded: true,
    loadError: false,
    inFlightLoad: null,
  });
}

function listAccountFeedsWithFeedOneModes({
  accountId,
  readerMode,
  webPreviewMode,
}: {
  accountId: string | undefined;
  readerMode: "on" | "off";
  webPreviewMode: "on" | "off";
}) {
  const feeds: (typeof sampleFeeds)[number][] = [];

  for (const feed of sampleFeeds) {
    if (feed.account_id !== accountId) {
      continue;
    }

    feeds.push(feed.id === "feed-1" ? { ...feed, reader_mode: readerMode, web_preview_mode: webPreviewMode } : feed);
  }

  return feeds;
}

function listAccountFeedsInFolder(accountId: string, folderId: string) {
  const feeds: (typeof sampleFeeds)[number][] = [];

  for (const feed of sampleFeeds) {
    if (feed.account_id === accountId) {
      feeds.push({ ...feed, folder_id: folderId });
    }
  }

  return feeds;
}

function listOffSourceArticlesExcept(articleId: string) {
  const articles: (typeof sampleArticles)[number][] = [];

  for (const article of sampleArticles) {
    if (article.id !== articleId) {
      articles.push({ ...article, id: `${article.id}-off-source` });
    }
  }

  return articles;
}

function getArticleReaderViewport() {
  const viewport = screen
    .getByTestId("article-reader-scroll-area")
    .querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
  if (!viewport) {
    throw new Error("Expected article reader viewport");
  }
  return viewport;
}

describe("ArticleView", () => {
  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 1400,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      writable: true,
      value: 900,
    });
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: false });
    usePlatformStore.setState(usePlatformStore.getInitialState());
    clearManualUnreadAutoMarkSuppressionsForTests();
    setReadingListPlatformSupport(false);
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "on",
          });
        case "list_tags":
          return [
            { id: "tag-1", name: "Later", color: null },
            { id: "tag-2", name: "Important", color: "#ff0000" },
          ];
        case "get_article_tags":
          return [{ id: "tag-1", name: "Later", color: null }];
        case "create_or_update_browser_webview":
          return {
            url: args.url,
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
          };
        case "update_feed_display_settings":
          return null;
        default:
          return undefined;
      }
    });
  });

  it("uses the close button to return to the list in compact layout", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "off",
          });
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    useUiStore.setState({ layoutMode: "compact", focusedPane: "content" });

    const user = userEvent.setup();
    render(<ArticleView />, { wrapper: createWrapper() });

    const button = await screen.findByRole("button", { name: "Close article" });
    await user.click(button);

    await waitFor(() => {
      expect(useUiStore.getState().focusedPane).toBe("list");
      expect(useUiStore.getState().contentMode).toBe("empty");
    });
  });

  it("opens article actions from the right pane reader body context menu", async () => {
    render(<ArticlePane {...requirePrimaryArticlePaneProps()} />, {
      wrapper: createWrapper(),
    });

    fireEvent.contextMenu(await screen.findByTestId("article-reader-body"));

    expect(await screen.findByRole("menuitem", { name: "Mark as read" })).toHaveAttribute(
      "data-action-id",
      "article-toggle-read",
    );
    expect(screen.getByRole("menuitem", { name: "Star" })).toHaveAttribute("data-action-id", "article-toggle-star");
  });

  it("records article views outside the recent smart view", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupArticleViewRecordingMocks(calls);
    usePreferencesStore.setState({
      prefs: { recent_articles_history_enabled: "false" },
      loaded: true,
    });

    render(<ArticlePane {...requirePrimaryArticlePaneProps()} />, {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "record_article_view",
        args: { accountId: "acc-1", articleId: "art-1" },
      });
    }, ciWaitOptions);
  });

  it("does not reorder recent smart view by recording the selected article again", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupArticleViewRecordingMocks(calls);
    useUiStore.setState({
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "recent" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });

    render(<ArticlePane {...requirePrimaryArticlePaneProps()} />, {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(screen.getByTestId("article-pane")).toBeInTheDocument(), ciWaitOptions);
    await Promise.resolve();
    await Promise.resolve();

    expect(calls.filter((call) => call.cmd === "record_article_view")).toHaveLength(0);
  });

  it("opens the web preview from the article title when open_links is in_app", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [
            { id: "tag-1", name: "Later", color: null },
            { id: "tag-2", name: "Important", color: "#ff0000" },
          ];
        case "get_article_tags":
          return [{ id: "tag-1", name: "Later", color: null }];
        case "update_feed_display_settings":
        case "open_in_browser":
          return null;
        case "create_or_update_browser_webview":
          return {
            url: args.url,
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
          };
        case "check_browser_embed_support":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    usePreferencesStore.setState({
      prefs: { open_links: "in_app" },
      loaded: true,
    });

    const user = userEvent.setup();
    render(<ArticleView />, { wrapper: createWrapper() });

    calls.length = 0;

    await user.click(await screen.findByRole("button", { name: "First Article" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    expect(calls).not.toContainEqual({
      cmd: "open_in_browser",
      args: { url: "https://example.com/1", background: false },
    });
    expect(calls.filter(({ cmd }) => cmd === "update_feed_display_settings")).toHaveLength(0);
  });

  it("opens sanitized article links in the external browser by preference", async () => {
    usePreferencesStore.setState({ prefs: { open_links: "default_browser" } });
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "open_in_browser":
        case "update_feed_display_settings":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <ArticlePane
        article={{
          ...primaryArticle,
          content_sanitized: '<p><a href="https://example.com/from-content">Read more</a></p>',
        }}
        feed={primaryFeed}
        feedName="Feed One"
      />,
      { wrapper: createWrapper() },
    );

    expect(screen.getByTestId("article-pane")).toHaveClass("typography-lane-reader");
    calls.length = 0;
    fireEvent.click(screen.getByRole("link", { name: "Read more" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: { url: "https://example.com/from-content", background: false },
      });
    });
  });

  it("resolves relative sanitized article links against the article URL before opening externally", async () => {
    usePreferencesStore.setState({ prefs: { open_links: "default_browser" } });
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "open_in_browser":
        case "update_feed_display_settings":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <ArticlePane
        article={{
          ...primaryArticle,
          url: "https://example.com/posts/current",
          content_sanitized: '<p><a href="../from-content?x=1#section">Read more</a></p>',
        }}
        feed={primaryFeed}
        feedName="Feed One"
      />,
      { wrapper: createWrapper() },
    );

    calls.length = 0;
    fireEvent.click(screen.getByRole("link", { name: "Read more" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: {
          url: "https://example.com/from-content?x=1#section",
          background: false,
        },
      });
    });
  });

  it("rejects mailto sanitized article links before invoking the external browser", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "update_feed_display_settings":
          return null;
        default:
          return undefined;
      }
    });

    render(
      <ArticlePane
        article={{
          ...primaryArticle,
          content_sanitized: '<p><a href="mailto:hello@example.com">Email author</a></p>',
        }}
        feed={primaryFeed}
        feedName="Feed One"
      />,
      { wrapper: createWrapper() },
    );

    calls.length = 0;
    expect(screen.getByText("Email author")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Email author" })).not.toBeInTheDocument();

    expect(calls.filter(({ cmd }) => cmd === "open_in_browser")).toHaveLength(0);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("keeps the embedded browser preview toggle available when action_open_browser is false", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [
            { id: "tag-1", name: "Later", color: null },
            { id: "tag-2", name: "Important", color: "#ff0000" },
          ];
        case "get_article_tags":
          return [{ id: "tag-1", name: "Later", color: null }];
        case "create_or_update_browser_webview":
          return {
            url: args.url,
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
          };
        case "set_browser_webview_bounds":
        case "close_browser_webview":
        case "update_feed_display_settings":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");
    usePreferencesStore.setState({
      prefs: { action_open_browser: "false" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    calls.length = 0;

    expect(screen.queryByText("S")).not.toBeInTheDocument();
    expect(screen.queryByText("P")).not.toBeInTheDocument();

    const openBrowserButton = await screen.findByRole("button", {
      name: "Open Web Preview",
    });
    expect(openBrowserButton).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(openBrowserButton);

    expect(calls.map(({ cmd }) => cmd)).not.toContain("open_in_browser");

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    fireEvent.click(
      await within(await screen.findByTestId("browser-overlay-chrome")).findByRole("button", {
        name: "Close Web Preview",
      }),
    );

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });

    expect(calls.map(({ cmd }) => cmd)).not.toContain("open_in_browser");
    expect(await screen.findByRole("button", { name: "Open Web Preview" })).toHaveAttribute("aria-pressed", "false");
  });

  it("hides the article close action while web preview is open", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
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

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Close article" })).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Open Web Preview" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(screen.queryByRole("button", { name: "Close article" })).not.toBeInTheDocument();
    });

    fireEvent.click(
      await within(await screen.findByTestId("browser-overlay-chrome")).findByRole("button", {
        name: "Close Web Preview",
      }),
    );

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });
  });

  it.each([
    { entry: "article URL", fromBody: false },
    { entry: "body link when the article has no URL", fromBody: true },
  ])("opens and copies the same page from the WebView toolbar via $entry", async ({ fromBody }) => {
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 800, 600));
    onTestFinished(() => bounds.mockRestore());
    const currentUrl = "https://example.com/redirected?utm_source=rss#chapter";
    const sent: [string, unknown][] = [];
    const previewCreated = vi.fn();
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "create_or_update_browser_webview":
          previewCreated();
          return {
            url: "https://frame.example.org/checkout",
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
            load_generation: 1,
          };
        case "get_browser_webview_current_url":
          return currentUrl;
        case "open_in_browser":
        case "copy_to_clipboard":
          sent.push([cmd, args]);
          return null;
        case "focus_browser_webview":
        case "set_browser_webview_bounds":
        case "close_browser_webview":
          return null;
        default:
          return undefined;
      }
    });

    usePreferencesStore.setState({ prefs: { open_links: "in_app" } });
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    if (fromBody) {
      render(
        <ArticlePane
          article={{
            ...primaryArticle,
            url: null,
            content_sanitized: '<p><a href="https://example.com/body-link">Read the linked page</a></p>',
          }}
          feed={primaryFeed}
          feedName="Feed One"
        />,
        { wrapper: createWrapper() },
      );
      await userEvent.click(await screen.findByRole("link", { name: "Read the linked page" }));
    } else {
      render(<ArticleView />, { wrapper: createWrapper() });
      fireEvent.click(await screen.findByRole("button", { name: "Open Web Preview" }));
    }

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
    });

    const overlayActions = await screen.findByTestId("browser-overlay-actions");
    const overlayChrome = await screen.findByTestId("browser-overlay-chrome");

    expect(
      within(overlayChrome).getByRole("button", {
        name: "Close Web Preview",
      }),
    ).toBeInTheDocument();
    expect(
      within(overlayChrome).getByRole("button", {
        name: "Previous page",
      }),
    ).toBeDisabled();
    expect(
      within(overlayChrome).getByRole("button", {
        name: "Web forward",
      }),
    ).toBeInTheDocument();
    expect(within(overlayChrome).getByRole("button", { name: "Reload page" })).toBeInTheDocument();
    expect(
      within(overlayActions).getByRole("button", {
        name: "Open in external browser",
      }),
    ).toBeInTheDocument();
    await waitFor(() => expect(previewCreated).toHaveBeenCalledOnce());
    const user = userEvent.setup();
    await user.click(within(overlayActions).getByRole("button", { name: "Open in external browser" }));
    await user.click(within(overlayActions).getByRole("button", { name: "Copy link" }));

    await waitFor(() =>
      expect(sent).toEqual([
        ["open_in_browser", { url: currentUrl, background: false }],
        ["copy_to_clipboard", { text: currentUrl }],
      ]),
    );
  });

  it("renders compact overlay toolbar actions as separate shell surfaces", async () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 500,
    });

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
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
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");
    useUiStore.setState({ contentMode: "reader", browserUrl: null });

    render(<ArticleView />, { wrapper: createWrapper() });

    fireEvent.click(await screen.findByRole("button", { name: "Open Web Preview" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
    });

    const overlayActions = await screen.findByTestId("browser-overlay-actions");
    const overlayChrome = await screen.findByTestId("browser-overlay-chrome");
    const toolbarActionShells = [
      ...within(overlayChrome).getAllByRole("button"),
      ...within(overlayActions).getAllByRole("button"),
    ]
      .filter((button) =>
        ["Reload page", "Open in external browser", "Copy link"].includes(
          button.getAttribute("aria-label") ?? button.textContent ?? "",
        ),
      )
      .map((button) => button.closest("[data-overlay-shell='action']"));

    expect(toolbarActionShells.length).toBeGreaterThan(1);
    expect(toolbarActionShells.every((shell) => shell?.className.includes("size-11"))).toBe(true);
  });

  it("closes only the current article overlay when the overlay close button is pressed", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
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

    render(<ArticleView />, { wrapper: createWrapper() });

    const openBrowserButton = await screen.findByRole("button", {
      name: "Open Web Preview",
    });
    openBrowserButton.focus();
    window.dispatchEvent(new Event(keyboardEvents.openInAppBrowser));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    fireEvent.click(
      await within(await screen.findByTestId("browser-overlay-chrome")).findByRole("button", {
        name: "Close Web Preview",
      }),
    );

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
    });

    await waitFor(() => {
      expect(screen.queryByTestId("browser-overlay-shell")).not.toBeInTheDocument();
      expect(calls.some((call) => call.cmd === "close_browser_webview")).toBe(true);
    });
  });

  it("closes the browser overlay on Escape and restores focus to the trigger", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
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

    render(<ArticleView />, { wrapper: createWrapper() });

    const openBrowserButton = await screen.findByRole("button", {
      name: "Open Web Preview",
    });
    openBrowserButton.focus();
    window.dispatchEvent(new Event(keyboardEvents.openInAppBrowser));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    const closeOverlayButton = await within(await screen.findByTestId("browser-overlay-chrome")).findByRole("button", {
      name: "Close Web Preview",
    });
    closeOverlayButton.focus();
    expect(closeOverlayButton).toHaveFocus();

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(screen.getByRole("button", { name: "Open Web Preview" })).toHaveFocus();
    });
  });

  it("restores focus to the original trigger when close is requested from the browser surface", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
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

    render(<ArticleView />, { wrapper: createWrapper() });

    const openBrowserButton = await screen.findByRole("button", {
      name: "Open Web Preview",
    });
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
      expect(screen.getByRole("button", { name: "Open Web Preview" })).toHaveFocus();
    });
  });

  it("returns to reader mode immediately while the native browser webview closes", async () => {
    let resolveClose: (() => void) | undefined;

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "create_or_update_browser_webview":
          return {
            url: args.url,
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
          };
        case "set_browser_webview_bounds":
          return null;
        case "close_browser_webview":
          return new Promise<null>((resolve) => {
            resolveClose = () => resolve(null);
          });
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    render(<ArticleView />, { wrapper: createWrapper() });

    await screen.findByRole("button", { name: "Open Web Preview" });
    window.dispatchEvent(new Event(keyboardEvents.openInAppBrowser));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
    });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      window.dispatchEvent(new Event(keyboardEvents.closeBrowserOverlay));

      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();

      resolveClose?.();

      await vi.advanceTimersByTimeAsync(BROWSER_OVERLAY_CLOSE_DELAY_MS - 1);
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();

      await vi.advanceTimersByTimeAsync(1);

      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    } finally {
      await vi.runOnlyPendingTimersAsync();
      vi.useRealTimers();
    }
  });

  it("opens the external browser from the article title when open_links is default_browser", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [
            { id: "tag-1", name: "Later", color: null },
            { id: "tag-2", name: "Important", color: "#ff0000" },
          ];
        case "get_article_tags":
          return [{ id: "tag-1", name: "Later", color: null }];
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");
    usePreferencesStore.setState({
      prefs: { open_links: "default_browser" },
      loaded: true,
    });

    const user = userEvent.setup();
    render(<ArticleView />, { wrapper: createWrapper() });

    calls.length = 0;

    await user.click(await screen.findByRole("button", { name: "First Article" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: { url: "https://example.com/1", background: false },
      });
    });

    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().browserUrl).toBeNull();
  });

  it("keeps feed navigation separate after opening the article title in the web preview", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [
            { id: "tag-1", name: "Later", color: null },
            { id: "tag-2", name: "Important", color: "#ff0000" },
          ];
        case "get_article_tags":
          return [{ id: "tag-1", name: "Later", color: null }];
        case "open_in_browser":
          return null;
        case "create_or_update_browser_webview":
          return {
            url: args.url,
            can_go_back: false,
            can_go_forward: false,
            is_loading: true,
          };
        case "check_browser_embed_support":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");
    usePreferencesStore.setState({
      prefs: { open_links: "in_app" },
      loaded: true,
    });

    const user = userEvent.setup();
    render(<ArticleView />, { wrapper: createWrapper() });

    calls.length = 0;

    await user.click(await screen.findByRole("button", { name: "First Article" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    expect(screen.getByText("First Article")).toBeInTheDocument();
    expect(calls).not.toContainEqual({
      cmd: "open_in_browser",
      args: { url: "https://example.com/1", background: false },
    });

    await user.click(within(await screen.findByTestId("browser-overlay-chrome")).getAllByRole("button")[0]);

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });

    const feedButton = screen.getByRole("button", { name: /Articles from/ });
    feedButton.click();

    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({
        type: "feed",
        feedId: "feed-1",
      });
      expect(useUiStore.getState().contentMode).toBe("empty");
    });
  });

  it("opens the external browser from the article title on middle click", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");
    usePreferencesStore.setState({
      prefs: { open_links: "in_app" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    const titleButton = await screen.findByRole("button", {
      name: "First Article",
    });
    calls.length = 0;
    fireEvent(titleButton, new MouseEvent("auxclick", { bubbles: true, button: 1 }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "open_in_browser",
        args: { url: "https://example.com/1", background: false },
      });
    });

    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().browserUrl).toBeNull();
  });

  it("renders icon-only article toolbar actions", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "off",
          });
        case "list_tags":
          return [
            { id: "tag-1", name: "Later", color: null },
            { id: "tag-2", name: "Important", color: "#ff0000" },
          ];
        case "get_article_tags":
          return [{ id: "tag-1", name: "Later", color: null }];
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open in external browser" })).toBeInTheDocument();
  });

  it.each([
    ["wide", "true", "toolbar"],
    ["compact", "false", "Share"],
    ["mobile", "false", "More actions"],
  ] as const)(
    "opens the external browser in %s with toolbar setting %s via %s",
    async (layoutMode, setting, location) => {
      useUiStore.setState({ layoutMode });
      usePreferencesStore.setState({ prefs: { action_open_external_browser: setting } });
      const calls: MockTauriCommandCall[] = [];
      setupTauriMocks((cmd, args) => {
        calls.push({ cmd, args });

        switch (cmd) {
          case "list_articles":
            return listSampleArticlesByFeedId(args.feedId);
          case "list_account_articles":
            return listSampleArticlesByAccountId(args.accountId);
          case "list_feeds":
            return listAccountFeedsWithFeedOneModes({
              accountId: args.accountId,
              readerMode: "on",
              webPreviewMode: "off",
            });
          case "list_tags":
            return [
              { id: "tag-1", name: "Later", color: null },
              { id: "tag-2", name: "Important", color: "#ff0000" },
            ];
          case "get_article_tags":
            return [{ id: "tag-1", name: "Later", color: null }];
          case "open_in_browser":
            return null;
          default:
            return undefined;
        }
      });

      useUiStore.getState().selectAccount("acc-1");
      useUiStore.getState().selectFeed("feed-1");
      useUiStore.getState().selectArticle("art-1");

      const user = userEvent.setup();
      render(<ArticleView />, { wrapper: createWrapper() });

      calls.length = 0;

      const name = "Open in external browser";
      if (location === "toolbar") {
        await user.click(await screen.findByRole("button", { name }));
      } else {
        await user.click(await screen.findByRole("button", { name: location }));
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
        await user.click(await screen.findByRole("menuitem", { name }));
      }

      await waitFor(() => {
        expect(calls).toContainEqual({
          cmd: "open_in_browser",
          args: { url: "https://example.com/1", background: false },
        });
      });
    },
  );

  it("shows a toast when opening the external browser from the toolbar fails", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "off",
          });
        case "list_tags":
          return [
            { id: "tag-1", name: "Later", color: null },
            { id: "tag-2", name: "Important", color: "#ff0000" },
          ];
        case "get_article_tags":
          return [{ id: "tag-1", name: "Later", color: null }];
        case "open_in_browser":
          throw { type: "UserVisible", message: "Could not launch browser" };
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    const user = userEvent.setup();
    render(<ArticleView />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Open in external browser" }));

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "Could not launch browser",
        severity: "error",
      });
    });
  });

  it("uses the close button as UI navigation back from the reader", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "off",
          });
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().selectArticle("art-1");

    const user = userEvent.setup();
    render(<ArticleView />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Close article" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("empty");
      expect(useUiStore.getState().selectedArticleId).toBeNull();
    });
  });

  it("does not auto-mark the article as read when after_reading is never", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    usePreferencesStore.setState({
      prefs: { after_reading: "never" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    await screen.findByRole("heading", { level: 1, name: "First Article" });

    expect(calls).not.toContainEqual({
      cmd: "mark_article_read",
      args: { articleId: "art-1", read: true },
    });
  });

  it("auto-marks the selected article as read immediately only once", async () => {
    const calls: MockTauriCommandCall[] = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "mark_article_read":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    usePreferencesStore.setState({
      prefs: { after_reading: "immediately" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    await screen.findByRole("heading", { level: 1, name: "First Article" });

    await waitFor(() => {
      const markCalls = calls.filter(
        (call) => call.cmd === "mark_article_read" && call.args.articleId === "art-1" && call.args.read === true,
      );
      expect(markCalls).toHaveLength(1);
    });
  });

  it("auto-marks the selected article as read after 0.3 seconds", async () => {
    await expectArticleAutoMarksAsRead({
      afterReading: "after_0_3s",
      delayMs: 300,
    });
  });

  it("starts the delayed auto-mark timer only after a previewed article is explicitly selected", async () => {
    vi.useFakeTimers();

    try {
      const calls: MockTauriCommandCall[] = [];
      setupAutoMarkMocks(calls);
      useUiStore.setState({
        ...useUiStore.getInitialState(),
        selectedAccountId: "acc-1",
        selectedArticleId: "art-1",
        articleEngagement: "preview",
        contentMode: "reader",
      });
      usePreferencesStore.setState({
        prefs: { after_reading: "after_0_3s" },
        loaded: true,
      });

      render(<ArticlePane {...requirePrimaryArticlePaneProps()} />, {
        wrapper: createWrapper(),
      });

      await vi.advanceTimersByTimeAsync(300);
      expect(calls).not.toContainEqual(autoMarkArticleReadCall);

      act(() => {
        useUiStore.getState().selectArticle("art-1");
      });
      expect(useUiStore.getState().articleEngagement).toBe("reading");

      await vi.advanceTimersByTimeAsync(299);
      expect(calls).not.toContainEqual(autoMarkArticleReadCall);

      await vi.advanceTimersByTimeAsync(1);
      await Promise.resolve();
      await Promise.resolve();

      expect(calls.filter((call) => call.cmd === "mark_article_read")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retains an auto-marked article in unread view before the delayed read mutation resolves", async () => {
    vi.useFakeTimers();

    if (!primaryArticle) {
      throw new Error("primaryArticle fixture is missing");
    }

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "mark_article_read":
          return new Promise(() => {
            // Keep the mutation pending to verify that retention happens when auto-mark fires.
          });
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "unread",
    });
    usePreferencesStore.setState({
      prefs: { after_reading: "after_1s" },
      loaded: true,
    });

    render(<ArticlePane article={primaryArticle} feed={primaryFeed} feedName="Feed One" />, {
      wrapper: createWrapper(),
    });
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.resolve();
    await Promise.resolve();

    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));
    vi.useRealTimers();
  });

  it("does not auto-mark the selected article again after the toolbar marks it unread", async () => {
    const calls: MockTauriCommandCall[] = [];
    const readArticle = { ...primaryArticle, is_read: true };
    const unreadArticle = { ...primaryArticle, is_read: false };

    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "get_article_tags":
          return [];
        case "mark_article_read":
        case "record_article_view":
          return null;
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    usePreferencesStore.setState({
      prefs: { after_reading: "after_0_3s" },
      loaded: true,
    });

    const { rerender } = render(<ArticlePane article={readArticle} feed={primaryFeed} feedName="Feed One" />, {
      wrapper: createWrapper(),
    });

    await screen.findByRole("heading", { level: 1, name: "First Article" });
    fireEvent.click(screen.getByRole("button", { name: "Toggle read" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "mark_article_read",
        args: { articleId: "art-1", read: false },
      });
    });

    rerender(<ArticlePane article={unreadArticle} feed={primaryFeed} feedName="Feed One" />);

    await new Promise((resolve) => setTimeout(resolve, 350));

    const markReadCalls = calls.filter(
      (call) => call.cmd === "mark_article_read" && call.args.articleId === "art-1" && call.args.read === true,
    );
    expect(markReadCalls).toHaveLength(0);
  });

  it("keeps the selected article visible in browser mode after unread auto-mark removes it from the unread source", async () => {
    if (!primaryArticle || !primaryFeed) {
      throw new Error("primary fixtures are missing");
    }

    let articlesState = sampleArticles.map((article) => ({ ...article }));

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return articlesState.filter(
            (article) => article.feed_id === args.feedId && (!args.unreadOnly || !article.is_read),
          );
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "on",
          });
        case "list_tags":
        case "get_article_tags":
          return [];
        case "mark_article_read":
          articlesState = articlesState.map((article) =>
            article.id === args.articleId ? { ...article, is_read: Boolean(args.read) } : article,
          );
          return null;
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

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/1",
      viewMode: "unread",
    });
    usePreferencesStore.setState({
      prefs: { after_reading: "immediately" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Close Web Preview" })).toBeInTheDocument();

    await waitFor(() => {
      expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(screen.queryByText("Article not found")).not.toBeInTheDocument();
    });
  });

  it("auto opens browser mode for all-items selection when the current feed enables web preview", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_account_articles":
          return sampleArticles;
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "on",
          });
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "all" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    usePreferencesStore.setState({
      prefs: { reader_mode_default: "true", web_preview_mode_default: "false" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });
  });

  it("renders web preview without a selected article when browser-only mode is requested", async () => {
    const previewUrl = "https://example.com/dev-preview";

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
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
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      contentMode: "browser",
      browserUrl: previewUrl,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Close Web Preview" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back to Reader" })).not.toBeInTheDocument();
    expect(screen.queryByText("Select an article")).not.toBeInTheDocument();
    expect(useUiStore.getState().contentMode).toBe("browser");
    expect(useUiStore.getState().browserUrl).toBe(previewUrl);
  });

  it("keeps browser preview visible when the selected article can no longer be resolved", async () => {
    const previewUrl = "https://example.com/1";

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return [];
        case "list_account_articles":
          return [];
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "on",
          });
        case "list_tags":
        case "get_article_tags":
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

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: previewUrl,
      viewMode: "unread",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Close Web Preview" })).toBeInTheDocument();
    expect(screen.queryByText("Article not found")).not.toBeInTheDocument();
  });

  it("keeps browser preview available for unread smart-view selections that only exist in the unread query source", async () => {
    const previewUrl = "https://example.com/1";
    const offSourceArticles = listOffSourceArticlesExcept("art-1");

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_account_articles":
          return args.unreadOnly ? sampleArticles.filter((article) => article.id === "art-1") : offSourceArticles;
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "on",
          });
        case "list_tags":
        case "get_article_tags":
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

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "unread" },
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: previewUrl,
      viewMode: "unread",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByRole("button", { name: "Close Web Preview" })).toBeInTheDocument();
    expect(screen.queryByText("Article not found")).not.toBeInTheDocument();
    expect(useUiStore.getState().browserUrl).toBe(previewUrl);
  });

  it("closes browser-only preview back to the empty state from shared shell controls", async () => {
    const previewUrl = "https://example.com/dev-preview";

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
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
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    const { rerender } = render(<ArticleView />, { wrapper: createWrapper() });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      contentMode: "browser",
      browserUrl: previewUrl,
    });
    rerender(<ArticleView />);

    await userEvent.setup().click(await screen.findByRole("button", { name: "Close Web Preview" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("empty");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(screen.getByText("Select an article")).toBeInTheDocument();
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      contentMode: "browser",
      browserUrl: previewUrl,
    });
    rerender(<ArticleView />);

    await screen.findByTestId("browser-overlay-shell");
    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("empty");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(screen.getByText("Select an article")).toBeInTheDocument();
    });
  });

  it("keeps empty-state article actions hidden while preserving the passive toolbar shell", () => {
    render(<ArticleView />, { wrapper: createWrapper() });

    const emptyStateCard = screen.getByText("Select an article").parentElement;
    expect(emptyStateCard).toBeInTheDocument();
    expect(emptyStateCard).toHaveClass(...readerPassiveCardClassName.split(" "));
    expect(emptyStateCard).toHaveClass(...readerPassiveCardPaddingClassName.split(" "));
    expect(emptyStateCard).not.toHaveClass("motion-content-swap");
    expect(emptyStateCard).not.toHaveAttribute("data-motion-phase");
    expect(screen.queryByRole("button", { name: "Toggle read" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Toggle star" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Web Preview" })).not.toBeInTheDocument();
  });

  it("lands on the first feed article when a feed is selected without an article", async () => {
    usePreferencesStore.setState({
      prefs: { open_first_article_on_feed_selection: "true" },
      loaded: true,
    });
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("article-pane")).toHaveAttribute("aria-label", "First Article");
    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).not.toBe("empty");
    });
    expect(screen.queryByTestId("article-selection-summary")).not.toBeInTheDocument();
    expect(screen.queryByText("Select an article")).not.toBeInTheDocument();
  });

  it("does not land on the first feed article when a feed is selected without an article and the preference is off", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("article-selection-summary")).toBeInTheDocument();
    expect(useUiStore.getState().selectedArticleId).toBeNull();
    expect(useUiStore.getState().contentMode).toBe("empty");
  });

  it("keeps the feed summary card stable when the selected feed has no articles", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles":
          return [];
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    const summary = await screen.findByTestId("article-selection-summary");
    expect(summary).toHaveClass("rounded-md", "border", "border-border/80", "bg-card/38", "shadow-none");
    expect(summary).toHaveClass(...readerPassiveCardPaddingClassName.split(" "));
    expectSummaryScopeLabel(summary, "Tech Blog");
    expect(within(summary).getByText("Unread 5")).toHaveClass("motion-content-swap", "tabular-nums");
    expect(within(summary).getByText("Today 0")).toBeInTheDocument();
    expect(within(summary).getByText("Last 7 days 0")).toBeInTheDocument();
    expect(within(summary).getAllByRole("link")).toHaveLength(1);
    expect(within(summary).queryByText("Feeds")).not.toBeInTheDocument();
    expect(within(summary).getByText("Tech Blog")).toHaveClass("text-xl", "font-semibold");
    expect(within(summary).getByRole("link", { name: "example.com" })).toHaveAttribute("href", "https://example.com");
    expect(within(summary).queryByRole("button", { name: /Manage subscription.*Tech Blog/i })).not.toBeInTheDocument();
    expect(within(summary).queryByText("Latest article")).not.toBeInTheDocument();
    expect(within(summary).getByText("Latest article published")).toBeInTheDocument();
    expect(within(summary).getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("Select an article")).not.toBeInTheDocument();
  });

  it.each(["in_app", "default_browser"] as const)(
    "opens the feed website by %s preference and externally on meta-click, with a host-only tooltip",
    async (openLinks) => {
      usePreferencesStore.setState({ prefs: { open_links: openLinks } });
      const calls: MockTauriCommandCall[] = [];
      setupTauriMocks((cmd, args) => {
        calls.push({ cmd, args });
        switch (cmd) {
          case "list_accounts":
            return sampleAccounts;
          case "list_feeds":
            return [
              {
                id: "feed-1",
                account_id: args.accountId,
                folder_id: null,
                remote_id: null,
                title: "Tech Blog",
                url: "https://example.com/feed.xml",
                site_url: "https://www.example.com/blog/page?token=secret",
                icon_url: null,
                unread_count: 0,
                reader_mode: "inherit",
                web_preview_mode: "inherit",
                created_at: null,
              },
            ];
          case "list_articles":
          case "list_tags":
          case "get_article_tags":
            return [];
          default:
            return undefined;
        }
      });
      useUiStore.setState({
        ...useUiStore.getInitialState(),
        selectedAccountId: "acc-1",
        selection: { type: "feed", feedId: "feed-1" },
        selectedArticleId: null,
        contentMode: "empty",
      });

      render(<ArticleView />, { wrapper: createWrapper() });

      const summary = await screen.findByTestId("article-selection-summary");
      const hostLink = within(summary).getByRole("link", { name: "www.example.com" });
      expect(hostLink).toHaveAttribute(
        "title",
        openLinks === "in_app" ? "Open in app (www.example.com)" : "Open in external browser (www.example.com)",
      );

      fireEvent.click(hostLink, { metaKey: true });
      await waitFor(() => {
        expect(calls.filter(({ cmd }) => cmd === "open_in_browser")).toHaveLength(1);
      });
      expect(useUiStore.getState().browserUrl).toBeNull();

      fireEvent.click(hostLink);
      await waitFor(() => {
        if (openLinks === "in_app") {
          expect(useUiStore.getState().browserUrl).toContain("www.example.com");
        } else {
          expect(calls.filter(({ cmd }) => cmd === "open_in_browser")).toHaveLength(2);
          expect(useUiStore.getState().browserUrl).toBeNull();
        }
      });
    },
  );

  it("renders a folder identity summary without history metadata when the selected folder has no articles", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: "acc-1",
              name: "Gaming",
              sort_order: 0,
            },
          ];
        case "list_feeds":
          return [
            {
              id: "feed-folder-empty",
              account_id: args.accountId,
              folder_id: "folder-1",
              remote_id: null,
              title: "Quiet Feed",
              url: "https://example.com/quiet.xml",
              site_url: "https://example.com/quiet",
              icon_url: null,
              unread_count: 3,
              reader_mode: "inherit",
              web_preview_mode: "inherit",
              created_at: null,
            },
          ];
        case "list_account_articles":
        case "list_folder_articles":
          return [];
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    const summary = await screen.findByTestId("article-selection-summary");
    expect(within(summary).queryByText(/^Overview$/i)).not.toBeInTheDocument();
    expect(within(summary).getByText("Gaming")).toHaveClass("text-xl", "font-semibold");
    expect(within(summary).getByText("1 feed")).toBeInTheDocument();
    expectSummaryMetricMotionValue(summary, "Unread", "3");
    expectSummaryMetricMotionValue(summary, "Published today", "0");
    expectSummaryMetricMotionValue(summary, "New this week", "0");
    expect(within(summary).getByText("Feeds")).toBeInTheDocument();
    expect(within(summary).getByText("Quiet Feed")).toBeInTheDocument();
    expect(within(summary).getByText("Latest update")).toBeInTheDocument();
    expect(screen.queryByText("Select an article")).not.toBeInTheDocument();
  });

  it("selects the feed when a recent feed row is clicked from a folder summary", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: "acc-1",
              name: "Gaming",
              sort_order: 0,
            },
          ];
        case "list_feeds":
          return [
            {
              id: "feed-folder-empty",
              account_id: args.accountId,
              folder_id: "folder-1",
              remote_id: null,
              title: "Quiet Feed",
              url: "https://example.com/quiet.xml",
              site_url: "https://example.com/quiet",
              icon_url: null,
              unread_count: 3,
              reader_mode: "inherit",
              web_preview_mode: "inherit",
              created_at: null,
            },
          ];
        case "list_account_articles":
        case "list_folder_articles":
          return [];
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    const user = userEvent.setup();
    render(<ArticleView />, { wrapper: createWrapper() });

    const summary = await screen.findByTestId("article-selection-summary");
    const quietFeedButton = within(summary).getByRole("button", { name: /Quiet Feed/ });
    expect(quietFeedButton).toHaveClass("motion-reduce:active:scale-100");
    await user.click(quietFeedButton);

    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: "feed-folder-empty" });
    });
  });

  it("opens the shared feed context menu when a recent feed row is right-clicked from a folder summary", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: "acc-1",
              name: "Gaming",
              sort_order: 0,
            },
          ];
        case "list_feeds":
          return [
            {
              id: "feed-folder-empty",
              account_id: args.accountId,
              folder_id: "folder-1",
              remote_id: null,
              title: "Quiet Feed",
              url: "https://example.com/quiet.xml",
              site_url: "https://example.com/quiet",
              icon_url: null,
              unread_count: 3,
              reader_mode: "inherit",
              web_preview_mode: "inherit",
              created_at: null,
            },
          ];
        case "list_account_articles":
        case "list_folder_articles":
          return [];
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    const summary = await screen.findByTestId("article-selection-summary");
    const recentFeedRow = within(summary).getByRole("button", { name: /Quiet Feed/ });
    expect(recentFeedRow).toHaveAttribute("aria-haspopup", "menu");

    fireEvent.contextMenu(recentFeedRow);

    expect(await screen.findByText("Unsubscribe…")).toBeInTheDocument();
    expect(useUiStore.getState().selection).toEqual({ type: "folder", folderId: "folder-1" });

    // Webviews that emit `click` alongside `contextmenu` must not select the feed,
    // because selecting replaces the summary view that owns the open menu.
    fireEvent.click(recentFeedRow);
    fireEvent.click(recentFeedRow, { ctrlKey: true });

    expect(useUiStore.getState().selection).toEqual({ type: "folder", folderId: "folder-1" });
  });

  it("lands on the first folder article when a folder is selected without an article", async () => {
    usePreferencesStore.setState({
      prefs: { open_first_article_on_feed_selection: "true" },
      loaded: true,
    });
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: "acc-1",
              name: "Gaming",
              sort_order: 0,
            },
          ];
        case "list_feeds":
          return listAccountFeedsInFolder(args.accountId, "folder-1");
        case "list_account_articles":
          return sampleArticles;
        case "list_folder_articles":
          return sampleArticles;
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("article-pane")).toHaveAttribute("aria-label", "First Article");
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({ type: "folder", folderId: "folder-1" });
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).not.toBe("empty");
    });
    expect(screen.queryByTestId("article-selection-summary")).not.toBeInTheDocument();
    expect(screen.queryByText("Select an article")).not.toBeInTheDocument();
  });

  it("does not land on the first folder article when a folder is selected without an article and the preference is off", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: "acc-1",
              name: "Gaming",
              sort_order: 0,
            },
          ];
        case "list_feeds":
          return listAccountFeedsInFolder(args.accountId, "folder-1");
        case "list_account_articles":
          return sampleArticles;
        case "list_folder_articles":
          return sampleArticles;
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "folder", folderId: "folder-1" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("article-selection-summary")).toBeInTheDocument();
    expect(useUiStore.getState().selectedArticleId).toBeNull();
    expect(useUiStore.getState().contentMode).toBe("empty");
  });

  it("lands on the first tagged article when a tag is selected without an article", async () => {
    usePreferencesStore.setState({
      prefs: { open_first_article_on_feed_selection: "true" },
      loaded: true,
    });
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_tags":
          return sampleTags;
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_articles_by_tag":
          return listSampleArticlesByTagId(args.tagId);
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "tag", tagId: "tag-1" },
      selectedArticleId: null,
      viewMode: "all",
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("article-pane")).toHaveAttribute("aria-label", "First Article");
    await waitFor(() => {
      expect(useUiStore.getState().selection).toEqual({ type: "tag", tagId: "tag-1" });
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().contentMode).not.toBe("empty");
    });
    expect(screen.queryByTestId("article-selection-summary")).not.toBeInTheDocument();
  });

  it("lands on the first unread smart-view article when unread is selected without an article", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "unread" },
      selectedArticleId: null,
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("article-pane")).toHaveAttribute("aria-label", "First Article");
    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-1");
      expect(useUiStore.getState().articleEngagement).toBe("preview");
      expect(useUiStore.getState().contentMode).not.toBe("empty");
    });
    expect(screen.queryByTestId("article-selection-summary")).not.toBeInTheDocument();
  });

  it("lands on the first starred smart-view article when starred is selected without an article", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "starred" },
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("article-pane")).toHaveAttribute("aria-label", "Second Article");
    await waitFor(() => {
      expect(useUiStore.getState().selectedArticleId).toBe("art-2");
      expect(useUiStore.getState().contentMode).not.toBe("empty");
    });
    expect(screen.queryByTestId("article-selection-summary")).not.toBeInTheDocument();
  });

  it("renders a recent smart-view summary card without the starred treatment", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "smart", kind: "recent" },
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    const summary = await screen.findByTestId("article-selection-summary");
    expect(summary).not.toHaveAttribute("data-selection-identity-accent");
    expectSummaryScopeLabel(summary, /^(Recently viewed|recent_articles)$/i);
    expect(within(summary).queryByRole("heading", { level: 3, name: /^Starred$/i })).not.toBeInTheDocument();
    expect(within(summary).queryByTestId("article-selection-leading-visual")).not.toBeInTheDocument();
    expectSummaryMetricMotionValue(summary, "Published today", "0");
    expectSummaryMetricMotionValue(summary, "New this week", "0");
  });

  it("renders account setup guidance when no accounts are available", async () => {
    setupTauriMocks((cmd) => (["list_accounts", "list_tags", "get_article_tags"].includes(cmd) ? [] : undefined));

    render(<ArticleView />, { wrapper: createWrapper() });

    const accountSetupCard = (await screen.findByText("Choose how to get started")).parentElement;
    expect(accountSetupCard).toBeInTheDocument();
    expect(accountSetupCard).toHaveClass("motion-content-swap");
    expect(accountSetupCard).toHaveAttribute("data-motion-phase", "entering");
    expect(accountSetupCard).toHaveStyle({
      "--motion-content-swap-offset": "10px",
      "--motion-duration-content-swap": "260ms",
    });
    expect(screen.getByText("Read on this device without signing up, or sync with FreshRSS.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add account…" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add a URL" }));
    expect(useUiStore.getState().settingsAddAccountInitialKind).toBe("Local");
    expect(useUiStore.getState().settingsFirstRunIntent).toEqual({ phase: "create", destination: "url" });
    fireEvent.click(screen.getByRole("button", { name: "Import subscriptions (OPML)" }));
    expect(useUiStore.getState().settingsAddAccountInitialKind).toBe("Local");
    expect(useUiStore.getState().settingsFirstRunIntent).toEqual({ phase: "create", destination: "opml" });
    fireEvent.click(screen.getByRole("button", { name: "Connect to FreshRSS" }));
    expect(useUiStore.getState().settingsAddAccountInitialKind).toBe("FreshRss");
    expect(useUiStore.getState().settingsFirstRunIntent).toBeNull();
    expect(screen.queryByText("Select an article")).not.toBeInTheDocument();
  });

  it("renders feed setup guidance when the selected account has no feeds", async () => {
    setupTauriMocks((cmd, _args) => {
      switch (cmd) {
        case "list_accounts":
          return sampleAccounts;
        case "list_feeds":
          return [];
        case "list_account_articles":
          return [];
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        case "count_account_unread_articles":
        case "count_account_starred_articles":
          return 0;
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "all" },
      contentMode: "empty",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    const feedSetupCard = (await screen.findByText("Add a site to follow")).parentElement;
    expect(feedSetupCard).toBeInTheDocument();
    expect(feedSetupCard).toHaveClass("motion-content-swap");
    expect(feedSetupCard).toHaveAttribute("data-motion-phase", "entering");
    expect(feedSetupCard).toHaveStyle({
      "--motion-content-swap-offset": "10px",
      "--motion-duration-content-swap": "260ms",
    });
    expect(screen.getByText("New articles from sites you follow will appear in the list.")).toBeInTheDocument();
    expect(screen.getByText("Use the + button in the top-left to add a feed.")).toBeInTheDocument();
    expect(screen.getByText("Paste a site URL or feed URL to discover feeds automatically.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add feed" })).toBeInTheDocument();
    expect(screen.queryByText("Select an article")).not.toBeInTheDocument();
  });

  it("keeps intent and article-driven entries on the same minimal viewer shell", async () => {
    const user = userEvent.setup();

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
        case "get_article_tags":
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

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });

    const articleEntry = render(<ArticleView />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: "Open Web Preview" }));

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("browser");
      expect(useUiStore.getState().browserUrl).toBe("https://example.com/1");
    });

    expect(await screen.findByTestId("browser-overlay-shell")).toBeInTheDocument();
    expect(screen.queryByText("Web Preview")).not.toBeInTheDocument();

    articleEntry.unmount();

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      contentMode: "browser",
      browserUrl: "https://example.com/dev-preview",
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("browser-overlay-shell")).toBeInTheDocument();
    expect(screen.queryByText("Web Preview")).not.toBeInTheDocument();
  });

  it.each(["true", "false"])(
    "applies preview default %s after an uncached article unmounts and remounts the pane",
    async (preview) => {
      const nextArticle = {
        ...primaryArticle,
        id: "article-cache-miss",
        title: "Deferred article",
        url: "https://example.com/deferred",
      };
      const pendingArticle = createDeferred<typeof nextArticle>();
      setupTauriMocks((cmd, args) => {
        switch (cmd) {
          case "list_articles":
            return [primaryArticle];
          case "list_feeds":
            return [primaryFeed];
          case "list_tags":
          case "get_article_tags":
            return [];
          case "get_article":
            return args.articleId === nextArticle.id ? pendingArticle.promise : primaryArticle;
          default:
            return undefined;
        }
      });
      useUiStore.setState({
        ...useUiStore.getInitialState(),
        selectedAccountId: "acc-1",
        selection: { type: "feed", feedId: "feed-1" },
        selectedArticleId: primaryArticle.id,
        contentMode: "reader",
      });
      usePreferencesStore.setState({
        prefs: { reader_mode_default: "true", web_preview_mode_default: preview },
        loaded: true,
      });
      render(<ArticleView />, { wrapper: createWrapper() });
      await screen.findByTestId("article-pane");
      act(() => useUiStore.getState().openBrowser("https://other.example.com/intentional"));
      await waitFor(() => expect(useUiStore.getState().browserUrl).toBe("https://other.example.com/intentional"));

      act(() => useUiStore.getState().selectArticle(nextArticle.id));
      await waitFor(() => expect(screen.queryByTestId("article-pane")).not.toBeInTheDocument());
      expect(useUiStore.getState().browserUrl).toBe("https://other.example.com/intentional");
      await act(async () => pendingArticle.resolve(nextArticle));
      await screen.findByTestId("article-pane");
      await waitFor(() => {
        expect(useUiStore.getState().browserUrl).toBe(preview === "true" ? nextArticle.url : null);
        expect(useUiStore.getState().contentMode).toBe(preview === "true" ? "browser" : "reader");
      });
    },
  );

  it("keeps explicit reader-only feeds in reader mode even when the global default enables web preview", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "off",
          });
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    usePreferencesStore.setState({
      prefs: { reader_mode_default: "true", web_preview_mode_default: "true" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    await screen.findByRole("heading", { level: 1, name: "First Article" });

    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().browserUrl).toBeNull();
  });

  it("renders the reader from the by-id fetch even before account articles finish loading", async () => {
    let resolveAccountArticles: ((articles: typeof sampleArticles) => void) | undefined;

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_account_articles":
          return new Promise<typeof sampleArticles>((resolve) => {
            resolveAccountArticles = resolve;
          });
        case "list_feeds":
          return listSampleFeedsByAccountId(args.accountId);
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "all" },
      selectedArticleId: "art-1",
      contentMode: "reader",
    });
    usePreferencesStore.setState({
      prefs: { reader_mode_default: "true", web_preview_mode_default: "false" },
      loaded: true,
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    // The by-id fetch resolves the selected article, so the reader renders without a
    // not-found interstitial while the account article list is still loading.
    await screen.findByRole("heading", { level: 1, name: "First Article" });
    expect(screen.queryByText("Article not found")).not.toBeInTheDocument();

    const resolveLoadedArticles = resolveAccountArticles;
    if (!resolveLoadedArticles) {
      throw new Error("account articles resolver was not set");
    }

    resolveLoadedArticles(sampleArticles);

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: "First Article" })).toBeInTheDocument();
    });

    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().browserUrl).toBeNull();
  });

  it("keeps the reader scroll region shrinkable when the web preview warning is shown", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    usePreferencesStore.setState({
      prefs: { reader_mode_default: "true", web_preview_mode_default: "false" },
      loaded: true,
    });

    render(
      <ArticlePane
        article={{ ...primaryArticle, url: "" }}
        feed={{ ...primaryFeed, reader_mode: "on", web_preview_mode: "on" }}
        feedName="Tech Blog"
      />,
      { wrapper: createWrapper() },
    );

    const warning = await screen.findByText("This article does not support web preview");

    expect(screen.getByTestId("article-reader-body")).toHaveClass("min-h-0");
    expect(screen.getByTestId("article-reader-body")).toHaveClass("flex-1");
    expect(screen.getByTestId("article-reader-scroll-area")).toHaveClass("h-full");
    expect(
      screen.getByRole("heading", { level: 1, name: "First Article" }).closest('[data-slot="scroll-area-content"]'),
    ).toHaveClass("pr-3");
    expect(warning).toHaveClass("bg-state-warning-surface", "text-state-warning-foreground");
  });

  it("scrolls the reader viewport with arrows, Space, and Shift+Space", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });
    const longArticle = {
      ...primaryArticle,
      content_sanitized: Array.from(
        { length: 16 },
        (_, index) =>
          `<p>Long reader keyboard test paragraph ${index + 1}. This paragraph keeps the article scrollable.</p>`,
      ).join(""),
    };

    render(<ArticlePane article={longArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />, {
      wrapper: createWrapper(),
    });

    await screen.findByRole("heading", { level: 1, name: "First Article" });
    const viewport = getArticleReaderViewport();
    Object.defineProperty(viewport, "clientHeight", {
      configurable: true,
      value: 500,
    });
    viewport.scrollTop = 0;

    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(viewport.scrollTop).toBe(400);

    fireEvent.keyDown(viewport, { key: "ArrowUp" });
    expect(viewport.scrollTop).toBe(0);

    fireEvent.keyDown(viewport, { key: " " });
    expect(viewport.scrollTop).toBe(400);

    fireEvent.keyDown(viewport, { key: " ", shiftKey: true });
    expect(viewport.scrollTop).toBe(0);
  });

  it("scrolls the reader viewport from wheel input on the reader body", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });
    const longArticle = {
      ...primaryArticle,
      content_sanitized: Array.from(
        { length: 16 },
        (_, index) =>
          `<p>Long reader wheel test paragraph ${index + 1}. This paragraph keeps the article scrollable.</p>`,
      ).join(""),
    };

    render(<ArticlePane article={longArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />, {
      wrapper: createWrapper(),
    });

    const heading = await screen.findByRole("heading", { level: 1, name: "First Article" });
    const viewport = getArticleReaderViewport();
    viewport.scrollTop = 0;

    fireEvent.wheel(heading, { deltaY: 180 });

    expect(viewport.scrollTop).toBe(180);
  });

  it("keeps the article pane itself height-bounded so the reader viewport owns scrolling", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    render(<ArticlePane article={primaryArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />, {
      wrapper: createWrapper(),
    });

    await screen.findByRole("heading", { level: 1, name: "First Article" });
    expect(screen.getByTestId("article-pane")).toHaveClass("h-full", "min-h-0", "overflow-hidden");
    expect(screen.getByTestId("article-reader-body").parentElement).toHaveClass("h-full", "min-h-0", "overflow-hidden");
    expect(screen.getByTestId("article-reader-body")).toHaveClass("h-full", "min-h-0", "overflow-hidden");
  });

  it("batches article reader keyboard scroll position updates", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      setupTauriMocks((cmd) => {
        switch (cmd) {
          case "list_tags":
            return [];
          case "get_article_tags":
            return [];
          default:
            return undefined;
        }
      });
      const originalSetArticleReaderScrollPosition = useUiStore.getState().setArticleReaderScrollPosition;
      const setArticleReaderScrollPosition = vi.fn(originalSetArticleReaderScrollPosition);
      useUiStore.setState({ setArticleReaderScrollPosition });
      const longArticle = {
        ...primaryArticle,
        content_sanitized: Array.from(
          { length: 16 },
          (_, index) =>
            `<p>Long reader keyboard test paragraph ${index + 1}. This paragraph keeps the article scrollable.</p>`,
        ).join(""),
      };

      render(<ArticlePane article={longArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />, {
        wrapper: createWrapper(),
      });

      await screen.findByRole("heading", { level: 1, name: "First Article" });
      const viewport = getArticleReaderViewport();
      Object.defineProperty(viewport, "clientHeight", {
        configurable: true,
        value: 500,
      });
      viewport.scrollTop = 0;

      fireEvent.keyDown(viewport, { key: "ArrowDown" });
      fireEvent.keyDown(viewport, { key: "ArrowDown" });

      expect(viewport.scrollTop).toBe(800);
      expect(setArticleReaderScrollPosition).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(120);

      expect(setArticleReaderScrollPosition).toHaveBeenCalledOnce();
      expect(setArticleReaderScrollPosition).toHaveBeenCalledWith(primaryArticle.id, 800);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retains scroll position for article revisits and resets unread positions for new articles", async () => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    const { rerender } = render(
      <ArticlePane article={primaryArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />,
      { wrapper: createWrapper() },
    );

    await screen.findByRole("heading", { level: 1, name: "First Article" });
    const viewport = getArticleReaderViewport();
    viewport.scrollTop = 320;
    fireEvent.scroll(viewport);

    rerender(
      <ArticlePane
        article={{ ...primaryArticle, id: "art-next", title: "Next Article" }}
        feed={{ ...primaryFeed, reader_mode: "on" }}
        feedName="Tech Blog"
      />,
    );

    await screen.findByRole("heading", { level: 1, name: "Next Article" });
    expect(viewport.scrollTop).toBe(0);
    viewport.scrollTop = 120;
    fireEvent.scroll(viewport);

    rerender(
      <ArticlePane article={primaryArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />,
    );

    await screen.findByRole("heading", { level: 1, name: "First Article" });
    expect(viewport.scrollTop).toBe(320);
  });

  it("batches article reader scroll position updates while preserving the latest position", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      setupTauriMocks((cmd) => {
        switch (cmd) {
          case "list_tags":
            return [];
          case "get_article_tags":
            return [];
          default:
            return undefined;
        }
      });
      const originalSetArticleReaderScrollPosition = useUiStore.getState().setArticleReaderScrollPosition;
      const setArticleReaderScrollPosition = vi.fn(originalSetArticleReaderScrollPosition);
      useUiStore.setState({ setArticleReaderScrollPosition });

      render(
        <ArticlePane article={primaryArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />,
        {
          wrapper: createWrapper(),
        },
      );

      await screen.findByRole("heading", { level: 1, name: "First Article" });
      const viewport = getArticleReaderViewport();

      viewport.scrollTop = 240;
      fireEvent.scroll(viewport);
      viewport.scrollTop = 360;
      fireEvent.scroll(viewport);

      expect(setArticleReaderScrollPosition).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(120);

      expect(setArticleReaderScrollPosition).toHaveBeenCalledOnce();
      expect(setArticleReaderScrollPosition).toHaveBeenCalledWith(primaryArticle.id, 360);
      expect(useUiStore.getState().articleReaderScrollPositions.get(primaryArticle.id)).toBe(360);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flushes a pending article reader scroll position on unmount", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      setupTauriMocks((cmd) => {
        switch (cmd) {
          case "list_tags":
            return [];
          case "get_article_tags":
            return [];
          default:
            return undefined;
        }
      });
      const originalSetArticleReaderScrollPosition = useUiStore.getState().setArticleReaderScrollPosition;
      const setArticleReaderScrollPosition = vi.fn(originalSetArticleReaderScrollPosition);
      useUiStore.setState({ setArticleReaderScrollPosition });

      const { unmount } = render(
        <ArticlePane article={primaryArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />,
        {
          wrapper: createWrapper(),
        },
      );

      useUiStore.setState({ selectedArticleId: primaryArticle.id, contentMode: "reader" });

      await screen.findByRole("heading", { level: 1, name: "First Article" });
      const viewport = getArticleReaderViewport();

      viewport.scrollTop = 280;
      fireEvent.scroll(viewport);

      expect(setArticleReaderScrollPosition).not.toHaveBeenCalled();

      unmount();

      expect(setArticleReaderScrollPosition).toHaveBeenCalledOnce();
      expect(setArticleReaderScrollPosition).toHaveBeenCalledWith(primaryArticle.id, 280);
      expect(useUiStore.getState().articleReaderScrollPositions.get(primaryArticle.id)).toBe(280);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([1, -1, null] as const)("keeps article detail still when navigation direction is %s", async (direction) => {
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_tags":
          return [];
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });
    useUiStore.setState({ articleNavigationDirection: direction });

    render(<ArticlePane article={primaryArticle} feed={{ ...primaryFeed, reader_mode: "on" }} feedName="Tech Blog" />, {
      wrapper: createWrapper(),
    });

    await screen.findByRole("heading", { level: 1, name: "First Article" });
    const readerBody = screen.getByTestId("article-reader-body");
    expect(readerBody).not.toHaveClass("motion-article-slide");
    expect(readerBody).not.toHaveAttribute("data-motion-direction");
  });

  it("keeps the article reader still across repeated next and previous selections", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_articles":
          return listSampleArticlesByFeedId(args.feedId);
        case "list_account_articles":
          return listSampleArticlesByAccountId(args.accountId);
        case "list_feeds":
          return listAccountFeedsWithFeedOneModes({
            accountId: args.accountId,
            readerMode: "on",
            webPreviewMode: "off",
          });
        case "list_tags":
        case "get_article_tags":
          return [];
        default:
          return undefined;
      }
    });

    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectArticle("art-1");

    render(<ArticleView />, { wrapper: createWrapper() });
    await screen.findByRole("heading", { level: 1, name: "First Article" });

    const navigationSteps = [
      { articleId: "art-2", direction: 1, title: "Second Article" },
      { articleId: "art-1", direction: -1, title: "First Article" },
      { articleId: "art-2", direction: 1, title: "Second Article" },
      { articleId: "art-1", direction: -1, title: "First Article" },
    ] as const;

    for (const { articleId, direction, title } of navigationSteps) {
      act(() => useUiStore.getState().selectArticle(articleId, { navigationDirection: direction }));

      await screen.findByRole("heading", { level: 1, name: title });
      expect(useUiStore.getState().articleNavigationDirection).toBe(direction);

      const readerBody = screen.getByTestId("article-reader-body");
      expect(readerBody).not.toHaveClass("motion-article-slide");
      expect(readerBody).not.toHaveAttribute("data-motion-direction");
    }
  });

  it("renders the subscriptions index page instead of the reader when the subscriptions workspace is open", async () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "art-1",
      contentMode: "reader",
      subscriptionsWorkspace: { kind: "index", accountId: null },
    });

    render(<ArticleView />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "Subscriptions" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "First Article" })).not.toBeInTheDocument();
  });

  it("renders the share menu button when an article is selected", async () => {
    render(
      <ArticleToolbar
        article={primaryArticle ?? null}
        isBrowserOpen={false}
        onCloseView={() => {}}
        onToggleBrowserOverlay={() => {}}
      />,
      { wrapper: createWrapper() },
    );

    const shareButton = (await screen.findAllByRole("button", { name: "Share" }))[0];
    expect(shareButton).toBeInTheDocument();
    expect(shareButton).toBeEnabled();
    expect(shareButton).toHaveClass("size-8", "touch:size-11", "rounded-md", "text-foreground-soft");
    expect(shareButton).not.toHaveClass("md:size-8");
  });

  it("hides the share menu button when no article is selected", async () => {
    useUiStore.getState().selectAccount("acc-1");
    useUiStore.getState().selectFeed("feed-1");

    render(<ArticleView />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    });
  });

  it(
    "hides reading list action when platform does not support it",
    async () => {
      render(
        <ArticleToolbar
          article={primaryArticle ?? null}
          isBrowserOpen={false}
          onCloseView={() => {}}
          onToggleBrowserOverlay={() => {}}
        />,
        { wrapper: createWrapper() },
      );

      fireEvent.click(await screen.findByRole("button", { name: "Share" }, ciWaitOptions));
      await screen.findByRole("menuitem", { name: "Copy link" }, ciWaitOptions);

      expect(screen.queryByRole("menuitem", { name: "Add to Reading List" })).not.toBeInTheDocument();
    },
    readingListTestTimeout,
  );

  it(
    "shows reading list action when platform supports it",
    async () => {
      setReadingListPlatformSupport(true);

      render(
        <ArticleToolbar
          article={primaryArticle ?? null}
          isBrowserOpen={false}
          onCloseView={() => {}}
          onToggleBrowserOverlay={() => {}}
        />,
        { wrapper: createWrapper() },
      );

      fireEvent.click(await screen.findByRole("button", { name: "Share" }, ciWaitOptions));
      await screen.findByRole("menuitem", { name: "Copy link" }, ciWaitOptions);

      expect(await screen.findByRole("menuitem", { name: "Add to Reading List" }, ciWaitOptions)).toBeInTheDocument();
    },
    readingListTestTimeout,
  );

  it(
    "does not invoke add to reading list from keyboard shortcut when unsupported",
    async () => {
      const calls: MockTauriCommandCall[] = [];
      setupTauriMocks((cmd, args) => {
        calls.push({ cmd, args });

        switch (cmd) {
          case "list_articles":
            return listSampleArticlesByFeedId(args.feedId);
          case "list_account_articles":
            return listSampleArticlesByAccountId(args.accountId);
          case "list_feeds":
            return listSampleFeedsByAccountId(args.accountId);
          case "list_tags":
            return [
              { id: "tag-1", name: "Later", color: null },
              { id: "tag-2", name: "Important", color: "#ff0000" },
            ];
          case "get_article_tags":
            return [{ id: "tag-1", name: "Later", color: null }];
          case "add_to_reading_list":
          case "update_feed_display_settings":
            return null;
          default:
            return undefined;
        }
      });

      if (!primaryArticle) {
        throw new Error("primaryArticle fixture is missing");
      }

      render(<ArticlePane article={primaryArticle} feed={primaryFeed} feedName="Feed One" />, {
        wrapper: createWrapper(),
      });

      calls.length = 0;
      fireEvent(window, new Event(keyboardEvents.addToReadingList));
      await flushMicrotasksAndRealTimer();

      expect(calls).not.toContainEqual({
        cmd: "add_to_reading_list",
        args: { url: "https://example.com/1" },
      });
    },
    readingListTestTimeout,
  );

  it(
    "invokes add to reading list from keyboard shortcut when supported",
    async () => {
      const calls: MockTauriCommandCall[] = [];
      setupTauriMocks((cmd, args) => {
        calls.push({ cmd, args });

        switch (cmd) {
          case "list_articles":
            return listSampleArticlesByFeedId(args.feedId);
          case "list_account_articles":
            return listSampleArticlesByAccountId(args.accountId);
          case "list_feeds":
            return listSampleFeedsByAccountId(args.accountId);
          case "list_tags":
            return [
              { id: "tag-1", name: "Later", color: null },
              { id: "tag-2", name: "Important", color: "#ff0000" },
            ];
          case "get_article_tags":
            return [{ id: "tag-1", name: "Later", color: null }];
          case "add_to_reading_list":
          case "update_feed_display_settings":
            return null;
          default:
            return undefined;
        }
      });
      setReadingListPlatformSupport(true);
      if (!primaryArticle) {
        throw new Error("primaryArticle fixture is missing");
      }

      render(<ArticlePane article={primaryArticle} feed={primaryFeed} feedName="Feed One" />, {
        wrapper: createWrapper(),
      });

      calls.length = 0;
      fireEvent(window, new Event(keyboardEvents.addToReadingList));

      await waitFor(() => {
        expect(calls).toContainEqual({
          cmd: "add_to_reading_list",
          args: { url: "https://example.com/1" },
        });
      }, ciWaitOptions);
    },
    readingListTestTimeout,
  );

  it.each([
    { shortcut: "toggleStar", cmd: "toggle_article_star", args: { articleId: "art-1", starred: true } },
    { shortcut: "toggleRead", cmd: "mark_article_read", args: { articleId: "art-1", read: true } },
    {
      shortcut: "openExternalBrowser",
      cmd: "open_in_browser",
      args: { url: "https://example.com/1", background: false },
    },
    { shortcut: "addToReadingList", cmd: "add_to_reading_list", args: { url: "https://example.com/1" } },
  ] as const)(
    "dispatches one $cmd call per $shortcut shortcut while an article is open",
    async ({ shortcut, cmd, args: expectedArgs }) => {
      const calls: MockTauriCommandCall[] = [];
      setupTauriMocks((command, args) => {
        calls.push({ cmd: command, args });

        switch (command) {
          case "list_articles":
            return listSampleArticlesByFeedId(args.feedId);
          case "list_feeds":
            return listSampleFeedsByAccountId(args.accountId);
          case "list_tags":
          case "get_article_tags":
            return [];
          case "toggle_article_star":
          case "mark_article_read":
          case "open_in_browser":
          case "add_to_reading_list":
            return null;
          default:
            return undefined;
        }
      });
      setReadingListPlatformSupport(true);

      render(<ArticlePane {...requirePrimaryArticlePaneProps()} />, {
        wrapper: createWrapper(),
      });

      await flushMicrotasksAndRealTimer();
      calls.length = 0;
      fireEvent(window, new Event(keyboardEvents[shortcut]));
      await flushMicrotasksAndRealTimer();

      expect(calls.filter((call) => call.cmd === cmd)).toEqual([{ cmd, args: expectedArgs }]);
    },
  );
});
