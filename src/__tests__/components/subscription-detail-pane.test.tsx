import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import type { FeedDto, LocalFeedSyncStatusDto } from "@/api/tauri-commands";
import type { FetchErrorLabels } from "@/components/subscriptions-index/subscription-detail-fetch-status-card";
import { SubscriptionDetailPane } from "@/components/subscriptions-index/subscription-detail-pane";
import { WorkspaceManagementActionButton } from "@/design-system";
import type { SubscriptionActionRail } from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionDetailMetrics, SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";

const recoveryLabels: FetchErrorLabels["recovery"] = {
  details: "Details",
  hideDetails: "Hide details",
  later: "Later",
  resume: "Show recovery options",
  supportCode: "Support code",
  articlesUnchanged: "Saved articles and subscriptions were unchanged",
  changeUnknown: "Could not confirm changes",
};

function buildFeed(overrides: Partial<FeedDto> = {}): FeedDto {
  return {
    id: "feed-1",
    account_id: "acc-1",
    folder_id: null,
    remote_id: null,
    title: "Example Feed",
    url: "https://example.com/feed.xml",
    site_url: "https://example.com",
    unread_count: 3,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
    ...overrides,
    icon_url: overrides.icon_url ?? null,
  };
}

function buildRow(): SubscriptionListRow {
  return {
    feed: buildFeed(),
    folderId: null,
    folderName: null,
    latestArticleAt: null,
    latestArticleDays: null,
    inactiveDays: null,
    recentArticleCount: 0,
    status: { labelKey: "normal" },
    reasonTooltipKey: null,
  };
}

const metrics: SubscriptionDetailMetrics = {
  latestArticleAt: null,
  starredCount: 0,
  recentArticleCount: 0,
  previewArticles: [],
};

const baseProps = {
  heading: "Details",
  emptyLabel: "Select a subscription",
  row: buildRow(),
  metrics,
  detailCandidate: null,
  folderLabel: "Folder",
  folderNoneLabel: "No folder",
  latestArticleLabel: "Latest",
  latestArticleEmptyLabel: "No articles fetched",
  updateFrequencyLabel: "Update frequency",
  formatUpdateFrequencyValue: (recentArticleCount: number) => `${recentArticleCount} recent`,
  overloadedBadgeLabel: "Can't keep up",
  unreadCountLabel: "Unread",
  starredCountLabel: "Starred",
  reasonHeading: "Reason",
  recentArticlesHeading: "Recent articles",
  feedUrlLabel: "Open RSS feed",
  contentUrlLabel: "Content URL",
  displayModeLabel: "Display",
  displayModeValue: "Default",
  actionRail: null,
  dateLocale: "en",
};

function getLatestArticleMetricRow(): HTMLElement {
  const row = screen.getByText("Latest").closest("div");
  expect(row).not.toBeNull();
  if (!row) {
    throw new Error("Expected latest article metric row");
  }
  return row;
}

describe("SubscriptionDetailPane", () => {
  it("names the detail pane region via an accessible label", () => {
    render(<SubscriptionDetailPane {...baseProps} />);

    expect(screen.getByRole("region", { name: "Details" })).toBeInTheDocument();
  });

  it("shows fetch failure context and retry and diagnostic actions", () => {
    const onRetryFeed = vi.fn();
    const onCopyDiagnosticId = vi.fn();
    const onEditFeed = vi.fn();
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "private_address_blocked",
          error_count: 1,
          diagnostic_id: "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1",
        }}
        fetchErrorLabels={{
          heading: "Fetch error",
          lastAttempt: "Last failed",
          copyDiagnosticId: "Copy diagnostic number",
          recovery: recoveryLabels,
          retry: "Retry",
          retrying: "Retrying",
          editFeedUrl: "Check feed settings",
          urlChangeGuidance: "The feed URL can't be changed in the app. Unsubscribe below, then add it again.",
          reason: () => "Access to a local address was blocked.",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
        onRetryFeed={onRetryFeed}
        onCopyDiagnosticId={onCopyDiagnosticId}
        onEditFeed={onEditFeed}
      />,
    );

    expect(screen.getByTestId("subscriptions-fetch-error-detail")).toHaveTextContent(
      "Access to a local address was blocked.",
    );
    expect(screen.getByTestId("subscriptions-fetch-error-url-guidance")).toHaveTextContent(
      "The feed URL can't be changed in the app. Unsubscribe below, then add it again.",
    );
    expect(screen.getByText(/Last failed: Apr 4, \d{2}:\d{2}/)).toBeInTheDocument();
    expect(screen.getByText(recoveryLabels.articlesUnchanged)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copy diagnostic number" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: recoveryLabels.details }));
    expect(screen.getByText("URR-FEED-ADDRESS")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copy diagnostic number" }));
    fireEvent.click(screen.getByRole("button", { name: "Check feed settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(onEditFeed).toHaveBeenCalledOnce();
    expect(onRetryFeed).toHaveBeenCalledWith("feed-1");
    expect(onCopyDiagnosticId).toHaveBeenCalledWith("b52e8e15-b8c0-46d3-9949-44a6e5aab0b1");

    const later = screen.getByRole("button", { name: recoveryLabels.later });
    later.focus();
    fireEvent.click(later);
    expect(later).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Fetch error" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: recoveryLabels.resume }));
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  });

  it("omits the URL change guidance and settings action for other fetch errors", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "Fetch error",
          lastAttempt: "Last failed",
          copyDiagnosticId: "Copy diagnostic number",
          recovery: recoveryLabels,
          retry: "Retry",
          retrying: "Retrying",
          editFeedUrl: "Check feed settings",
          urlChangeGuidance: "The feed URL can't be changed in the app. Unsubscribe below, then add it again.",
          reason: () => "Communication failed.",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
      />,
    );

    expect(screen.queryByTestId("subscriptions-fetch-error-url-guidance")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check feed settings" })).not.toBeInTheDocument();
  });

  it("does not present an older diagnostic number as proof of a later retry", () => {
    const fetchError = {
      feed_id: "feed-1",
      last_attempt_at: "2026-04-04T12:00:00Z",
      last_success_at: null,
      error_kind: "network",
      error_count: 2,
      diagnostic_id: "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1",
    } satisfies LocalFeedSyncStatusDto;
    const onCopyDiagnosticId = vi.fn();
    const { rerender } = render(
      <SubscriptionDetailPane {...baseProps} fetchError={fetchError} onCopyDiagnosticId={onCopyDiagnosticId} />,
    );
    const card = screen.getByTestId("subscriptions-fetch-error-detail");
    fireEvent.click(within(card).getByRole("button", { name: "Details" }));
    expect(within(card).getByText("URR-FEED-NETWORK")).toBeVisible();
    expect(
      within(card).getByText("The failed attempt shown here did not change saved articles or subscription settings."),
    ).toBeVisible();

    for (const retryOutcome of ["refresh-failed", "busy", "incomplete"] as const) {
      rerender(
        <SubscriptionDetailPane
          {...baseProps}
          fetchError={fetchError}
          retryOutcome={retryOutcome}
          onCopyDiagnosticId={onCopyDiagnosticId}
        />,
      );
      expect(within(card).queryByRole("button", { name: "Copy diagnostic number" })).not.toBeInTheDocument();
      expect(within(card).getByText("We couldn’t confirm whether this attempt changed any data.")).toBeVisible();
      expect(within(card).getByText("URR-FEED-UNKNOWN")).toBeVisible();
    }
    expect(onCopyDiagnosticId).not.toHaveBeenCalled();
  });

  it("keeps the specific recovery and diagnostic number for a confirmed retry failure", () => {
    const diagnosticId = "73b01db3-f221-4040-b1c3-1646858a9001";
    const onCopyDiagnosticId = vi.fn();
    const onEditFeed = vi.fn();
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-05T12:00:00Z",
          last_success_at: null,
          error_kind: "private_address_blocked",
          error_count: 2,
          diagnostic_id: diagnosticId,
        }}
        retryOutcome="incomplete-current"
        onCopyDiagnosticId={onCopyDiagnosticId}
        onEditFeed={onEditFeed}
      />,
    );
    const card = within(screen.getByTestId("subscriptions-fetch-error-detail"));
    const primary = card.getAllByRole("button")[0];
    expect(primary).toHaveAccessibleName("Check feed settings");
    fireEvent.click(primary);
    fireEvent.click(card.getByRole("button", { name: "Details" }));
    expect(card.getByText("URR-FEED-ADDRESS")).toBeVisible();
    fireEvent.click(card.getByRole("button", { name: "Copy diagnostic number" }));
    expect(onEditFeed).toHaveBeenCalledOnce();
    expect(onCopyDiagnosticId).toHaveBeenCalledExactlyOnceWith(diagnosticId);
  });

  it("does not infer unchanged data from a storage failure or missing attempt record", () => {
    const fetchError = {
      feed_id: "feed-1",
      last_attempt_at: "2026-04-04T12:00:00Z",
      last_success_at: null,
      error_kind: "persistence",
      error_count: 1,
      diagnostic_id: "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1",
    } satisfies LocalFeedSyncStatusDto;
    const { rerender } = render(<SubscriptionDetailPane {...baseProps} fetchError={fetchError} />);
    const card = screen.getByTestId("subscriptions-fetch-error-detail");
    fireEvent.click(within(card).getByRole("button", { name: "Details" }));
    expect(within(card).getByText("URR-FEED-STORAGE")).toBeVisible();
    expect(within(card).getByText("We couldn’t confirm whether this attempt changed any data.")).toBeVisible();

    rerender(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{ ...fetchError, error_kind: "other", last_attempt_at: null, diagnostic_id: null }}
      />,
    );
    const legacyCard = screen.getByTestId("subscriptions-fetch-error-detail");
    fireEvent.click(within(legacyCard).getByRole("button", { name: "Details" }));
    expect(within(legacyCard).getByText("URR-FEED-UNKNOWN")).toBeVisible();
    expect(within(legacyCard).getByText("We couldn’t confirm whether this attempt changed any data.")).toBeVisible();
    expect(within(legacyCard).queryByRole("button", { name: "Copy diagnostic number" })).not.toBeInTheDocument();
  });

  it("omits an invalid last-attempt timestamp instead of rendering it as raw text", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "not-a-timestamp",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "Fetch error",
          lastAttempt: "Last failed",
          copyDiagnosticId: "Copy diagnostic number",
          recovery: recoveryLabels,
          retry: "Retry",
          retrying: "Retrying",
          editFeedUrl: "Check feed settings",
          reason: () => "Communication failed.",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
      />,
    );

    expect(screen.queryByText(/Last failed:/)).not.toBeInTheDocument();
    expect(screen.queryByText("not-a-timestamp")).not.toBeInTheDocument();
  });

  it("replaces healthy detail status when a normal feed has a fetch error", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        detailCandidate={{
          candidate: null,
          tone: "neutral",
          statusLabel: "対応不要",
          reasonBoxBody: null,
        }}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "取得エラー",
          lastAttempt: "失敗日時",
          copyDiagnosticId: "診断番号をコピー",
          recovery: recoveryLabels,
          retry: "再取得",
          retrying: "再取得中",
          editFeedUrl: "フィード設定を確認",
          reason: () => "通信に失敗しました。",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
      />,
    );

    expect(screen.getByTestId("feed-detail-status")).toHaveTextContent("取得エラー");
    expect(screen.getByTestId("feed-detail-status")).toHaveAttribute("data-label-chip", "danger");
    expect(screen.queryByText("対応不要")).not.toBeInTheDocument();
  });

  it("does not treat a healthy status DTO as a fetch failure", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        detailCandidate={{
          candidate: null,
          tone: "neutral",
          statusLabel: "対応不要",
          reasonBoxBody: null,
        }}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: "2026-04-04T12:00:00Z",
          error_kind: null,
          error_count: 0,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "取得エラー",
          lastAttempt: "失敗日時",
          copyDiagnosticId: "診断番号をコピー",
          recovery: recoveryLabels,
          retry: "再取得",
          retrying: "再取得中",
          editFeedUrl: "フィード設定を確認",
          reason: () => "通信に失敗しました。",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
      />,
    );

    expect(screen.getByTestId("feed-detail-status")).toHaveTextContent("対応不要");
    expect(screen.queryByTestId("subscriptions-fetch-error-detail")).not.toBeInTheDocument();
  });

  it("retains stale review context alongside an independent fetch error", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        row={{ ...buildRow(), status: { labelKey: "stale_90d" } }}
        detailCandidate={{
          candidate: null,
          tone: "danger",
          statusLabel: "90日以上未更新",
          reasonBoxBody: "最終更新から120日です。",
        }}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "取得エラー",
          lastAttempt: "失敗日時",
          copyDiagnosticId: "診断番号をコピー",
          recovery: recoveryLabels,
          retry: "再取得",
          retrying: "再取得中",
          editFeedUrl: "フィード設定を確認",
          reason: () => "通信に失敗しました。",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
      />,
    );

    expect(screen.getByTestId("feed-detail-status")).toHaveTextContent("取得エラー");
    expect(screen.getByText("最終更新から120日です。")).toBeInTheDocument();
    expect(screen.getByText("通信に失敗しました。")).toBeInTheDocument();
  });

  it("shows the review reason box only for review candidates", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        row={{ ...buildRow(), status: { labelKey: "stale_90d" } }}
        detailCandidate={{
          candidate: null,
          tone: "danger",
          statusLabel: "90日以上未更新",
          reasonBoxBody: "最終更新から120日です。",
        }}
      />,
    );

    expect(screen.getByTestId("feed-detail-reason-box")).toHaveTextContent("Reason");
    expect(screen.getByTestId("feed-detail-reason-box")).toHaveTextContent("最終更新から120日です。");
  });

  it("omits the review reason box when the feed is not a review candidate", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        detailCandidate={{ candidate: null, tone: "neutral", statusLabel: "対応不要", reasonBoxBody: null }}
      />,
    );

    expect(screen.getByTestId("feed-detail-status")).toHaveTextContent("対応不要");
    expect(screen.queryByTestId("feed-detail-reason-box")).not.toBeInTheDocument();
    expect(screen.queryByText("Reason")).not.toBeInTheDocument();
  });

  it("disables a feed retry while its request is in flight", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "Fetch error",
          lastAttempt: "Last failed",
          copyDiagnosticId: "Copy diagnostic number",
          recovery: recoveryLabels,
          retry: "Retry",
          retrying: "Retrying",
          editFeedUrl: "Edit feed URL",
          reason: () => "The request failed.",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
        isRetryingFeed={() => true}
      />,
    );

    expect(screen.getByRole("button", { name: "Retrying" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Retrying" })).toHaveAttribute("aria-busy", "true");
  });

  it.each([
    ["succeeded", "status"],
    ["failed", "alert"],
  ] as const)("keeps the %s retry result inside the fetch error card as a %s", (kind, role) => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "Fetch error",
          lastAttempt: "Last failed",
          copyDiagnosticId: "Copy diagnostic number",
          recovery: recoveryLabels,
          retry: "Retry",
          retrying: "Retrying",
          editFeedUrl: "Edit feed URL",
          reason: () => "The request failed.",
          retryOutcome: (outcome) => `outcome:${outcome}`,
        }}
        retryOutcome={kind}
      />,
    );

    const outcome = within(screen.getByTestId("subscriptions-fetch-error-detail")).getByRole(role);
    expect(outcome).toHaveTextContent(`outcome:${kind}`);
  });

  it("orders activity before settings and links, with recent articles last", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        metrics={{
          ...metrics,
          previewArticles: [
            {
              id: "art-1",
              feed_id: "feed-1",
              title: "Recent article",
              content_sanitized: "<p>recent</p>",
              summary: null,
              url: "https://example.com/recent/1",
              author: null,
              published_at: "2026-04-01T10:00:00Z",
              thumbnail: null,
              is_read: false,
              is_starred: false,
            },
          ],
        }}
      />,
    );

    const activity = screen.getByTestId("subscriptions-detail-activity");
    const settings = screen.getByTestId("subscriptions-detail-settings");
    const recent = screen.getByTestId("feed-detail-recent-articles");
    expect(activity.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(settings.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const feedLink = within(settings).getByRole("link", { name: "example.com/feed.xml" });
    const contentLink = within(settings).getByRole("link", { name: "example.com" });

    expect(feedLink).toHaveAttribute("href", "https://example.com/feed.xml");
    expect(feedLink).toHaveAttribute("target", "_blank");
    expect(contentLink).toHaveAttribute("href", "https://example.com");
    expect(contentLink).toHaveAttribute("target", "_blank");
    expect(contentLink.compareDocumentPosition(feedLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders shared workspace management action button styles by intent", () => {
    render(
      <>
        <WorkspaceManagementActionButton intent="edit" label="Edit" onClick={vi.fn()}>
          Edit
        </WorkspaceManagementActionButton>
        <WorkspaceManagementActionButton intent="delete" label="Remove" onClick={vi.fn()}>
          Remove
        </WorkspaceManagementActionButton>
      </>,
    );

    expect(screen.getByRole("button", { name: "Edit" })).toHaveClass(
      "justify-center",
      "rounded-md",
      "h-8",
      "touch:h-11",
      "text-sm",
      "border",
      "border-border",
      "bg-surface-2/85",
      "text-foreground-soft",
    );
    expect(screen.getByRole("button", { name: "Remove" })).toHaveClass(
      "justify-center",
      "rounded-md",
      "h-8",
      "touch:h-11",
      "text-sm",
      "bg-state-danger-surface",
      "text-state-danger-foreground",
    );
  });

  function railButtonLabels(rail: HTMLElement) {
    return within(rail)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);
  }

  it("keeps the rail and edit button nodes when the decision toggles between keep and unkeep", () => {
    const railBase = { editLabel: "Edit", deleteLabel: "Remove", onEdit: vi.fn(), onDelete: vi.fn() };
    const keepRail = {
      ...railBase,
      decision: { kind: "keep", label: "Exclude from review", onClick: vi.fn(), remainsAfterClick: true },
    } satisfies SubscriptionActionRail;
    const unkeepRail = {
      ...railBase,
      decision: {
        kind: "unkeep",
        label: "Remove review exclusion",
        onClick: vi.fn(),
        keptChipLabel: "Excluded from review",
        keptEffectLabel: "Left out of lists",
        remainsAfterClick: true,
      },
    } satisfies SubscriptionActionRail;

    const { rerender } = render(<SubscriptionDetailPane {...baseProps} actionRail={keepRail} />);
    const rail = screen.getByTestId("subscriptions-detail-action-rail");
    const editButton = screen.getByRole("button", { name: "Edit" });
    expect(rail).not.toContainElement(editButton);
    expect(screen.queryByTestId("subscriptions-detail-kept-status")).not.toBeInTheDocument();
    expect(railButtonLabels(rail)).toEqual(["Exclude from review", "Remove"]);

    fireEvent.click(screen.getByRole("button", { name: "Exclude from review" }));
    expect(keepRail.decision.onClick).toHaveBeenCalledOnce();

    rerender(<SubscriptionDetailPane {...baseProps} actionRail={unkeepRail} />);

    expect(screen.getByTestId("subscriptions-detail-action-rail")).toBe(rail);
    expect(screen.getByRole("button", { name: "Edit" })).toBe(editButton);
    expect(screen.getByTestId("subscriptions-detail-kept-status")).toBeInTheDocument();
    expect(railButtonLabels(rail)).toEqual(["Remove review exclusion", "Remove"]);
  });

  it("places edit beside the name and keeps unsubscribe last without a decision", () => {
    const actionRail = {
      decision: null,
      editLabel: "Edit",
      deleteLabel: "Remove",
      onEdit: vi.fn(),
      onDelete: vi.fn(),
    } satisfies SubscriptionActionRail;

    render(<SubscriptionDetailPane {...baseProps} actionRail={actionRail} />);

    const rail = screen.getByTestId("subscriptions-detail-action-rail");
    const editButton = screen.getByRole("button", { name: "Edit" });
    const activity = screen.getByTestId("subscriptions-detail-activity");
    expect(railButtonLabels(rail)).toEqual(["Remove"]);
    expect(editButton.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rail.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();

    fireEvent.click(editButton);
    fireEvent.click(within(rail).getByRole("button", { name: "Remove" }));

    expect(actionRail.onEdit).toHaveBeenCalledOnce();
    expect(actionRail.onDelete).toHaveBeenCalledOnce();
  });

  it("renders the localized empty label for missing and invalid latest article dates", () => {
    const { rerender } = render(
      <SubscriptionDetailPane {...baseProps} metrics={{ ...metrics, latestArticleAt: null }} />,
    );

    expect(within(getLatestArticleMetricRow()).getByText("No articles fetched")).toBeInTheDocument();
    expect(within(getLatestArticleMetricRow()).queryByText("—")).not.toBeInTheDocument();

    rerender(<SubscriptionDetailPane {...baseProps} metrics={{ ...metrics, latestArticleAt: "not-a-date" }} />);

    expect(within(getLatestArticleMetricRow()).getByText("No articles fetched")).toBeInTheDocument();
    expect(within(getLatestArticleMetricRow()).queryByText("Invalid Date")).not.toBeInTheDocument();
    expect(within(getLatestArticleMetricRow()).queryByText("—")).not.toBeInTheDocument();
  });

  it("pairs the last success with the last failure and shows the consecutive failure count", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: "2026-04-01T09:30:00Z",
          error_kind: "network",
          error_count: 3,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "Fetch error",
          lastAttempt: "Last failed",
          lastSuccess: "Last succeeded",
          errorCount: (count) => `${count} consecutive failures`,
          copyDiagnosticId: "Copy diagnostic number",
          recovery: recoveryLabels,
          retry: "Retry",
          retrying: "Retrying",
          editFeedUrl: "Check feed settings",
          reason: () => "Communication failed.",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
      />,
    );

    const card = screen.getByTestId("subscriptions-fetch-error-detail");
    expect(within(card).getByText(/Last failed: Apr 4, \d{2}:\d{2}/)).toBeInTheDocument();
    expect(within(card).getByText(/Last succeeded: Apr 1, \d{2}:\d{2}/)).toBeInTheDocument();
    expect(within(card).getByText("3 consecutive failures")).toBeInTheDocument();
  });

  it("omits the last success and consecutive count when there is nothing to pair", () => {
    render(
      <SubscriptionDetailPane
        {...baseProps}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={{
          heading: "Fetch error",
          lastAttempt: "Last failed",
          lastSuccess: "Last succeeded",
          errorCount: (count) => `${count} consecutive failures`,
          copyDiagnosticId: "Copy diagnostic number",
          recovery: recoveryLabels,
          retry: "Retry",
          retrying: "Retrying",
          editFeedUrl: "Check feed settings",
          reason: () => "Communication failed.",
          retryOutcome: (kind) => `outcome:${kind}`,
        }}
      />,
    );

    const card = screen.getByTestId("subscriptions-fetch-error-detail");
    expect(within(card).queryByText(/Last succeeded:/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/consecutive failures/)).not.toBeInTheDocument();
  });

  it("keeps the review reason subordinate to the fetch error card", () => {
    const detailCandidate = {
      candidate: null,
      tone: "danger" as const,
      statusLabel: "90日以上未更新",
      reasonBoxBody: "最終更新から120日です。",
    };
    const fetchErrorLabels = {
      heading: "取得エラー",
      lastAttempt: "失敗日時",
      copyDiagnosticId: "診断番号をコピー",
      recovery: recoveryLabels,
      retry: "再取得",
      retrying: "再取得中",
      editFeedUrl: "フィード設定を確認",
      reason: () => "通信に失敗しました。",
      retryOutcome: (kind: string) => `outcome:${kind}`,
    };

    const { rerender } = render(
      <SubscriptionDetailPane
        {...baseProps}
        row={{ ...buildRow(), status: { labelKey: "stale_90d" } }}
        detailCandidate={detailCandidate}
      />,
    );

    expect(screen.getByTestId("feed-detail-reason-box")).toHaveClass("bg-state-danger-surface");

    rerender(
      <SubscriptionDetailPane
        {...baseProps}
        row={{ ...buildRow(), status: { labelKey: "stale_90d" } }}
        detailCandidate={detailCandidate}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
        fetchErrorLabels={fetchErrorLabels}
      />,
    );

    expect(screen.getByTestId("feed-detail-reason-box")).not.toHaveClass("bg-state-danger-surface");
    expect(screen.getByTestId("feed-detail-reason-box")).toHaveClass("bg-surface-1/85");
    expect(screen.getByText("最終更新から120日です。")).toBeInTheDocument();
  });

  it("shows shortened feed and website URLs as link text", () => {
    render(<SubscriptionDetailPane {...baseProps} />);

    const feedLink = screen.getByRole("link", { name: "example.com/feed.xml" });
    expect(feedLink).toHaveAttribute("href", "https://example.com/feed.xml");
    expect(feedLink).toContainElement(screen.getByText("example.com/feed.xml"));

    const contentLink = screen.getByRole("link", { name: "example.com" });
    expect(contentLink).toHaveAttribute("href", "https://example.com");
    expect(contentLink).toContainElement(screen.getByText("example.com"));
  });

  it("reveals the full URL on demand and copies it with feedback", async () => {
    const longSiteUrl = "https://example.com/category/technology/engineering/editorial-systems/weekly-dispatch";
    const row = {
      ...buildRow(),
      feed: buildFeed({
        site_url: longSiteUrl,
        url: "https://example.com/feeds/latest-articles.xml?format=rss&lang=ja",
      }),
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    try {
      render(<SubscriptionDetailPane {...baseProps} row={row} />);
      const settings = screen.getByTestId("subscriptions-detail-settings");

      expect(within(settings).getByRole("link", { name: /^example\.com\/category\/tec/ })).toBeInTheDocument();
      expect(within(settings).queryByText(longSiteUrl)).not.toBeInTheDocument();

      const showFull = within(settings).getByRole("button", { name: "Show full Content URL" });
      fireEvent.click(showFull);

      expect(showFull).toHaveAttribute("aria-expanded", "true");
      expect(within(settings).getByRole("button", { name: "Show shortened Content URL" })).toBe(showFull);
      expect(within(settings).getByText(longSiteUrl)).toBeVisible();

      fireEvent.click(within(settings).getByRole("button", { name: "Copy website URL" }));

      await waitFor(() => expect(within(settings).getByText("Website URL copied")).toBeInTheDocument());
      expect(writeText).toHaveBeenCalledWith(longSiteUrl);
    } finally {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("shows a non-http feed URL as plain shortened text without an external link", () => {
    const row = {
      ...buildRow(),
      feed: buildFeed({ url: "ftp://example.com/feed.xml", site_url: "" }),
    };
    render(<SubscriptionDetailPane {...baseProps} row={row} />);
    const settings = screen.getByTestId("subscriptions-detail-settings");

    expect(within(settings).queryByRole("link")).toBeNull();
    expect(within(settings).getByText("example.com/feed.xml")).toBeInTheDocument();
    expect(within(settings).queryByText("Content URL")).not.toBeInTheDocument();
  });

  it("reports a failed URL copy without changing the row", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    try {
      render(<SubscriptionDetailPane {...baseProps} />);
      const settings = screen.getByTestId("subscriptions-detail-settings");
      fireEvent.click(within(settings).getByRole("button", { name: "Copy feed URL" }));

      await waitFor(() => expect(within(settings).getByText("Could not copy the feed URL")).toBeInTheDocument());
      expect(writeText).toHaveBeenCalledWith("https://example.com/feed.xml");
    } finally {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("offers a back-to-list button scoped to the narrow layout", () => {
    const onBackToList = vi.fn();
    render(<SubscriptionDetailPane {...baseProps} backToListLabel="Back to list" onBackToList={onBackToList} />);

    const button = screen.getByRole("button", { name: "Back to list" });
    expect(button.closest("div")).toHaveClass("lg:hidden");

    fireEvent.click(button);

    expect(onBackToList).toHaveBeenCalledOnce();
  });

  it("omits the back-to-list button when no handler is wired", () => {
    render(<SubscriptionDetailPane {...baseProps} />);

    expect(screen.queryByRole("button", { name: "Back to list" })).not.toBeInTheDocument();
  });

  it("keeps the back-to-list button available on an empty narrow detail pane", () => {
    const onBackToList = vi.fn();
    render(
      <SubscriptionDetailPane
        {...baseProps}
        row={null}
        metrics={null}
        detailCandidate={null}
        backToListLabel="Back to list"
        onBackToList={onBackToList}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Back to list" }));

    expect(onBackToList).toHaveBeenCalledOnce();
    expect(screen.getByText("Select a subscription")).toBeInTheDocument();
  });

  it("orders the fetch error reason and retry before activity and keeps unsubscribe at the bottom", () => {
    const actionRail = {
      decision: null,
      editLabel: "Edit",
      deleteLabel: "Unsubscribe",
      onEdit: vi.fn(),
      onDelete: vi.fn(),
    } satisfies SubscriptionActionRail;
    render(
      <SubscriptionDetailPane
        {...baseProps}
        actionRail={actionRail}
        fetchError={{
          feed_id: "feed-1",
          last_attempt_at: "2026-04-04T12:00:00Z",
          last_success_at: null,
          error_kind: "network",
          error_count: 1,
          diagnostic_id: null,
        }}
      />,
    );

    const errorCard = screen.getByTestId("subscriptions-fetch-error-detail");
    const activity = screen.getByTestId("subscriptions-detail-activity");
    const settings = screen.getByTestId("subscriptions-detail-settings");
    const rail = screen.getByTestId("subscriptions-detail-action-rail");

    expect(errorCard.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(activity.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(settings.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(errorCard).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(within(activity).queryByRole("button", { name: /reload/i })).not.toBeInTheDocument();
    expect(within(rail).getByRole("button", { name: "Unsubscribe" })).toBeInTheDocument();
  });

  it("keeps the normal reload action secondary inside the activity section", () => {
    render(<SubscriptionDetailPane {...baseProps} reloadFeedLabel="Reload feed" />);

    const activity = screen.getByTestId("subscriptions-detail-activity");
    const reload = within(activity).getByRole("button", { name: "Reload feed" });

    expect(reload).toHaveClass("text-foreground-soft");
    expect(screen.queryByTestId("subscriptions-fetch-error-detail")).not.toBeInTheDocument();
  });

  it("shows the overloaded badge for 90 recent articles with 100 unread and not for 89", () => {
    const overloadedRow = { ...buildRow(), feed: buildFeed({ unread_count: 100 }) };

    const { rerender } = render(
      <SubscriptionDetailPane {...baseProps} row={overloadedRow} metrics={{ ...metrics, recentArticleCount: 90 }} />,
    );

    expect(screen.getByTestId("subscriptions-detail-overloaded-badge")).toHaveTextContent("Can't keep up");

    rerender(
      <SubscriptionDetailPane {...baseProps} row={overloadedRow} metrics={{ ...metrics, recentArticleCount: 89 }} />,
    );

    expect(screen.queryByTestId("subscriptions-detail-overloaded-badge")).not.toBeInTheDocument();
  });
});
