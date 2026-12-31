import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vite-plus/test";
import type { SyncResultDto } from "@/api/schemas";
import type { FeedArticleSummaryDto, FeedDto, LocalFeedSyncStatusDto } from "@/api/tauri-commands";
import { createAddedFeedToast } from "@/components/reader/hooks/feed-dialogs/added-feed-toast";
import { BulkUnsubscribeRunner } from "@/components/subscriptions-index/bulk-unsubscribe-runner";
import { ResetKeptDialog } from "@/components/subscriptions-index/reset-kept-dialog";
import { SubscriptionsIndexPage } from "@/components/subscriptions-index/subscriptions-index-page";
import type { SubscriptionsIndexPageView } from "@/components/subscriptions-index/subscriptions-index-page-view";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import { __resetFeedRetryStateForTests } from "@/hooks/use-local-feed-sync-statuses";
import i18n from "@/lib/i18n";
import { invalidateSyncCompletedQueries, queryKeys } from "@/lib/query/query-invalidation";
import type { SubscriptionActionRail } from "@/lib/subscriptions/subscriptions-index";
import type {
  SubscriptionDetailCandidate,
  SubscriptionDetailMetrics,
  SubscriptionFilterOption,
  SubscriptionListGroup,
  SubscriptionListRow,
} from "@/lib/subscriptions/subscriptions-index.types";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useSubscriptionReviewStore } from "@/stores/subscription-review-store";
import { useUiStore } from "@/stores/ui-store";

function getRequiredHTMLElement(element: Element | null, description: string) {
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Expected ${description} to be an HTML element`);
  }
  return element;
}

let deleteFeedHandler: (() => unknown) | null = null;
let deleteFeedCalls: string[] = [];
let updateFeedFolderCalls: Array<{ feedId: unknown; folderId: unknown }> = [];
let feedRows: FeedDto[] = [];
let extraFeedSummaries: FeedArticleSummaryDto[] = [];
let documentVisibilityState = "visible";

function setDocumentVisibilityState(visibilityState: DocumentVisibilityState) {
  documentVisibilityState = visibilityState;
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => documentVisibilityState,
  });
}

describe("SubscriptionsIndexPage", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    await i18n.changeLanguage("ja");
    useSubscriptionReviewStore.setState({ kept: new Map() });
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      subscriptionsWorkspace: { kind: "index", accountId: "acc-1" },
    });
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    deleteFeedHandler = null;
    deleteFeedCalls = [];
    updateFeedFolderCalls = [];
    __resetFeedRetryStateForTests();
    setDocumentVisibilityState("visible");
    extraFeedSummaries = [];
    feedRows = [
      {
        id: "feed-1",
        account_id: "acc-1",
        folder_id: "folder-1",
        remote_id: null,
        title: "Example Feed",
        url: "https://example.com/feed.xml",
        site_url: "https://example.com",
        icon_url: null,
        unread_count: 0,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
      {
        id: "feed-2",
        account_id: "acc-1",
        folder_id: "folder-2",
        remote_id: null,
        title: "Fresh Feed",
        url: "https://example.com/fresh.xml",
        site_url: "https://example.com/fresh",
        icon_url: null,
        unread_count: 3,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
      {
        id: "feed-3",
        account_id: "acc-1",
        folder_id: null,
        remote_id: null,
        title: "Loose Feed",
        url: "https://example.com/loose.xml",
        site_url: "https://example.com/loose",
        icon_url: null,
        unread_count: 1,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
    ];

    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return feedRows;
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: args.accountId,
              name: "Work",
              sort_order: 0,
            },
            {
              id: "folder-2",
              account_id: args.accountId,
              name: "Work",
              sort_order: 1,
            },
          ];
        case "list_account_articles":
          return [
            {
              id: "art-1",
              feed_id: "feed-1",
              title: "Old article",
              content_sanitized: "<p>old</p>",
              summary: null,
              url: "https://example.com/old/1",
              author: null,
              published_at: "2024-01-01T10:00:00Z",
              thumbnail: null,
              is_read: true,
              is_starred: false,
            },
            {
              id: "art-2",
              feed_id: "feed-2",
              title: "Fresh article",
              content_sanitized: "<p>fresh</p>",
              summary: null,
              url: "https://example.com/fresh/1",
              author: null,
              published_at: "2099-04-01T10:00:00Z",
              thumbnail: null,
              is_read: false,
              is_starred: true,
            },
            {
              id: "art-3",
              feed_id: "feed-3",
              title: "Loose article",
              content_sanitized: "<p>loose</p>",
              summary: null,
              url: "https://example.com/loose/1",
              author: null,
              published_at: "2099-03-15T10:00:00Z",
              thumbnail: null,
              is_read: false,
              is_starred: false,
            },
          ];
        case "list_feed_article_summaries":
          return [
            {
              feed_id: "feed-1",
              latest_article_at: "2024-01-01T10:00:00Z",
              last_seen_article_at: null,
              last_seen_article_probe_completed: false,
              starred_count: 0,
              recent_article_count: 0,
            },
            {
              feed_id: "feed-2",
              latest_article_at: "2099-04-01T10:00:00Z",
              last_seen_article_at: null,
              last_seen_article_probe_completed: false,
              starred_count: 1,
              recent_article_count: 0,
            },
            {
              feed_id: "feed-3",
              latest_article_at: "2099-03-15T10:00:00Z",
              last_seen_article_at: null,
              last_seen_article_probe_completed: false,
              starred_count: 0,
              recent_article_count: 0,
            },
            ...extraFeedSummaries,
          ];
        case "get_feed_integrity_report":
          return {
            orphaned_article_count: 1,
            orphaned_feeds: [
              {
                missing_feed_id: "missing-feed",
                article_count: 1,
                latest_article_title: "Broken article",
                latest_article_published_at: "2026-04-01T10:00:00Z",
              },
            ],
          };
        case "list_tags":
          return [];
        case "get_tag_article_counts":
          return {};
        case "delete_feed":
          deleteFeedCalls.push(String(args.feedId));
          return deleteFeedHandler ? deleteFeedHandler() : null;
        case "update_feed_folder":
          updateFeedFolderCalls.push({ feedId: args.feedId, folderId: args.folderId });
          return null;
        default:
          return undefined;
      }
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    setDocumentVisibilityState("visible");
  });

  it("selects expanded rows by default and includes collapsed search results only on explicit selection", async () => {
    const [sample] = feedRows;
    if (!sample) throw new Error("Expected synthetic feed fixture");
    const cases = [
      ["a-1", "folder-1", "Match A1"],
      ["a-2", "folder-1", "Match A2"],
      ["b-1", "folder-2", "Match B1"],
      ["b-2", "folder-2", "Match B2"],
      ["b-3", "folder-2", "Match B3"],
      ["other", null, "Outside results"],
    ] as const;
    feedRows = cases.map(([id, folderId, title]) => ({
      ...sample,
      id,
      folder_id: folderId,
      title,
      url: `https://feeds.example.test/${id}.xml`,
    }));

    const user = userEvent.setup();
    render(
      <>
        <BulkUnsubscribeRunner />
        <SubscriptionsIndexPage />
      </>,
      { wrapper: createWrapper() },
    );
    const groupA = await screen.findByTestId("subscriptions-folder-row-folder-1");
    const groupB = screen.getByTestId("subscriptions-folder-row-folder-2");
    await user.click(groupB);
    await user.click(screen.getByRole("button", { name: "一括選択" }));
    expect(screen.getByRole("button", { name: "絞り込み結果をすべて選択（6件）" })).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox"), "Match");
    expect(screen.getByText("表示中のすべてを選択（2件）")).toBeInTheDocument();
    const selectExpanded = screen.getByRole("checkbox", { name: "表示中のフィードをすべて選択" });
    await user.click(selectExpanded);
    expect(screen.getByText("2件を選択中")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "購読解除…" }));
    const expandedDialog = await screen.findByRole("dialog", { name: "2件の購読を解除" });
    expect(within(expandedDialog).getByText("Match A1")).toBeInTheDocument();
    expect(within(expandedDialog).getByText("Match A2")).toBeInTheDocument();
    expect(within(expandedDialog).queryByText("Match B1")).not.toBeInTheDocument();
    await user.click(within(expandedDialog).getByRole("button", { name: "キャンセル" }));
    expect(deleteFeedCalls).toEqual([]);

    await user.click(groupA);
    expect(selectExpanded).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("2件を選択中（うち2件は非表示）")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "検索結果をすべて選択（5件）" }));
    expect(screen.getByText("5件を選択中（うち5件は非表示）")).toBeInTheDocument();
    expect(groupB).toHaveAttribute("aria-expanded", "false");
    await user.click(groupA);
    expect(screen.getByText("5件を選択中（うち3件は非表示）")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "購読解除…" }));
    const fullDialog = await screen.findByRole("dialog", { name: "5件の購読を解除" });
    expect(within(fullDialog).getByText("Match B3")).toBeInTheDocument();
    expect(within(fullDialog).queryByText("Outside results")).not.toBeInTheDocument();
    const confirm = within(fullDialog).getByRole("button", { name: /5件のフィードの購読を解除します/ });
    await waitFor(() => expect(confirm).toHaveFocus());
    await user.keyboard("{Enter}");

    await waitFor(() => expect([...deleteFeedCalls].sort()).toEqual(["a-1", "a-2", "b-1", "b-2", "b-3"]));
  });

  it("enters the subscription row groups once with a fade-only motion and settles without replaying on reveal", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      await screen.findAllByRole("heading", { name: "Work" });
      const root = screen.getByTestId("subscriptions-workspace-scroll-region");
      expect(root).not.toHaveClass("motion-content-swap");
      expect(root).not.toHaveAttribute("style");

      const scrollRegion = screen.getByTestId("subscriptions-list-scroll-region");
      const rowGroupWrappers = scrollRegion.querySelectorAll(".motion-content-swap");
      expect(rowGroupWrappers).toHaveLength(1);
      const rowGroupWrapper = getRequiredHTMLElement(rowGroupWrappers[0] ?? null, "row group motion wrapper");
      expect(rowGroupWrapper).toHaveAttribute("data-motion-phase", "entering");
      expect(rowGroupWrapper).toHaveStyle({
        "--motion-content-swap-offset": "0px",
        "--motion-duration-content-swap": "260ms",
      });
      expect(within(rowGroupWrapper).getAllByRole("heading", { name: "Work" })).toHaveLength(2);

      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      const detailMotion = detailPane.querySelector(".motion-content-swap");
      expect(detailMotion).toHaveAttribute("data-motion-phase", "entering");
      expect(detailMotion).not.toHaveAttribute("style");

      fireEvent.animationEnd(rowGroupWrapper);
      expect(rowGroupWrapper).toHaveAttribute("data-motion-phase", "steady");

      const listPane = getRequiredHTMLElement(scrollRegion.closest("section"), "list pane");
      expect(listPane).not.toHaveAttribute("hidden");
      fireEvent.click(await screen.findByRole("button", { name: /Example Feed/ }));
      expect(listPane).toHaveAttribute("hidden");
      fireEvent.click(within(detailPane).getByRole("button", { name: "一覧へ戻る" }));
      expect(listPane).not.toHaveAttribute("hidden");
      expect(scrollRegion.querySelector(".motion-content-swap")).toBe(rowGroupWrapper);
      expect(rowGroupWrapper).toHaveAttribute("data-motion-phase", "steady");
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("renders the filter bar and selects the first feed by default", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "戻る" })).toBeNull();
    expect(screen.getByRole("button", { name: "閉じる" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "全購読" })).toBeInTheDocument();
    expect(screen.getByText("総購読数")).toBeInTheDocument();
    expect(screen.getByText("90日以上未更新")).toBeInTheDocument();
    expect(screen.getByText("更新過多")).toBeInTheDocument();
    expect(await screen.findAllByRole("heading", { name: "Work" })).toHaveLength(2);
    expect(document.querySelectorAll('img[src*="google.com/s2/favicons?domain=example.com"]').length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText("未読 0件")).toBeInTheDocument();
    expect(screen.getByText(/^[\d,]+日前$/)).toBeInTheDocument();
    expect(screen.getAllByText("今日")).toHaveLength(2);

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    expect(await within(detailPane).findByRole("heading", { name: "Example Feed" })).toBeInTheDocument();
    expect(detailPane.querySelector(".motion-content-swap")).toHaveAttribute("data-motion-phase", "entering");
    expect(await within(detailPane).findByText(/RSS上で[\d,]+日、新しい記事がありません/)).toBeInTheDocument();
    expect(await within(detailPane).findByTestId("subscriptions-detail-action-rail")).toHaveClass(
      "motion-content-swap",
      "border-t",
    );
  });

  it.each([{ accountKind: "local" }, { accountKind: "FreshRss" }])(
    "reloads a healthy selected $accountKind feed and shows the existing busy feedback",
    async ({ accountKind }) => {
      const user = userEvent.setup();
      const syncResult = createDeferred<SyncResultDto>();
      const syncFeedIds: unknown[] = [];
      setupTauriMocks((cmd, args) => {
        if (cmd === "list_accounts") {
          return createSampleAccounts().map((account) =>
            account.id === "acc-1" ? { ...account, kind: accountKind } : account,
          );
        }
        if (cmd === "list_feeds") return feedRows;
        if (cmd === "trigger_sync_feed") {
          syncFeedIds.push(args.feedId);
          return syncResult.promise;
        }
        return undefined;
      });

      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));
      expect(await screen.findByRole("heading", { name: "Fresh Feed" })).toBeInTheDocument();
      const detailPane = screen.getByRole("region", { name: i18n.t("subscriptions:detail_heading") });
      const reloadButton = within(detailPane).getByRole("button", {
        name: i18n.t(
          accountKind === "local" ? "subscriptions:detail_feed_reload" : "subscriptions:detail_feed_reload_freshrss",
        ),
      });
      await user.click(reloadButton);

      await waitFor(() => expect(syncFeedIds).toEqual(["feed-2"]));
      expect(reloadButton).toBeDisabled();
      expect(reloadButton).toHaveAttribute("aria-busy", "true");

      await act(async () => {
        syncResult.resolve({ synced: false, total: 0, succeeded: 0, failed: [], warnings: [] });
      });

      expect(await screen.findByTestId("test-toast-host")).toHaveTextContent(
        i18n.t("subscriptions:fetch_error_retry_busy"),
      );
    },
  );

  it.each([
    { accountKind: "FreshRss", toast: /^FreshRSS から再取得しました/ },
    { accountKind: "local", toast: /^再取得しました/ },
  ])("announces a successful $accountKind reload with the account-specific wording", async ({ accountKind, toast }) => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return createSampleAccounts().map((account) =>
          account.id === "acc-1" ? { ...account, kind: accountKind } : account,
        );
      }
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "trigger_sync_feed") return { synced: true, total: 1, succeeded: 1, failed: [], warnings: [] };
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: /再取得/ }));

    expect(await screen.findByTestId("test-toast-host")).toHaveTextContent(toast);
  });

  it("tells FreshRSS users to update a failed bridge feed in FreshRSS", async () => {
    const user = userEvent.setup();
    feedRows = feedRows.map((feed) => (feed.id === "feed-2" ? { ...feed, url: "http://manga-feeds/fresh.xml" } : feed));
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return createSampleAccounts().map((account) =>
          account.id === "acc-1" ? { ...account, kind: "FreshRss" } : account,
        );
      }
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "get_remote_feed_sync_statuses") {
        return [
          { feed_id: "feed-1", last_success_at: "2026-04-10T00:00:00Z" },
          { feed_id: "feed-2", last_success_at: "2026-04-01T00:00:00Z" },
        ];
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));

    expect(await screen.findByTestId("subscriptions-remote-fetch-failure-detail")).toHaveTextContent(
      i18n.t("subscriptions:detail_remote_fetch_error_guidance"),
    );
  });

  it("clears a failed FreshRSS reload after a newer account sync and keeps it cleared on reopen", async () => {
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper({ includeToastHost: true });
    const accountStatus = {
      last_success_at: "2020-01-01T00:00:00Z",
      last_error: null,
      error_count: 0,
      next_retry_at: null,
      waiting_for_credential_access: false,
    };
    let lastAccountSuccessAt = accountStatus.last_success_at;
    let reopenedAccountStatus: Promise<typeof accountStatus> | undefined;
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") {
        return createSampleAccounts().map((account) =>
          account.id === "acc-1" ? { ...account, kind: "FreshRss" } : account,
        );
      }
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "get_account_sync_status") {
        return reopenedAccountStatus ?? { ...accountStatus, last_success_at: lastAccountSuccessAt };
      }
      if (cmd === "trigger_sync_feed") {
        return {
          synced: true,
          total: 1,
          succeeded: 0,
          failed: [{ account_id: "acc-1", account_name: "FreshRSS", message: "Fetch failed" }],
          warnings: [],
        };
      }
      return undefined;
    });

    const renderPage = () => render(<SubscriptionsIndexPage />, { wrapper });
    let page = renderPage();
    await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    expect(await within(detailPane).findByRole("heading", { name: "Fresh Feed" })).toBeInTheDocument();
    await user.click(
      within(detailPane).getByRole("button", { name: i18n.t("subscriptions:detail_feed_reload_freshrss") }),
    );
    expect(await screen.findByTestId("subscriptions-fetch-error-retry-outcome")).toHaveTextContent(
      "再取得が完了しませんでした",
    );

    lastAccountSuccessAt = new Date(Date.now() + 60_000).toISOString();
    act(() => invalidateSyncCompletedQueries(queryClient));
    await waitFor(() =>
      expect(screen.queryByTestId("subscriptions-fetch-error-retry-outcome")).not.toBeInTheDocument(),
    );

    page.unmount();
    queryClient.removeQueries({ queryKey: accountSyncStatusQueryKey("acc-1") });
    const reopenedStatus = createDeferred<typeof accountStatus>();
    reopenedAccountStatus = reopenedStatus.promise;
    page = renderPage();
    await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));
    expect(await screen.findByRole("heading", { name: "Fresh Feed" })).toBeInTheDocument();
    expect(screen.queryByTestId("subscriptions-fetch-error-retry-outcome")).not.toBeInTheDocument();
    await act(async () => {
      reopenedStatus.resolve({ ...accountStatus, last_success_at: lastAccountSuccessAt });
    });
    page.unmount();
  });

  it("shows the managed account name as header text without an in-page account switcher", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
    const headerBody = screen.getByTestId("workspace-header-body");
    expect(await within(headerBody).findByText("Local")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("omits the account name from the header when there is a single account", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return createSampleAccounts().filter((account) => account.id === "acc-1");
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
    const headerBody = screen.getByTestId("workspace-header-body");
    expect(within(headerBody).queryByText("Local")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("puts the fetch error filter after the fixed filters once a feed has a recorded error", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "get_local_feed_sync_statuses") {
        return [
          {
            feed_id: "feed-1",
            last_attempt_at: "2026-10-10T12:00:00Z",
            last_success_at: null,
            error_kind: "network",
            error_count: 1,
            diagnostic_id: "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1",
          },
        ];
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const group = await screen.findByRole("group", { name: "購読の絞り込み" });
    expect(await within(group).findByRole("button", { name: "取得エラー1" })).toHaveAttribute("aria-pressed", "false");
    expect(
      within(group)
        .getAllByRole("button")
        .map((button) => button.textContent?.replace(/\d+$/, "")),
    ).toEqual(["総購読数", "90日以上未更新", "更新過多", "取得エラー"]);
  });

  it("replaces the empty state with a retryable load error when the feed list fails", async () => {
    const user = userEvent.setup();
    let feedReads = 0;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") {
        feedReads += 1;
        if (feedReads === 1) throw new Error("feed list unavailable");
        return feedRows;
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const banner = await screen.findByTestId("subscriptions-list-load-error");
    expect(banner).toHaveAttribute("role", "alert");
    expect(screen.queryByText("一致する購読はありません。")).not.toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();

    await user.click(within(banner).getByRole("button", { name: "再試行" }));

    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    expect(screen.queryByTestId("subscriptions-list-load-error")).not.toBeInTheDocument();
    expect(feedReads).toBe(2);
  });

  it("shows a loading region instead of the empty state or zero counts while the lists load", async () => {
    const feeds = createDeferred<FeedDto[]>();
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feeds.promise;
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByTestId("subscriptions-list-skeleton")).toHaveTextContent("購読を読み込み中…");
    expect(screen.queryByText("一致する購読はありません。")).not.toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "一括選択" })).toBeDisabled();

    await act(async () => {
      feeds.resolve(feedRows);
    });

    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    expect(screen.queryByTestId("subscriptions-list-skeleton")).not.toBeInTheDocument();
  });

  it("hides summary-derived counts and retries once when the summaries fail", async () => {
    const user = userEvent.setup();
    let summaryReads = 0;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "list_feed_article_summaries") {
        summaryReads += 1;
        if (summaryReads === 1) throw new Error("summaries unavailable");
        return [];
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const banner = await screen.findByTestId("subscriptions-summary-load-error");
    expect(banner).toHaveAttribute("role", "alert");
    const group = screen.getByRole("group", { name: "購読の絞り込み" });
    expect(await within(group).findByRole("button", { name: "総購読数3" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "90日以上未更新" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "更新過多" })).toBeInTheDocument();

    await user.click(within(banner).getByRole("button", { name: "再試行" }));

    await waitFor(() => expect(screen.queryByTestId("subscriptions-summary-load-error")).not.toBeInTheDocument());
    expect(within(group).getByRole("button", { name: /^90日以上未更新\d+$/ })).toBeInTheDocument();
    expect(summaryReads).toBe(2);
  });

  it("keeps an incomplete retry result in the fetch error card instead of a toast", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "get_local_feed_sync_statuses") {
        return [
          {
            feed_id: "feed-1",
            last_attempt_at: "2026-04-04T12:00:00Z",
            last_success_at: null,
            error_kind: "network",
            error_count: 1,
            diagnostic_id: "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1",
          },
        ];
      }
      if (cmd === "trigger_sync_feed") {
        return {
          synced: true,
          total: 1,
          succeeded: 0,
          failed: [{ account_id: "acc-1", account_name: "Local", message: "Fetch failed" }],
          warnings: [],
        };
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const fetchErrorDetail = await screen.findByTestId("subscriptions-fetch-error-detail");
    await user.click(within(fetchErrorDetail).getByRole("button", { name: "再取得" }));

    const outcome = await screen.findByTestId("subscriptions-fetch-error-retry-outcome");
    expect(outcome).toHaveTextContent("再取得が完了しませんでした。結果を確認してください。");
    expect(outcome).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("subscriptions-fetch-error-detail")).toContainElement(outcome);
    expect(screen.queryByTestId("test-toast-host")).not.toBeInTheDocument();
  });

  it("announces a successful retry in the fetch error card until the statuses refresh", async () => {
    const user = userEvent.setup();
    const refreshedStatuses = createDeferred<LocalFeedSyncStatusDto[]>();
    let statusReads = 0;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "get_local_feed_sync_statuses") {
        statusReads += 1;
        if (statusReads > 1) return refreshedStatuses.promise;
        return [
          {
            feed_id: "feed-1",
            last_attempt_at: "2026-04-04T12:00:00Z",
            last_success_at: null,
            error_kind: "network",
            error_count: 1,
            diagnostic_id: null,
          },
        ];
      }
      if (cmd === "trigger_sync_feed") return { synced: true, total: 1, succeeded: 1, failed: [], warnings: [] };
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const fetchErrorDetail = await screen.findByTestId("subscriptions-fetch-error-detail");
    const detailPane = within(screen.getByTestId("subscriptions-detail-pane"));
    const retryButton = detailPane.getByRole("button", { name: /再取得/ });
    expect(fetchErrorDetail).toContainElement(retryButton);
    await user.click(retryButton);

    const outcome = await screen.findByTestId("subscriptions-fetch-error-retry-outcome");
    expect(outcome).toHaveTextContent("再取得しました");
    expect(outcome).toHaveAttribute("role", "status");
    // The card goes away once the statuses refresh, so success is also announced as a toast.
    expect(await screen.findByTestId("test-toast-host")).toHaveTextContent("再取得しました");

    await act(async () => {
      refreshedStatuses.resolve([]);
    });
    await waitFor(() => expect(screen.queryByTestId("subscriptions-fetch-error-detail")).not.toBeInTheDocument());
    expect(screen.queryByTestId("subscriptions-fetch-error-retry-outcome")).not.toBeInTheDocument();
    expect(detailPane.getByRole("button", { name: "フィードを再取得" })).toBeEnabled();
  });

  it("keeps the diagnostic copy failure on screen until it is dismissed", async () => {
    const user = userEvent.setup();
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "copy_to_clipboard") throw new Error("clipboard denied");
      if (cmd === "get_local_feed_sync_statuses") {
        return [
          {
            feed_id: "feed-1",
            last_attempt_at: "2026-04-04T12:00:00Z",
            last_success_at: null,
            error_kind: "network",
            error_count: 1,
            diagnostic_id: "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1",
          },
        ];
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const card = await screen.findByTestId("subscriptions-fetch-error-detail");
    await user.click(within(card).getByRole("button", { name: "詳細" }));
    await user.click(within(card).getByRole("button", { name: "診断番号をコピー" }));

    await waitFor(() =>
      expect(useUiStore.getState().toastMessage).toMatchObject({
        message: "診断番号をコピーできませんでした",
        severity: "error",
        persistent: true,
      }),
    );
  });

  it("keeps the page view props aligned with the shared subscriptions index models", () => {
    type PageViewProps = ComponentProps<typeof SubscriptionsIndexPageView>;

    expectTypeOf<PageViewProps["filterBar"]["options"][number]>().toEqualTypeOf<SubscriptionFilterOption>();
    expectTypeOf<PageViewProps["groups"][number]>().toEqualTypeOf<SubscriptionListGroup>();
    expectTypeOf<PageViewProps["selectedRow"]>().toEqualTypeOf<SubscriptionListRow | null>();
    expectTypeOf<PageViewProps["selectedMetrics"]>().toEqualTypeOf<SubscriptionDetailMetrics | null>();
    expectTypeOf<PageViewProps["selectedDetailCandidate"]>().toEqualTypeOf<SubscriptionDetailCandidate | null>();
    expectTypeOf<NonNullable<PageViewProps["actionRail"]>>().toEqualTypeOf<SubscriptionActionRail>();
  });

  it("renders lightweight feed rows and only highlights the selected feed", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const selectedFeed = await screen.findByRole("button", {
      name: /Example Feed/,
    });
    const secondaryFeed = screen.getByRole("button", { name: /Fresh Feed/ });
    expect(selectedFeed).toHaveAccessibleName(/Example Feed/);
    expect(selectedFeed).toHaveAccessibleName(/未読 0件/);
    expect(secondaryFeed.querySelector("[data-label-chip]")).toBeNull();
    await waitFor(() => {
      expect(selectedFeed).toHaveAttribute("aria-pressed", "true");
    });
    expect(selectedFeed).toHaveClass("motion-static-hover-surface");
    expect(selectedFeed).toHaveClass("bg-[color:var(--subscriptions-list-row-selected-surface)]");
    expect(selectedFeed).toHaveClass("shadow-[var(--subscriptions-list-row-selected-shadow)]");
    expect(selectedFeed).toHaveClass("focus-visible:ring-2");
    expect(selectedFeed.className).toMatch(/rounded-(md|lg|xl)/);
    const selectedFaviconSurface = getRequiredHTMLElement(
      selectedFeed.querySelector("span.rounded-md"),
      "selected favicon surface",
    );
    expect(selectedFaviconSurface.style.backgroundColor).toBe("var(--subscriptions-list-favicon-surface)");
    expect(selectedFaviconSurface.style.borderColor).toBe("var(--subscriptions-list-divider)");
    expect(selectedFeed.querySelector('img[src*="google.com/s2/favicons?domain=example.com"]')).toHaveClass(
      "h-6",
      "w-6",
    );
    expect(secondaryFeed).toHaveAccessibleName(/Fresh Feed/);
    expect(secondaryFeed).toHaveAccessibleName(/未読 3件/);
    expect(secondaryFeed).toHaveAttribute("aria-pressed", "false");
    expect(secondaryFeed).not.toHaveClass("bg-card/75");
    const secondaryFaviconSurface = getRequiredHTMLElement(
      secondaryFeed.querySelector("span.rounded-md"),
      "secondary favicon surface",
    );
    expect(secondaryFaviconSurface.style.backgroundColor).toBe("var(--subscriptions-list-favicon-surface-muted)");
    expect(secondaryFaviconSurface.style.borderColor).toBe("var(--subscriptions-list-divider)");
    expect(selectedFeed.querySelector('img[src*="google.com/s2/favicons?domain=example.com"]')).toBeTruthy();
  });

  it("places the single filter rail in the list pane instead of workspace navigation", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const group = await screen.findByRole("group", { name: "購読の絞り込み" });
    const overview = await screen.findByRole("navigation", { name: "フィードタグ別" });
    const rail = getRequiredHTMLElement(screen.getByTestId("subscriptions-filter-rail"), "filter rail");
    const tagRail = getRequiredHTMLElement(screen.getByTestId("subscriptions-tag-overview-rail"), "tag overview rail");
    const listPane = getRequiredHTMLElement(
      screen.getByRole("heading", { name: "全購読" }).closest("section"),
      "list pane",
    );
    expect(listPane).toContainElement(rail);
    expect(rail).toHaveClass("flex-col", "min-w-0", "max-w-full");
    expect(rail).toContainElement(group);
    expect(rail).toContainElement(tagRail);
    expect(tagRail).toHaveClass("overflow-x-auto");
    expect(tagRail).toContainElement(overview);
    expect(overview).toHaveClass("flex-nowrap", "shrink-0");
    expect(group).toHaveClass("flex-wrap", "min-w-0", "max-w-full");
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /見直し候補/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /参照エラー/ })).not.toBeInTheDocument();
  });

  it("places the panes directly in the workspace with a thin divider and no inner frame", async () => {
    const { container } = render(<SubscriptionsIndexPage />, {
      wrapper: createWrapper(),
    });

    const shell = await screen.findByTestId("subscriptions-workspace-shell");
    expect(shell).toHaveClass("min-h-0");
    expect(shell).toHaveClass("flex-1");
    expect(shell).toHaveClass("overflow-hidden");
    expect(shell).toHaveClass("lg:grid");
    expect(shell).toHaveClass("lg:grid-cols-[minmax(0,1fr)_480px]");
    expect(shell).not.toHaveClass("rounded-md");
    expect(shell).not.toHaveClass("border");
    expect(shell.style.boxShadow).toBe("");

    const leftPaneSection = within(shell).getByRole("heading", { name: "全購読" }).closest("section");
    if (!leftPaneSection) {
      throw new Error("left pane section not found");
    }
    expect(leftPaneSection).not.toHaveClass("rounded-md");
    expect(leftPaneSection).toHaveClass("min-h-0", "min-w-0");

    const leftPaneScrollRegion = leftPaneSection.querySelector('[data-testid="subscriptions-list-scroll-region"]');
    expect(leftPaneScrollRegion).toBeTruthy();
    expect(leftPaneScrollRegion).toHaveClass("min-h-24");
    expect(leftPaneScrollRegion).toHaveClass("flex-1");
    expect(leftPaneScrollRegion).toHaveClass("overflow-y-auto");

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    expect(detailPane).not.toHaveClass("rounded-md");
    expect(detailPane).toHaveClass("lg:border-l");

    const detailScrollRegion = detailPane.querySelector(".motion-content-swap");
    expect(detailScrollRegion).toBeTruthy();
    expect(detailScrollRegion).not.toHaveClass("pr-2");

    expect(container.querySelector("[data-browser-overlay-root]")).toBeNull();
  });

  it("exposes folder rows as drop targets in the subscriptions tree", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const firstGroupButton = await screen.findByTestId("subscriptions-folder-row-folder-1");
    const secondGroupButton = screen.getByTestId("subscriptions-folder-row-folder-2");

    expect(firstGroupButton).toHaveAttribute("data-folder-drop-target", "true");
    expect(secondGroupButton).toHaveAttribute("data-folder-drop-target", "true");
    expect(firstGroupButton).toHaveAccessibleName(/Work/);
    expect(secondGroupButton).toHaveAccessibleName(/Work/);
    expect(firstGroupButton).toHaveAttribute("aria-expanded", "true");
    expect(secondGroupButton).toHaveAttribute("aria-expanded", "true");
    expect(within(firstGroupButton).getByText("1")).toHaveClass("text-foreground-soft");
    expect(firstGroupButton).toHaveClass("motion-disclosure-trigger");
    expect(firstGroupButton.className).toMatch(/rounded-(md|lg|xl)/);
    expect(secondGroupButton.className).toMatch(/rounded-(md|lg|xl)/);
    expect(firstGroupButton).toHaveClass("border", "border-transparent");
    expect(screen.getByTestId("subscriptions-folder-rows-folder-1")).toHaveClass("pl-9");
    expect(screen.getByRole("button", { name: /Example Feed/ })).toHaveClass("motion-list-item-enter");
  });

  it("collapses and re-expands a single group while keeping the current detail selection", async () => {
    const user = userEvent.setup();

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const firstGroupButton = await screen.findByTestId("subscriptions-folder-row-folder-1");
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    const firstGroupPanel = document.getElementById("subscriptions-group-panel-subscription-list:1-folder:folder-1");

    expect(screen.getByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Fresh Feed/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Loose Feed/ })).toBeInTheDocument();
    expect(await within(detailPane).findByRole("heading", { name: "Example Feed" })).toBeInTheDocument();
    expect(firstGroupPanel).toHaveAttribute("aria-hidden", "false");
    expect(firstGroupPanel).toHaveClass("motion-disclosure-panel");

    await user.click(firstGroupButton);

    expect(firstGroupButton).toHaveAttribute("aria-expanded", "false");
    expect(firstGroupButton).toHaveClass("text-foreground-soft");
    expect(firstGroupButton).not.toHaveClass("shadow-[var(--subscriptions-list-group-collapsed-shadow)]");
    expect(firstGroupPanel).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button", { name: /Example Feed/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Fresh Feed/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Loose Feed/ })).toBeInTheDocument();
    expect(within(detailPane).getByRole("heading", { name: "Example Feed" })).toBeInTheDocument();
    expect(within(firstGroupButton).getByText("1")).toBeInTheDocument();

    await user.click(firstGroupButton);

    expect(firstGroupButton).toHaveAttribute("aria-expanded", "true");
    expect(firstGroupPanel).toHaveAttribute("aria-hidden", "false");
    expect(screen.getByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
  });

  it("shows selected feed details without embedding row-level destructive actions", async () => {
    const user = userEvent.setup();

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    expect(detailPane).toHaveAttribute(
      "style",
      expect.stringContaining("background-color: var(--subscriptions-detail-surface)"),
    );
    expect(screen.getByRole("region", { name: "購読の詳細" })).toBe(detailPane);
    expect(within(detailPane).getByRole("link", { name: "Example Feed" })).toHaveAttribute(
      "href",
      "https://example.com",
    );
    expect(within(detailPane).getByText("Work")).toBeInTheDocument();
    expect(within(detailPane).queryByRole("link", { name: "フィードのURL" })).toBeNull();
    expect(within(detailPane).getByText("記事の表示")).toBeInTheDocument();
    expect(within(detailPane).getByText("既定の表示")).toBeInTheDocument();
    expect(within(detailPane).getByRole("button", { name: "サイトURLの全文を表示" })).toBeInTheDocument();
    expect(within(detailPane).getByRole("button", { name: "フィードURLをコピー" })).toBeInTheDocument();
    expect(detailPane.querySelector('img[src*="google.com/s2/favicons?domain=example.com"]')).toBeTruthy();
    expect(detailPane.querySelector('img[src*="google.com/s2/favicons?domain=example.com"]')).toHaveClass("h-7", "w-7");
    const articleLink = within(detailPane).getByRole("link", {
      name: "Old article",
    });
    expect(articleLink).toHaveAttribute("href", "https://example.com/old/1");
    expect(articleLink).toHaveClass("cursor-pointer");
    expect(within(detailPane).queryByRole("button", { name: "購読の整理" })).toBeNull();

    const detailScrollRegion = within(detailPane).getByTestId("subscriptions-detail-scroll-region");
    expect(detailScrollRegion).not.toHaveClass("pr-2");
    expect(detailScrollRegion).toHaveClass("min-h-0");
    expect(detailScrollRegion).toHaveClass("flex-1");
    expect(detailScrollRegion).toHaveClass("overflow-y-auto");
  });

  it("changes the folder from the detail pane folder menu", async () => {
    const user = userEvent.setup();

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    const folderButton = await within(detailPane).findByRole("button", { name: "フォルダ: Work" });
    await user.click(folderButton);

    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual(["フォルダなし", "Work (folder-1)", "Work (folder-2)"]);
    expect(items[1]).toHaveAttribute("aria-checked", "true");

    await user.click(items[2]);
    await waitFor(() => {
      expect(updateFeedFolderCalls).toContainEqual({ feedId: "feed-1", folderId: "folder-2" });
    });
    await waitFor(() => {
      expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
    });
  });

  it("filters the list in place from the filter bar and restores all subscriptions", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await screen.findByRole("button", { name: /Example Feed/ });
    expect(screen.getByRole("button", { name: /Fresh Feed/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Loose Feed/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "まとめて処理" })).toBeNull();
    expect(screen.queryByRole("button", { name: /参照エラー/ })).toBeNull();

    const group = screen.getByRole("group", { name: "購読の絞り込み" });
    expect(within(group).getByRole("button", { name: "総購読数3" })).toHaveAttribute("aria-pressed", "true");
    expect(within(group).getByRole("button", { name: "90日以上未更新1" })).toHaveAttribute("aria-pressed", "false");

    await user.click(within(group).getByRole("button", { name: "90日以上未更新1" }));

    expect(within(group).getByRole("button", { name: "90日以上未更新1" })).toHaveAttribute("aria-pressed", "true");
    expect(within(group).getByRole("button", { name: "総購読数3" })).toHaveAttribute("aria-pressed", "false");
    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-1",
    });
    expect(screen.getByRole("heading", { name: "90日以上未更新" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Fresh Feed/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Loose Feed/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /総購読数/ }));

    expect(await screen.findByRole("heading", { name: "全購読" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Fresh Feed/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Loose Feed/ })).toBeInTheDocument();
  });

  it("shows decision actions only for flagged subscriptions", async () => {
    const user = userEvent.setup();

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const detailPane = await screen.findByTestId("subscriptions-detail-pane");
    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));

    const actionRail = await within(detailPane).findByTestId("subscriptions-detail-action-rail");
    expect(actionRail).toBeVisible();
    const keepButton = within(detailPane).getByRole("button", {
      name: /^(見直し対象外にする|decision_keep)$/,
    });
    const deleteButton = within(detailPane).getByRole("button", {
      name: /^(購読解除|unsubscribe_action)$/,
    });
    expect(keepButton).toBeVisible();
    expect(deleteButton).toBeVisible();
    expect(keepButton.querySelector("svg")).toHaveClass("size-3.5");
    expect(deleteButton.querySelector("svg")).toHaveClass("size-3.5");

    await user.click(keepButton);
    expect(useUiStore.getState().toastMessage?.message).toMatch(
      /^(Example Feed を見直し対象外にしました|decision_kept)$/,
    );
    await user.click(deleteButton);
    const unsubscribeDialog = await screen.findByRole("dialog");
    expect(unsubscribeDialog).toBeInTheDocument();
    expect(within(unsubscribeDialog).getByText("Example Feed")).toBeInTheDocument();
    await user.click(
      within(unsubscribeDialog).getByRole("button", {
        name: /^(キャンセル|cancel)$/,
      }),
    );

    await user.click(screen.getByRole("button", { name: /Fresh Feed/ }));

    expect(within(detailPane).getByTestId("subscriptions-detail-action-rail")).toBeInTheDocument();
    expect(within(detailPane).queryByRole("button", { name: /^(見直し対象外にする|decision_keep)$/ })).toBeNull();
    await user.click(within(detailPane).getByRole("button", { name: /^(編集|edit)$/ }));
    const editDialog = await screen.findByRole("dialog", {
      name: /^(フィードを編集|edit_feed)$/,
    });
    expect(within(editDialog).getByDisplayValue("Fresh Feed")).toBeInTheDocument();
    await user.click(within(editDialog).getByRole("button", { name: /^(キャンセル|cancel)$/ }));
    expect(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ })).toBeInTheDocument();
  });

  it("lists a long-subscribed feed with no articles under the stale filter without a day count", async () => {
    const user = userEvent.setup();
    feedRows.push({
      id: "feed-silent",
      account_id: "acc-1",
      folder_id: null,
      remote_id: null,
      title: "Silent Feed",
      url: "https://example.com/silent.xml",
      site_url: "https://example.com/silent",
      icon_url: null,
      unread_count: 0,
      reader_mode: "inherit",
      web_preview_mode: "inherit",
      created_at: new Date(Date.now() - 120 * 86_400_000).toISOString(),
    });
    extraFeedSummaries = [
      {
        feed_id: "feed-silent",
        latest_article_at: null,
        last_seen_article_at: null,
        last_seen_article_probe_completed: false,
        starred_count: 0,
        recent_article_count: 0,
      },
    ];

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const group = await screen.findByRole("group", { name: "購読の絞り込み" });
    await user.click(await within(group).findByRole("button", { name: "90日以上未更新2" }));
    await user.click(await screen.findByRole("button", { name: /Silent Feed/ }));

    const detailPane = await screen.findByTestId("subscriptions-detail-pane");
    expect(within(detailPane).getAllByText("記事なし").length).toBeGreaterThan(0);
    expect(detailPane).toHaveTextContent("登録から90日以上たっていますが、記事を1件も取得できていません");
    expect(detailPane.textContent).not.toMatch(/(?<![0-9])0日/);
  });

  it("shows the review exclusion in the list and detail pane and lets the detail pane remove it", async () => {
    const user = userEvent.setup();
    useSubscriptionReviewStore.getState().keep("acc-1", "feed-2");

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    const actionRail = await within(detailPane).findByTestId("subscriptions-detail-action-rail");
    const keepButton = within(actionRail).getByRole("button", { name: "見直し対象外にする" });
    await user.click(keepButton);

    expect(within(detailPane).getByTestId("subscriptions-detail-action-rail")).toBe(actionRail);
    const unkeepButton = within(actionRail).getByRole("button", { name: "見直し対象外を解除" });
    expect(unkeepButton).toBe(keepButton);
    expect(unkeepButton).toHaveFocus();
    expect(unkeepButton.className).not.toContain("state-success");
    expect(within(detailPane).getByRole("button", { name: "編集" })).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /Example Feed/ })).getByText("見直し対象外")).toBeInTheDocument();

    useUiStore.getState().clearToast();
    await user.click(unkeepButton);

    expect(within(detailPane).getByTestId("subscriptions-detail-action-rail")).toBe(actionRail);
    expect(within(actionRail).getByRole("button", { name: "見直し対象外にする" })).toBe(keepButton);
    expect(within(detailPane).getByRole("button", { name: "編集" })).toBeInTheDocument();
    expect(keepButton.className).toContain("state-success");
    expect(within(screen.getByRole("button", { name: /Example Feed/ })).queryByText("見直し対象外")).toBeNull();
    expect(useUiStore.getState().toastMessage).toBeNull();

    await user.click(screen.getByRole("button", { name: /Fresh Feed/ }));
    const freshRail = within(detailPane).getByTestId("subscriptions-detail-action-rail");
    expect(within(freshRail).getByRole("button", { name: "見直し対象外を解除" })).toBeInTheDocument();
    const freshEditButton = within(detailPane).getByRole("button", { name: "編集" });

    await user.click(within(freshRail).getByRole("button", { name: "見直し対象外を解除" }));
    expect(within(freshRail).queryByRole("button", { name: "見直し対象外を解除" })).toBeNull();
    expect(within(detailPane).getByRole("button", { name: "編集" })).toBe(freshEditButton);
    expect(freshEditButton).toHaveFocus();
  });

  it("removes kept feeds from the active stale filter and clears the detail pane", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /90日以上未更新/ }));
    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: "見直し対象外にする" }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Example Feed/ })).not.toBeInTheDocument();
    });
    expect(screen.getByText("「90日以上未更新」に一致する購読はありません")).toBeInTheDocument();
    expect(within(detailPane).getByText("購読を選ぶと詳細が表示されます。")).toBeInTheDocument();
  });

  it("hands focus to the repaired row's decision button after a decision removes the selected stale row", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    feedRows = [
      {
        id: "feed-1",
        account_id: "acc-1",
        folder_id: null,
        remote_id: null,
        title: "Stale One",
        url: "https://example.com/stale-one.xml",
        site_url: "https://example.com/stale-one",
        icon_url: null,
        unread_count: 0,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
      {
        id: "feed-3",
        account_id: "acc-1",
        folder_id: null,
        remote_id: null,
        title: "Stale Two",
        url: "https://example.com/stale-two.xml",
        site_url: "https://example.com/stale-two",
        icon_url: null,
        unread_count: 0,
        reader_mode: "inherit",
        web_preview_mode: "inherit",
        created_at: null,
      },
    ];
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "list_folders") return [];
      if (cmd === "list_account_articles") {
        return [
          {
            id: "art-1",
            feed_id: "feed-1",
            title: "Old article one",
            content_sanitized: "<p>old</p>",
            summary: null,
            url: "https://example.com/stale-one/1",
            author: null,
            published_at: "2024-01-01T10:00:00Z",
            thumbnail: null,
            is_read: true,
            is_starred: false,
          },
          {
            id: "art-3",
            feed_id: "feed-3",
            title: "Old article two",
            content_sanitized: "<p>old</p>",
            summary: null,
            url: "https://example.com/stale-two/1",
            author: null,
            published_at: "2024-06-01T10:00:00Z",
            thumbnail: null,
            is_read: true,
            is_starred: false,
          },
        ];
      }
      if (cmd === "list_feed_article_summaries") {
        return [
          {
            feed_id: "feed-1",
            latest_article_at: "2024-01-01T10:00:00Z",
            last_seen_article_at: null,
            last_seen_article_probe_completed: false,
            starred_count: 0,
            recent_article_count: 0,
          },
          {
            feed_id: "feed-3",
            latest_article_at: "2024-06-01T10:00:00Z",
            last_seen_article_at: null,
            last_seen_article_probe_completed: false,
            starred_count: 0,
            recent_article_count: 0,
          },
        ];
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /90日以上未更新/ }));

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    expect(await within(detailPane).findByText("Stale One")).toBeInTheDocument();
    const keepButton = within(detailPane).getByRole("button", { name: "見直し対象外にする" });
    keepButton.focus();
    expect(keepButton).toHaveFocus();

    await user.click(keepButton);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Stale One/ })).not.toBeInTheDocument();
    });
    expect(within(detailPane).getByText("Stale Two")).toBeInTheDocument();
    expect(within(detailPane).getByRole("button", { name: "見直し対象外にする" })).toHaveFocus();
  });

  it("shows scoped no-error copy after retry clears the last failure while its filter stays active", async () => {
    const user = userEvent.setup();
    let statusReads = 0;
    setupTauriMocks((cmd) => {
      if (cmd === "list_feeds") return feedRows;
      if (cmd === "get_local_feed_sync_statuses") {
        statusReads += 1;
        return feedRows.map((feed, index) => ({
          feed_id: feed.id,
          last_attempt_at: index === 0 ? "2026-04-04T12:00:00Z" : null,
          last_success_at: null,
          error_kind: statusReads === 1 && index === 0 ? "network" : null,
          error_count: statusReads === 1 && index === 0 ? 1 : 0,
          diagnostic_id: statusReads === 1 && index === 0 ? "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1" : null,
        }));
      }
      if (cmd === "trigger_sync_feed") {
        return { synced: true, total: 1, succeeded: 1, failed: [], warnings: [] };
      }
      return undefined;
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /^取得エラー/ }));
    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    const fetchErrorDetail = await screen.findByTestId("subscriptions-fetch-error-detail");
    await user.click(within(fetchErrorDetail).getByRole("button", { name: "再取得" }));

    expect(await screen.findByText("取得エラーのある購読はありません")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取得エラー0" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /^総購読数/ }));

    expect(screen.queryByRole("button", { name: /^取得エラー/ })).not.toBeInTheDocument();
  });

  it("restores a returned stale filter, collapsed group state, and list scroll position", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const availableFeeds = feedRows;
    feedRows = [];
    const { queryClient, wrapper } = createQueryWrapper();
    useUiStore.setState({
      ...useUiStore.getState(),
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-1",
          activeSummaryFilter: "stale",
          selectedFeedId: "feed-1",
          expandedGroups: {
            "group:subscription-list:1-folder:folder-1": false,
            "group:subscription-list:1-folder:folder-2": true,
            "group:subscription-list:0-sentinel:no-folder": true,
          },
          listScrollTop: {
            scrollTop: 18,
            layoutGeneration: "feed-1",
            viewportHeight: window.innerHeight,
          },
        },
      },
    });

    render(<SubscriptionsIndexPage />, { wrapper });

    expect(await screen.findByText("「90日以上未更新」に一致する購読はありません")).toBeInTheDocument();
    feedRows = availableFeeds;
    await queryClient.invalidateQueries({ queryKey: queryKeys.feeds.byAccount("acc-1") });

    const firstGroupButton = await screen.findByTestId("subscriptions-folder-row-folder-1");
    const firstGroupPanel = document.getElementById("subscriptions-group-panel-subscription-list:1-folder:folder-1");
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    const workspaceShell = screen.getByTestId("subscriptions-workspace-shell");
    const listPane = workspaceShell.querySelector("section");
    const listScrollRegion = listPane?.querySelector('[data-testid="subscriptions-list-scroll-region"]');

    expect(firstGroupButton).toHaveAttribute("aria-expanded", "false");
    expect(firstGroupPanel).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button", { name: /Example Feed/ })).not.toBeInTheDocument();
    expect(within(detailPane).getByRole("heading", { name: "Example Feed" })).toBeInTheDocument();
    expect(listScrollRegion).toHaveProperty("scrollTop", 18);
  });

  it("lands on the requested feed from a feed navigation request", async () => {
    useUiStore.setState({
      ...useUiStore.getState(),
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-1",
          activeSummaryFilter: "all",
          selectedFeedId: "feed-1",
          expandedGroups: {
            "group:subscription-list:1-folder:folder-2": false,
          },
          listScrollTop: {
            scrollTop: 0,
            layoutGeneration: "feed-1\nfeed-2\nfeed-3",
            viewportHeight: window.innerHeight,
          },
          searchQuery: "",
        },
        navigationRequest: { accountId: "acc-1", summaryFilter: "all", feedId: "feed-2" },
      },
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    expect(await within(detailPane).findByRole("heading", { name: "Fresh Feed" })).toBeInTheDocument();
    expect(await screen.findByTestId("subscriptions-folder-row-folder-2")).toHaveAttribute("aria-expanded", "true");
    expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toBeUndefined();
  });

  it("keeps detail focus when narrowing after a wide deep-link request", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
    try {
      useUiStore.setState({
        ...useUiStore.getState(),
        subscriptionsWorkspace: {
          kind: "index",
          accountId: "acc-1",
          returnState: {
            accountId: "acc-1",
            activeSummaryFilter: "all",
            selectedFeedId: "feed-1",
            expandedGroups: {},
            listScrollTop: {
              scrollTop: 0,
              layoutGeneration: "feed-1\nfeed-2\nfeed-3",
              viewportHeight: window.innerHeight,
            },
            searchQuery: "",
          },
          navigationRequest: { accountId: "acc-1", summaryFilter: "all", feedId: "feed-2" },
        },
      });

      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      expect(await within(detailPane).findByRole("heading", { name: "Fresh Feed" })).toBeInTheDocument();
      await act(async () => {});
      const editButton = within(detailPane).getByRole("button", { name: "編集" });
      editButton.focus();
      expect(editButton).toHaveFocus();

      Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });

      expect(detailPane).not.toHaveAttribute("hidden");
      expect(editButton).toHaveFocus();
      expect(within(detailPane).getByRole("heading", { name: "Fresh Feed" })).not.toHaveFocus();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("focuses the deep-link heading after pending search recovery mounts the row", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      useUiStore.setState({
        ...useUiStore.getState(),
        subscriptionsWorkspace: {
          kind: "index",
          accountId: "acc-1",
          returnState: {
            accountId: "acc-1",
            activeSummaryFilter: "all",
            selectedFeedId: "feed-2",
            expandedGroups: {},
            listScrollTop: {
              scrollTop: 0,
              layoutGeneration: "feed-1\nfeed-2\nfeed-3",
              viewportHeight: window.innerHeight,
            },
            searchQuery: "no-match-query",
          },
          navigationRequest: { accountId: "acc-1", summaryFilter: "all", feedId: "feed-2" },
        },
      });

      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      const heading = await within(detailPane).findByRole("heading", { name: "Fresh Feed" });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(screen.getByRole("searchbox", { name: "購読を検索", hidden: true })).toHaveValue("");
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("keeps the latest list scroll position when resizing to narrow with focus in the detail", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
      await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));
      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      const heading = within(detailPane).getByRole("heading", { name: "Fresh Feed" });
      heading.focus();
      const listPane = getRequiredHTMLElement(
        screen.getByTestId("subscriptions-list-scroll-region").closest("section"),
        "list pane",
      );
      const scrollRegion = within(listPane).getByTestId("subscriptions-list-scroll-region");
      scrollRegion.scrollTop = 140;
      fireEvent.scroll(scrollRegion);

      Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(listPane).toHaveAttribute("hidden");
      expect(detailPane).not.toHaveAttribute("hidden");

      scrollRegion.scrollTop = 0;
      await vi.advanceTimersByTimeAsync(200);

      await user.click(within(detailPane).getByRole("button", { name: "一覧へ戻る" }));
      expect(listPane).not.toHaveAttribute("hidden");
      expect(scrollRegion.scrollTop).toBe(140);
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
      vi.useRealTimers();
    }
  });

  it("drops the restored list scroll when the window is resized after mount", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const originalInnerHeight = window.innerHeight;
    useUiStore.setState({
      ...useUiStore.getState(),
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-1",
          activeSummaryFilter: "stale",
          selectedFeedId: "feed-1",
          expandedGroups: {
            "group:subscription-list:1-folder:folder-1": false,
            "group:subscription-list:1-folder:folder-2": true,
            "group:subscription-list:0-sentinel:no-folder": true,
          },
          listScrollTop: {
            scrollTop: 18,
            layoutGeneration: "feed-1",
            viewportHeight: window.innerHeight,
          },
        },
      },
    });

    try {
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      await screen.findByTestId("subscriptions-folder-row-folder-1");
      const listScrollRegion = document.querySelector('[data-testid="subscriptions-list-scroll-region"]');
      expect(listScrollRegion).toHaveProperty("scrollTop", 18);

      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight + 200,
      });
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });

      await waitFor(() => {
        expect(listScrollRegion).toHaveProperty("scrollTop", 0);
      });
    } finally {
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight,
      });
    }
  });

  it("adopts a viewport change that lands while the resize listener is being attached", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const originalInnerHeight = window.innerHeight;
    useUiStore.setState({
      ...useUiStore.getState(),
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-1",
          activeSummaryFilter: "stale",
          selectedFeedId: "feed-1",
          expandedGroups: {
            "group:subscription-list:1-folder:folder-1": false,
            "group:subscription-list:1-folder:folder-2": true,
            "group:subscription-list:0-sentinel:no-folder": true,
          },
          listScrollTop: {
            scrollTop: 18,
            layoutGeneration: "feed-1",
            viewportHeight: originalInnerHeight,
          },
        },
      },
    });
    const addEventListener = vi.spyOn(window, "addEventListener").mockImplementation((type) => {
      if (type === "resize") {
        Object.defineProperty(window, "innerHeight", {
          configurable: true,
          value: originalInnerHeight + 200,
        });
      }
    });

    try {
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      await screen.findByTestId("subscriptions-folder-row-folder-1");
      const listScrollRegion = document.querySelector('[data-testid="subscriptions-list-scroll-region"]');

      await waitFor(() => {
        expect(listScrollRegion).toHaveProperty("scrollTop", 0);
      });
    } finally {
      addEventListener.mockRestore();
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight,
      });
    }
  });

  it("hides feeds already marked to keep when restoring the stale filter", async () => {
    useUiStore.setState({
      ...useUiStore.getState(),
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-1",
          activeSummaryFilter: "stale",
          selectedFeedId: "feed-1",
          expandedGroups: {
            "group:subscription-list:1-folder:folder-1": true,
            "group:subscription-list:1-folder:folder-2": true,
            "group:subscription-list:0-sentinel:no-folder": true,
          },
          listScrollTop: {
            scrollTop: 0,
            layoutGeneration: "",
            viewportHeight: window.innerHeight,
          },
        },
      },
    });
    useSubscriptionReviewStore.getState().keep("acc-1", "feed-1");

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByText("「90日以上未更新」に一致する購読はありません")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Example Feed/ })).not.toBeInTheDocument();
    expect(screen.getByText("購読を選ぶと詳細が表示されます。")).toBeInTheDocument();
  });

  it("ignores a return state from a different account", async () => {
    useUiStore.setState({
      ...useUiStore.getState(),
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-2",
          activeSummaryFilter: "stale",
          selectedFeedId: "feed-1",
          expandedGroups: {},
          listScrollTop: {
            scrollTop: 24,
            layoutGeneration: "feed-1",
            viewportHeight: window.innerHeight,
          },
        },
      },
    });
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "全購読" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    const workspaceShell = screen.getByTestId("subscriptions-workspace-shell");
    const listPane = workspaceShell.querySelector("section");
    const listScrollRegion = listPane?.querySelector('[data-testid="subscriptions-list-scroll-region"]');
    expect(listScrollRegion).toHaveProperty("scrollTop", 0);
  });

  it("refreshes review candidate dates while the page stays mounted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            {
              id: "feed-boundary",
              account_id: "acc-1",
              folder_id: null,
              remote_id: null,
              title: "Boundary Feed",
              url: "https://example.com/boundary.xml",
              site_url: "https://example.com/boundary",
              icon_url: null,
              unread_count: 1,
              reader_mode: "inherit",
              web_preview_mode: "inherit",
              created_at: null,
            },
          ];
        case "list_folders":
          return [];
        case "list_account_articles":
          return [];
        case "list_feed_article_summaries":
          return [
            {
              feed_id: "feed-boundary",
              latest_article_at: "2026-01-01T00:00:00Z",
              last_seen_article_at: null,
              last_seen_article_probe_completed: false,
              starred_count: 1,
              recent_article_count: 0,
            },
          ];
        case "get_feed_integrity_report":
          return { orphaned_article_count: 0, orphaned_feeds: [] };
        case "list_tags":
          return [];
        case "get_tag_article_counts":
          return {};
        case "delete_feed":
          deleteFeedCalls.push(String(args.feedId));
          return null;
        default:
          return undefined;
      }
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /90日以上未更新/ }));
    expect(await screen.findByText("「90日以上未更新」に一致する購読はありません")).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);

    expect(await screen.findByRole("button", { name: /Boundary Feed/ })).toBeInTheDocument();
  });

  it("refreshes stale review labels on visibility return and cleans up the review clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const clearIntervalSpy = vi.spyOn(window, "clearInterval");
    const removeEventListenerSpy = vi.spyOn(document, "removeEventListener");
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [
            {
              id: "feed-boundary",
              account_id: "acc-1",
              folder_id: null,
              remote_id: null,
              title: "Boundary Feed",
              url: "https://example.com/boundary.xml",
              site_url: "https://example.com/boundary",
              icon_url: null,
              unread_count: 1,
              reader_mode: "inherit",
              web_preview_mode: "inherit",
              created_at: null,
            },
          ];
        case "list_folders":
          return [];
        case "list_account_articles":
          return [];
        case "list_feed_article_summaries":
          return [
            {
              feed_id: "feed-boundary",
              latest_article_at: "2026-01-01T00:00:00Z",
              last_seen_article_at: null,
              last_seen_article_probe_completed: false,
              starred_count: 1,
              recent_article_count: 0,
            },
          ];
        case "get_feed_integrity_report":
          return { orphaned_article_count: 0, orphaned_feeds: [] };
        case "list_tags":
          return [];
        case "get_tag_article_counts":
          return {};
        case "delete_feed":
          deleteFeedCalls.push(String(args.feedId));
          return null;
        default:
          return undefined;
      }
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    const { unmount } = render(<SubscriptionsIndexPage />, {
      wrapper: createWrapper(),
    });

    await user.click(await screen.findByRole("button", { name: /90日以上未更新/ }));
    expect(await screen.findByText("「90日以上未更新」に一致する購読はありません")).toBeInTheDocument();

    vi.setSystemTime(new Date("2026-04-01T00:00:00Z"));
    setDocumentVisibilityState("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.queryByRole("button", { name: /Boundary Feed/ })).not.toBeInTheDocument();

    setDocumentVisibilityState("visible");
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByRole("button", { name: /Boundary Feed/ })).toBeInTheDocument();

    const clearIntervalCallCountBeforeUnmount = clearIntervalSpy.mock.calls.length;
    unmount();

    expect(clearIntervalSpy).toHaveBeenCalledTimes(clearIntervalCallCountBeforeUnmount + 1);
    expect(removeEventListenerSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    clearIntervalSpy.mockRestore();
    removeEventListenerSpy.mockRestore();
  });

  it("keeps the empty detail surface on the rounded-md baseline", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const emptyDetail = await screen.findByText("購読を選ぶと詳細が表示されます。");
    expect(emptyDetail.className).toMatch(/rounded-(md|lg|xl)/);
    expect(emptyDetail).toHaveClass("bg-[var(--workspace-low-wire-group-surface)]");
    expect(emptyDetail).toHaveClass("text-foreground-soft");
  });

  it("renders the empty detail surface with the rounded-md baseline when no feeds exist", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [];
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: args.accountId,
              name: "Work",
              sort_order: 0,
            },
            {
              id: "folder-2",
              account_id: args.accountId,
              name: "Work",
              sort_order: 1,
            },
          ];
        case "list_account_articles":
          return [];
        case "list_feed_article_summaries":
          return [];
        case "get_feed_integrity_report":
          return {
            orphaned_article_count: 0,
            orphaned_feeds: [],
          };
        case "list_tags":
          return [];
        case "get_tag_article_counts":
          return {};
        default:
          return undefined;
      }
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const detailPane = await screen.findByTestId("subscriptions-detail-pane");
    const emptySurface = within(detailPane).getByText("購読を選ぶと詳細が表示されます。");

    expect(emptySurface.className).toMatch(/rounded-(md|lg|xl)/);
    expect(emptySurface).toHaveClass("border-dashed");
    expect(emptySurface).toHaveClass("bg-[var(--workspace-low-wire-group-surface)]");
    expect(emptySurface).toHaveClass("text-foreground-soft");
  });

  it("renders the empty subscription list with supportive copy tone when no feeds exist", async () => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_feeds":
          return [];
        case "list_folders":
          return [
            {
              id: "folder-1",
              account_id: args.accountId,
              name: "Work",
              sort_order: 0,
            },
            {
              id: "folder-2",
              account_id: args.accountId,
              name: "Work",
              sort_order: 1,
            },
          ];
        case "list_account_articles":
          return [];
        case "list_feed_article_summaries":
          return [];
        case "get_feed_integrity_report":
          return {
            orphaned_article_count: 0,
            orphaned_feeds: [],
          };
        case "list_tags":
          return [];
        case "get_tag_article_counts":
          return {};
        default:
          return undefined;
      }
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const inventoryHeading = await screen.findByRole("heading", {
      name: "全購読",
    });
    const listPane = inventoryHeading.closest("section");

    if (!listPane) {
      throw new Error("subscriptions list pane not found");
    }

    expect(await within(listPane).findByText("一致する購読はありません。")).toHaveClass("text-foreground-soft");
  });

  it("does not render the removed integrity-error entry", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await screen.findByRole("button", { name: /総購読数/ });

    expect(screen.queryByRole("button", { name: /参照エラー/ })).toBeNull();
    expect(screen.queryByText("参照エラーは一覧対象外です。まとめて処理から確認できます。")).toBeNull();
  });

  it("restores the subscriptions workspace after closing and reopening from the header", async () => {
    const { unmount } = render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
    await screen.findByRole("button", { name: /Example Feed/ });
    const scrollRegion = screen.getByTestId("subscriptions-list-scroll-region");
    scrollRegion.scrollTop = 73;

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));

    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
    unmount();
    act(() => useUiStore.getState().openSubscriptionsIndex());
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
    const reopenedScrollRegion = await screen.findByTestId("subscriptions-list-scroll-region");
    await waitFor(() => expect(reopenedScrollRegion.scrollTop).toBe(73));
  });

  it("keeps the filter, search, selection, and collapsed group across a layout-mode rebuild", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await screen.findByRole("button", { name: /Example Feed/ });
    const filterGroup = screen.getByRole("group", { name: "購読の絞り込み" });
    await user.click(within(filterGroup).getByRole("button", { name: "90日以上未更新1" }));
    await user.type(screen.getByRole("searchbox"), "Example");
    const groupButton = screen.getByTestId("subscriptions-folder-row-folder-1");
    await user.click(groupButton);
    expect(groupButton).toHaveAttribute("aria-expanded", "false");

    act(() => useUiStore.getState().setLayoutMode("compact"));

    expect(useUiStore.getState().subscriptionsWorkspace?.returnState).toMatchObject({
      accountId: "acc-1",
      activeSummaryFilter: "stale",
      searchQuery: "Example",
      selectedFeedId: "feed-1",
      expandedGroups: { "group:subscription-list:1-folder:folder-1": false },
    });

    unmount();
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole("searchbox")).toHaveValue("Example");
    const rebuiltFilterGroup = screen.getByRole("group", { name: "購読の絞り込み" });
    expect(await within(rebuiltFilterGroup).findByRole("button", { name: "90日以上未更新1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await screen.findByTestId("subscriptions-folder-row-folder-1")).toHaveAttribute("aria-expanded", "false");
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    expect(await within(detailPane).findByRole("heading", { name: "Example Feed" })).toBeInTheDocument();
  });

  it("opens the added feed using the current subscriptions owner after the old index unmounts", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
    await screen.findByRole("searchbox");

    const toast = createAddedFeedToast({
      accountId: "acc-1",
      feedId: "feed-1",
      folderWarning: null,
      fromSubscriptionsWorkspace: true,
      t: i18n.getFixedT("ja", "reader"),
    });
    act(() => useUiStore.getState().showToast(toast));
    unmount();
    act(() => toast.actions?.[0]?.onClick());
    expect(useUiStore.getState().subscriptionsWorkspace?.accountId).toBe("acc-1");
    expect(useUiStore.getState().toastMessage).toBe(toast);

    act(() => {
      useUiStore.getState().setLayoutMode("compact");
      useUiStore.setState({ selectedAccountId: "acc-2" });
    });
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
    await user.type(await screen.findByRole("searchbox"), "Example");

    act(() => toast.actions?.[0]?.onClick());

    expect(useUiStore.getState().subscriptionsIndexReturnStates.get("acc-1")?.searchQuery).toBe("Example");
    expect(useUiStore.getState()).toMatchObject({
      subscriptionsWorkspace: null,
      selectedAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      viewMode: "all",
      toastMessage: null,
    });
  });

  it("opens a fresh subscriptions list for a different account", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.type(await screen.findByRole("searchbox"), "Example");
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    unmount();

    act(() => {
      useUiStore.getState().selectAccount("acc-2");
      useUiStore.getState().openSubscriptionsIndex();
    });
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole("searchbox")).toHaveValue("");
  });

  it("closes with Escape during overscroll and returns focus to the reader pane", async () => {
    const user = userEvent.setup();

    useUiStore.setState({
      ...useUiStore.getState(),
      selectedArticleId: "art-2",
      contentMode: "reader",
      focusedPane: "content",
    });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
    await screen.findByRole("button", { name: /Example Feed/ });
    screen.getByTestId("subscriptions-list-scroll-region").scrollTop = -12;

    await user.keyboard("{Escape}");

    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().focusedPane).toBe("content");
    expect(useUiStore.getState().subscriptionsIndexReturnStates.get("acc-1")).toMatchObject({
      accountId: "acc-1",
      listScrollTop: { scrollTop: 0 },
    });
  });

  it("does not close the subscriptions workspace for an IME commit keydown", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await screen.findByRole("heading", { name: "購読一覧" });
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });

    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-1",
    });
  });

  it("does not close the subscriptions workspace when another modal layer owns Escape", async () => {
    const user = userEvent.setup();

    render(
      <>
        <SubscriptionsIndexPage />
        <div role="dialog" aria-label="Nested modal" />
      </>,
      { wrapper: createWrapper() },
    );

    await screen.findByRole("dialog", { name: "Nested modal" });
    await user.keyboard("{Escape}");

    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-1",
    });
  });

  it("does not close the subscriptions workspace when Escape closes nested edit and delete dialogs", async () => {
    const user = userEvent.setup();

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");

    await user.click(within(detailPane).getByRole("button", { name: /^(編集|edit)$/ }));
    expect(
      await screen.findByRole("dialog", {
        name: /^(フィードを編集|edit_feed)$/,
      }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /^(フィードを編集|edit_feed)$/ })).not.toBeInTheDocument();
    });
    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-1",
    });

    await user.click(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-1",
    });
  });

  it("restores a kept feed to the stale filter from the toast's undo action", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /90日以上未更新/ }));
    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    await user.click(
      within(screen.getByTestId("subscriptions-detail-pane")).getByRole("button", { name: "見直し対象外にする" }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Example Feed/ })).not.toBeInTheDocument();
    });

    await user.click(within(screen.getByTestId("test-toast-host")).getByRole("button", { name: "元に戻す" }));

    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    expect(screen.queryByTestId("test-toast-host")).not.toBeInTheDocument();
  });

  it("undoes a kept feed from a non-primary stacked toast without clearing the primary toast", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /90日以上未更新/ }));
    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
    await user.click(
      within(screen.getByTestId("subscriptions-detail-pane")).getByRole("button", { name: "見直し対象外にする" }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Example Feed/ })).not.toBeInTheDocument();
    });
    const keepToast = useUiStore.getState().toastMessage;
    if (!keepToast) throw new Error("Expected keep toast");
    act(() => useUiStore.getState().showToast("Primary stays"));
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Primary stays" });
    expect(useUiStore.getState().toastStack).toContainEqual(keepToast);
    const undo = keepToast.actions?.find((action) => action.label === "元に戻す");
    if (!undo) throw new Error("Expected undo action");

    act(() => undo.onClick());

    expect(useUiStore.getState().toastMessage).toEqual({ message: "Primary stays" });
    expect(useUiStore.getState().toastStack).toEqual([]);
    expect(await screen.findByRole("button", { name: /Example Feed/ })).toBeInTheDocument();
  });

  it("undoes a kept reset from a non-primary stacked toast without clearing the primary toast", async () => {
    const user = userEvent.setup();
    useSubscriptionReviewStore.setState({ kept: new Map([["acc-1", new Set(["feed-1"])]]) });
    render(
      <ResetKeptDialog
        open
        accountId="acc-1"
        accountName="Local"
        keptCount={1}
        onOpenChange={vi.fn()}
        onReset={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    await user.click(screen.getByRole("button", { name: "見直し対象外をすべて取り消す" }));
    const resetToast = useUiStore.getState().toastMessage;
    if (!resetToast) throw new Error("Expected reset toast");
    act(() => useUiStore.getState().showToast("Primary stays"));
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Primary stays" });
    expect(useUiStore.getState().toastStack).toContainEqual(resetToast);
    const undo = resetToast.actions?.[0];
    if (!undo) throw new Error("Expected undo action");

    act(() => undo.onClick());

    expect(useUiStore.getState().toastMessage).toEqual({ message: "Primary stays" });
    expect(useUiStore.getState().toastStack).toEqual([]);
    expect([...(useSubscriptionReviewStore.getState().kept.get("acc-1") ?? [])]).toEqual(["feed-1"]);
  });

  it("reaches kept feeds hidden by the stale filter and resets every kept decision of the account after confirming", async () => {
    // Base UI keeps a closing dialog mounted until one animation frame after
    // open flips false, so fake the frame clock and let user-event advance it
    // deterministically instead of depending on the real frame schedule.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-03-31T00:00:00Z"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    useSubscriptionReviewStore.setState({ kept: new Map([["acc-1", new Set(["feed-1", "feed-3"])]]) });
    const keptFeedIds = () => [...(useSubscriptionReviewStore.getState().kept.get("acc-1") ?? [])].sort();

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /90日以上未更新/ }));
    const banner = await screen.findByTestId("subscriptions-kept-banner");
    expect(screen.getByText("「90日以上未更新」に一致する購読はありません")).toBeInTheDocument();
    expect(within(banner).getByText("見直し対象外 1件を非表示")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "見直し対象外をすべて取り消す" })).not.toBeInTheDocument();

    await user.click(within(banner).getByRole("button", { name: "表示する" }));
    expect(await screen.findByRole("button", { name: /Example Feed/ })).toHaveTextContent("見直し対象外");
    expect(within(banner).getByText("見直し対象外 1件を表示中")).toBeInTheDocument();
    expect(screen.getByText("このアカウント全体で見直し対象外: 2件")).toBeInTheDocument();

    const resetButton = screen.getByRole("button", { name: "見直し対象外をすべて取り消す" });
    await user.click(resetButton);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Local の見直し対象外（2件）をすべて取り消します/)).toBeInTheDocument();
    expect(within(dialog).getByText(/検索で非表示になっているフィードも対象です/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));
    // The dialog's confirm button shares the top-bar button's name, so wait
    // until the exiting dialog has unmounted and only the top-bar button remains.
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "見直し対象外をすべて取り消す" })).toHaveLength(1);
    });
    expect(keptFeedIds()).toEqual(["feed-1", "feed-3"]);
    expect(screen.getByRole("button", { name: /Example Feed/ })).toHaveTextContent("見直し対象外");

    await user.click(resetButton);
    const reopenedDialog = await waitFor(() => {
      const currentDialog = screen.getByRole("dialog");
      expect(currentDialog).toHaveAttribute("data-open");
      return currentDialog;
    });
    await user.click(within(reopenedDialog).getByRole("button", { name: "見直し対象外をすべて取り消す" }));

    await waitFor(() => {
      expect(keptFeedIds()).toEqual([]);
    });
    expect(screen.getByRole("button", { name: /Example Feed/ })).not.toHaveTextContent("見直し対象外");
    expect(screen.queryByTestId("subscriptions-kept-banner")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: "90日以上未更新" })).toHaveFocus();
    });
    const toastHost = screen.getByTestId("test-toast-host");
    expect(within(toastHost).getByText("見直し対象外を2件取り消しました")).toBeInTheDocument();

    await user.click(within(toastHost).getByRole("button", { name: "元に戻す" }));

    expect(keptFeedIds()).toEqual(["feed-1", "feed-3"]);
  });

  it("drops an unsubscribed feed from the remembered kept feeds", async () => {
    const user = userEvent.setup();
    deleteFeedHandler = () => {
      feedRows = feedRows.filter((feed) => feed.id !== "feed-1");
      return null;
    };

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: "見直し対象外にする" }));
    await user.click(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ }));
    const unsubscribeDialog = await screen.findByRole("dialog");
    await user.click(within(unsubscribeDialog).getByRole("button", { name: /^「Example Feed」の購読を解除します/ }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "閉じる" }));

    expect([...(useSubscriptionReviewStore.getState().kept.get("acc-1") ?? [])]).toEqual([]);
  });

  it("shows a failed unsubscribe in the dialog instead of a toast, and clears it when retrying", async () => {
    const user = userEvent.setup();
    deleteFeedHandler = () => Promise.reject(new Error("boom"));

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    await user.click(
      within(screen.getByTestId("subscriptions-detail-pane")).getByRole("button", {
        name: /^(購読解除|unsubscribe_action)$/,
      }),
    );
    const unsubscribeDialog = await screen.findByRole("dialog");
    const confirmButton = within(unsubscribeDialog).getByRole("button", {
      name: /^「Example Feed」の購読を解除します/,
    });

    await user.click(confirmButton);

    expect(await within(unsubscribeDialog).findByRole("alert")).toHaveTextContent("購読解除に失敗しました: boom");
    expect(screen.queryByTestId("test-toast-host")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    const retry = createDeferred<null>();
    deleteFeedHandler = () => retry.promise;
    await user.click(confirmButton);

    await waitFor(() => {
      expect(within(unsubscribeDialog).queryByRole("alert")).not.toBeInTheDocument();
    });
    retry.resolve(null);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("test-toast-host")).toHaveTextContent("Example Feed の購読を解除しました");
  });

  it("guards unsubscribe confirmation while the delete mutation is pending", async () => {
    const user = userEvent.setup();
    let resolveDelete: () => void = () => {};
    deleteFeedHandler = () =>
      new Promise<null>((resolve) => {
        resolveDelete = () => resolve(null);
      });

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ }));
    const unsubscribeDialog = await screen.findByRole("dialog");
    const confirmButton = within(unsubscribeDialog).getByRole("button", {
      name: /^(「Example Feed」の購読を解除します。元に戻せません。|Unsubscribe from "Example Feed"\. This cannot be undone\.)$/,
    });

    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(deleteFeedCalls).toEqual(["feed-1"]);
      expect(confirmButton).toBeDisabled();
      expect(
        within(unsubscribeDialog).getByRole("button", {
          name: /^(キャンセル|cancel)$/,
        }),
      ).toBeDisabled();
    });

    resolveDelete();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("keeps unsubscribe targets when only the reader account changes", async () => {
    const user = userEvent.setup();

    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ }));
    await screen.findByRole("dialog");

    useUiStore.setState({
      ...useUiStore.getState(),
      selectedAccountId: "acc-2",
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
    expect(deleteFeedCalls).toEqual([]);
  });

  it("keeps the unsubscribe dialog after a failed delete when only the reader account changes", async () => {
    const user = userEvent.setup();
    let rejectDelete: (error: Error) => void = () => {};
    deleteFeedHandler = () =>
      new Promise<null>((_resolve, reject) => {
        rejectDelete = reject;
      });

    const { wrapper } = createQueryWrapper({ includeToastHost: true });
    render(<SubscriptionsIndexPage />, { wrapper });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ }));
    const unsubscribeDialog = await screen.findByRole("dialog");
    const confirmButton = within(unsubscribeDialog).getByRole("button", {
      name: /^(「Example Feed」の購読を解除します。元に戻せません。|Unsubscribe from "Example Feed"\. This cannot be undone\.)$/,
    });

    fireEvent.click(confirmButton);
    await waitFor(() => {
      expect(deleteFeedCalls).toEqual(["feed-1"]);
    });

    useUiStore.setState({
      ...useUiStore.getState(),
      selectedAccountId: "acc-2",
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await act(async () => {
      rejectDelete(new Error("boom"));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
  });

  it("disables stale unsubscribe targets after the feed list refetch removes the target", async () => {
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper({
      includeToastHost: true,
    });

    render(<SubscriptionsIndexPage />, { wrapper });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ }));
    await screen.findByRole("dialog");

    feedRows = feedRows.filter((feed) => feed.id !== "feed-1");
    await queryClient.invalidateQueries({ queryKey: queryKeys.feeds.root });

    const staleDialog = await screen.findByRole("dialog");
    expect(
      within(staleDialog).getByText("フィードを再読み込みできません。対象が確認できるまで購読解除は無効です。"),
    ).toBeInTheDocument();
    expect(
      within(staleDialog).getByRole("button", {
        name: "「Example Feed」の購読を解除します。元に戻せません。",
      }),
    ).toBeDisabled();
    expect(deleteFeedCalls).toEqual([]);
  });

  it("recovers a stale unsubscribe target from the dialog retry after the feed list reloads", async () => {
    const user = userEvent.setup();
    const { queryClient, wrapper } = createQueryWrapper({
      includeToastHost: true,
    });

    render(<SubscriptionsIndexPage />, { wrapper });

    await user.click(await screen.findByRole("button", { name: /Example Feed/ }));
    const detailPane = screen.getByTestId("subscriptions-detail-pane");
    await user.click(within(detailPane).getByRole("button", { name: /^(購読解除|unsubscribe_action)$/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("button", { name: "再試行" })).not.toBeInTheDocument();

    const removedFeed = feedRows.find((feed) => feed.id === "feed-1");
    feedRows = feedRows.filter((feed) => feed.id !== "feed-1");
    await queryClient.invalidateQueries({ queryKey: queryKeys.feeds.root });

    const staleDialog = await screen.findByRole("dialog");
    expect(
      within(staleDialog).getByText("フィードを再読み込みできません。対象が確認できるまで購読解除は無効です。"),
    ).toBeInTheDocument();
    const confirmButton = within(staleDialog).getByRole("button", {
      name: "「Example Feed」の購読を解除します。元に戻せません。",
    });
    expect(confirmButton).toBeDisabled();

    feedRows = removedFeed ? [...feedRows, removedFeed] : feedRows;
    await user.click(within(staleDialog).getByRole("button", { name: "再試行" }));

    await waitFor(() => {
      expect(confirmButton).toBeEnabled();
    });
    expect(
      within(staleDialog).queryByText("フィードを再読み込みできません。対象が確認できるまで購読解除は無効です。"),
    ).not.toBeInTheDocument();
    expect(within(staleDialog).queryByRole("button", { name: "再試行" })).not.toBeInTheDocument();
    expect(deleteFeedCalls).toEqual([]);
  });

  it("moves between list and detail in a narrow viewport and restores list scroll and focus", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      const user = userEvent.setup();
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      const listPane = await screen.findByRole("region", { name: "全購読" });
      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      expect(listPane).not.toHaveAttribute("hidden");
      expect(detailPane).toHaveAttribute("hidden");
      expect(detailPane).toHaveAttribute("aria-hidden", "true");
      expect(detailPane).toHaveAttribute("inert");

      await within(listPane).findByRole("button", { name: /Fresh Feed/ });
      await act(async () => {});
      const scrollRegion = within(listPane).getByTestId("subscriptions-list-scroll-region");
      scrollRegion.scrollTop = 140;

      await user.click(within(listPane).getByRole("button", { name: /Fresh Feed/ }));

      expect(listPane).toHaveAttribute("hidden");
      expect(listPane).toHaveAttribute("aria-hidden", "true");
      expect(listPane).toHaveAttribute("inert");
      expect(detailPane).not.toHaveAttribute("hidden");
      expect(within(detailPane).getByRole("heading", { name: "Fresh Feed" })).toHaveFocus();
      expect(within(detailPane).getByRole("button", { name: "編集" })).toBeInTheDocument();

      scrollRegion.scrollTop = 0;

      await user.click(within(detailPane).getByRole("button", { name: "一覧へ戻る" }));

      expect(listPane).not.toHaveAttribute("hidden");
      expect(detailPane).toHaveAttribute("hidden");
      expect(scrollRegion.scrollTop).toBe(140);
      expect(within(listPane).getByRole("button", { name: /Fresh Feed/ })).toHaveFocus();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("opens the detail pane for a feed navigation request in a narrow viewport", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      useUiStore.setState({
        ...useUiStore.getState(),
        subscriptionsWorkspace: {
          kind: "index",
          accountId: "acc-1",
          returnState: {
            accountId: "acc-1",
            activeSummaryFilter: "all",
            selectedFeedId: "feed-1",
            expandedGroups: {},
            listScrollTop: {
              scrollTop: 0,
              layoutGeneration: "feed-1\nfeed-2\nfeed-3",
              viewportHeight: window.innerHeight,
            },
            searchQuery: "",
          },
          navigationRequest: { accountId: "acc-1", summaryFilter: "all", feedId: "feed-2" },
        },
      });

      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      const listPane = getRequiredHTMLElement(
        screen.getByTestId("subscriptions-list-scroll-region").closest("section"),
        "list pane",
      );
      expect(await within(detailPane).findByRole("heading", { name: "Fresh Feed" })).toBeInTheDocument();
      await waitFor(() => expect(listPane).toHaveAttribute("hidden"));
      expect(detailPane).not.toHaveAttribute("hidden");
      expect(within(detailPane).getByRole("heading", { name: "Fresh Feed" })).toHaveFocus();
      expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toBeUndefined();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("scrolls the directly requested feed row into view after returning to the narrow list", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      const [sample] = feedRows;
      if (!sample) throw new Error("Expected synthetic feed fixture");
      feedRows = Array.from({ length: 12 }, (_, index) => ({
        ...sample,
        id: `far-${index + 1}`,
        title: `Far Feed ${String(index + 1).padStart(2, "0")}`,
        folder_id: "folder-1",
        url: `https://example.com/far-${index + 1}.xml`,
        site_url: `https://example.com/far-${index + 1}`,
      }));

      const user = userEvent.setup();
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
      const listPane = await screen.findByRole("region", { name: "全購読" });
      await within(listPane).findByRole("button", { name: /Far Feed 12/ });
      await act(async () => {});
      scrollIntoView.mockClear();

      act(() => {
        useUiStore.setState({
          ...useUiStore.getState(),
          subscriptionsWorkspace: {
            kind: "index",
            accountId: "acc-1",
            navigationRequest: { accountId: "acc-1", summaryFilter: "all", feedId: "far-12" },
          },
        });
      });

      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      expect(await within(detailPane).findByRole("heading", { name: "Far Feed 12" })).toBeInTheDocument();
      expect(listPane).toHaveAttribute("hidden");
      expect(scrollIntoView).not.toHaveBeenCalled();

      await user.click(within(detailPane).getByRole("button", { name: "一覧へ戻る" }));

      expect(listPane).not.toHaveAttribute("hidden");
      const targetRow = within(listPane).getByRole("button", { name: /Far Feed 12/ });
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
      expect(scrollIntoView.mock.contexts).toContain(targetRow);
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest" });
      expect(targetRow).toHaveFocus();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("keeps the detail pane visible when narrowing with focus inside the detail", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
    try {
      const user = userEvent.setup();
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
      await user.click(await screen.findByRole("button", { name: /Fresh Feed/ }));
      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      const heading = within(detailPane).getByRole("heading", { name: "Fresh Feed" });
      heading.focus();
      expect(heading).toHaveFocus();

      Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });

      const listPane = getRequiredHTMLElement(
        screen.getByTestId("subscriptions-list-scroll-region").closest("section"),
        "list pane",
      );
      expect(listPane).toHaveAttribute("hidden");
      expect(detailPane).not.toHaveAttribute("hidden");
      expect(within(detailPane).getByRole("heading", { name: "Fresh Feed" })).toHaveFocus();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("keeps focus in the list when narrowing after focusing a list row in the wide layout", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      const user = userEvent.setup();
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
      const listPane = await screen.findByRole("region", { name: "全購読" });
      await within(listPane).findByRole("button", { name: /Fresh Feed/ });
      await user.click(within(listPane).getByRole("button", { name: /Fresh Feed/ }));
      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      expect(detailPane).not.toHaveAttribute("hidden");

      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      const row = within(listPane).getByRole("button", { name: /Example Feed/ });
      row.focus();
      expect(row).toHaveFocus();

      Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });

      expect(listPane).not.toHaveAttribute("hidden");
      expect(detailPane).toHaveAttribute("hidden");
      expect(row).toHaveFocus();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("focuses the repaired detail heading when a narrow deep-link feed is missing", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      const user = userEvent.setup();
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });
      const listPane = await screen.findByRole("region", { name: "全購読" });
      await within(listPane).findByRole("button", { name: /Example Feed/ });
      await user.click(within(listPane).getByRole("button", { name: /Example Feed/ }));
      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      expect(within(detailPane).getByRole("heading", { name: "Example Feed" })).toHaveFocus();

      const closeButton = screen.getByRole("button", { name: "閉じる" });
      closeButton.focus();
      expect(closeButton).toHaveFocus();

      act(() => {
        useUiStore.setState({
          ...useUiStore.getState(),
          subscriptionsWorkspace: {
            kind: "index",
            accountId: "acc-1",
            navigationRequest: { accountId: "acc-1", summaryFilter: "all", feedId: "missing-feed" },
          },
        });
      });

      await waitFor(() => expect(within(detailPane).getByRole("heading", { name: "Example Feed" })).toHaveFocus());
      expect(detailPane).not.toHaveAttribute("hidden");
      expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toBeUndefined();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("focuses the back action when a narrow deep-link feed is missing and no rows exist", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    feedRows = [];
    try {
      useUiStore.setState({
        ...useUiStore.getState(),
        subscriptionsWorkspace: {
          kind: "index",
          accountId: "acc-1",
          navigationRequest: { accountId: "acc-1", summaryFilter: "all", feedId: "missing-feed" },
        },
      });

      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      const detailPane = await screen.findByTestId("subscriptions-detail-pane");
      const backButton = await within(detailPane).findByRole("button", { name: "一覧へ戻る" });
      await waitFor(() => expect(backButton).toHaveFocus());
      expect(within(detailPane).getByText("購読を選ぶと詳細が表示されます。")).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("returns to the list pane for a filter navigation request in a narrow viewport", async () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      const user = userEvent.setup();
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      const listPane = await screen.findByRole("region", { name: "全購読" });
      await within(listPane).findByRole("button", { name: /Fresh Feed/ });
      await user.click(within(listPane).getByRole("button", { name: /Fresh Feed/ }));
      const detailPane = screen.getByTestId("subscriptions-detail-pane");
      expect(detailPane).not.toHaveAttribute("hidden");
      expect(listPane).toHaveAttribute("hidden");

      act(() => {
        useUiStore.setState({
          ...useUiStore.getState(),
          subscriptionsWorkspace: {
            kind: "index",
            accountId: "acc-1",
            navigationRequest: { accountId: "acc-1", summaryFilter: "stale" },
          },
        });
      });

      await waitFor(() => expect(listPane).not.toHaveAttribute("hidden"));
      expect(detailPane).toHaveAttribute("hidden");
      expect(screen.getByTestId("subscriptions-list-scroll-region").scrollTop).toBe(0);
      expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toBeUndefined();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    }
  });

  it("keeps the saved narrow list scroll position while the list is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 600 });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

      const listPane = await screen.findByRole("region", { name: "全購読" });
      await within(listPane).findByRole("button", { name: /Fresh Feed/ });
      await act(async () => {});
      const scrollRegion = within(listPane).getByTestId("subscriptions-list-scroll-region");
      scrollRegion.scrollTop = 140;

      await user.click(within(listPane).getByRole("button", { name: /Fresh Feed/ }));
      expect(screen.getByTestId("subscriptions-detail-pane")).not.toHaveAttribute("hidden");

      scrollRegion.scrollTop = 0;
      fireEvent.scroll(scrollRegion);
      await vi.advanceTimersByTimeAsync(200);

      await user.click(screen.getByRole("button", { name: "閉じる" }));
      expect(useUiStore.getState().subscriptionsIndexReturnStates.get("acc-1")?.listScrollTop.scrollTop).toBe(140);
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
      vi.useRealTimers();
    }
  });

  it("renders the subscriptions header as a single row with title and account name grouped", async () => {
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const heading = await screen.findByRole("heading", { name: "購読一覧" });
    const body = screen.getByTestId("workspace-header-body");
    const leading = screen.getByTestId("workspace-header-leading");
    const actions = screen.getByTestId("workspace-header-actions");
    const accountName = await within(leading).findByText("Local");

    expect(body).toHaveClass("flex", "flex-wrap", "items-center", "justify-between");
    expect(body.children).toHaveLength(2);
    expect(body.children[0]).toBe(leading);
    expect(body.children[1]).toBe(actions);
    expect(screen.queryByTestId("workspace-header-top-row")).toBeNull();
    expect(screen.queryByTestId("workspace-header-navigation-row")).toBeNull();
    expect(within(leading).getByRole("heading", { name: "購読一覧" })).toBe(heading);
    expect(accountName).toHaveAttribute("title", "Local");
    expect(within(actions).getByRole("button", { name: "フィードを追加" })).toBeInTheDocument();
    expect(within(actions).getByRole("button", { name: "閉じる" })).toBeInTheDocument();
  });

  it("opens the add feed dialog from the shared workspace header", async () => {
    const user = userEvent.setup();
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    const addFeed = await screen.findByRole("button", { name: "フィードを追加" });
    const close = screen.getByRole("button", { name: "閉じる" });
    const search = screen.getByRole("searchbox");
    expect(within(screen.getByTestId("workspace-header-actions")).getByRole("button", { name: "フィードを追加" })).toBe(
      addFeed,
    );
    expect(
      within(screen.getByTestId("subscriptions-list-pane-header")).queryByRole("button", { name: "フィードを追加" }),
    ).not.toBeInTheDocument();
    addFeed.focus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(search).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "絞り込み" })).toHaveFocus();
    expect(screen.queryByRole("group", { name: "適用中の条件" })).not.toBeInTheDocument();
    const filterGroup = screen.getByRole("group", { name: "購読の絞り込み" });
    for (const button of within(filterGroup).getAllByRole("button")) {
      await user.tab();
      expect(button).toHaveFocus();
    }
    const overview = await screen.findByRole("navigation", { name: "フィードタグ別" });
    for (const button of within(overview).getAllByRole("button")) {
      await user.tab();
      expect(button).toHaveFocus();
    }
    await user.tab();
    expect(screen.getByRole("button", { name: "一括選択" })).toHaveFocus();

    await user.click(addFeed);

    expect(useUiStore.getState().isAddFeedDialogOpen).toBe(true);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("フィード")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));

    await waitFor(() => {
      expect(useUiStore.getState().isAddFeedDialogOpen).toBe(false);
      const closingDialog = screen.queryByRole("dialog", { hidden: true });
      expect(closingDialog === null || closingDialog.hasAttribute("data-closed")).toBe(true);
    });
  });

  it("opens the add feed dialog from the empty state when the account has no subscriptions", async () => {
    const user = userEvent.setup();
    feedRows = [];
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByText("一致する購読はありません。")).toBeInTheDocument();
    const addButtons = screen.getAllByRole("button", { name: "フィードを追加" });
    expect(addButtons).toHaveLength(2);

    await user.click(addButtons[1]);

    expect(useUiStore.getState().isAddFeedDialogOpen).toBe(true);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("hides the add feed actions when no account is available", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return [];
      return undefined;
    });
    useUiStore.setState({
      selectedAccountId: null,
      subscriptionsWorkspace: { kind: "index", accountId: null },
    });
    feedRows = [];
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole("heading", { name: "購読一覧" })).toBeInTheDocument();
    expect(await screen.findByText("一致する購読はありません。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "フィードを追加" })).not.toBeInTheDocument();
    expect(useUiStore.getState().isAddFeedDialogOpen).toBe(false);
  });
});
