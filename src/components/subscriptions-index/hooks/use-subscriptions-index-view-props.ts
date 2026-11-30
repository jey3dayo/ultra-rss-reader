import type { ComponentProps, RefObject } from "react";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type {
  ArticleDto,
  FeedArticleSummaryDto,
  FeedDto,
  FolderDto,
  LocalFeedSyncStatusDto,
  RemoteFeedSyncStatusDto,
} from "@/api/tauri-commands";
import type { FeedRetryOutcomeKind } from "@/hooks/use-local-feed-sync-statuses";
import { readMatchMedia } from "@/lib/runtime/match-media-listener";
import {
  buildFolderNameByIdMap,
  buildSubscriptionReviewCandidates,
  resolveSubscriptionReviewReasonFactTranslationKey,
  resolveSubscriptionReviewSummaryTranslationKey,
} from "@/lib/subscriptions/subscription-review-candidates";
import {
  resolveSubscriptionUpdatePace,
  SUBSCRIPTION_OVERLOADED_RECENT_ARTICLE_THRESHOLD,
  SUBSCRIPTION_OVERLOADED_UNREAD_THRESHOLD,
  SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS,
} from "@/lib/subscriptions/subscription-update-frequency";
import {
  buildFeedArticleSummaryMap,
  buildSubscriptionDetailCandidate,
  buildSubscriptionListGroups,
  buildSubscriptionListRows,
  buildSubscriptionReviewCandidateMap,
  resolveSelectedSubscriptionCandidate,
  resolveSelectedSubscriptionDetailMetrics,
  resolveSelectedSubscriptionDisplayModeLabel,
  resolveSubscriptionsInventoryHeading,
} from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionDetailCandidate } from "@/lib/subscriptions/subscriptions-index.types";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";
import { useBulkUnsubscribeStore } from "@/stores/bulk-unsubscribe-store";
import type { SubscriptionsBulkRunStatus } from "../subscriptions-bulk-run-status";
import type { SubscriptionsIndexPageView } from "../subscriptions-index-page-view";
import { useSubscriptionsIndexState } from "../use-subscriptions-index-state";
import {
  attachLocalFeedFetchErrors,
  attachRemoteFeedFetchFailures,
  buildSubscriptionsEmptyLabel,
  resolveSubscriptionsEmptyExceptionLabel,
} from "./subscriptions-index-fetch-error-summary";
import {
  buildSubscriptionsFilterBarModel,
  resolveSubscriptionsFetchStatuses,
} from "./subscriptions-index-filter-options";
import { isQueryUnavailable, type QueryLoadState, resolveListLoadState } from "./subscriptions-index-load-state";
import { useSubscriptionActionRail } from "./use-subscription-action-rail";
import { useSubscriptionsKeptBanner } from "./use-subscriptions-kept-banner";

type SubscriptionsIndexPageViewProps = ComponentProps<typeof SubscriptionsIndexPageView>;

type UseSubscriptionsIndexViewPropsParams = {
  feeds: FeedDto[];
  folders: FolderDto[];
  accountArticles: ArticleDto[];
  feedArticleSummaries: FeedArticleSummaryDto[];
  reviewClock: Date;
  viewportHeight: number;
  viewportWidth: number;
  workspaceScrollRef: RefObject<HTMLDivElement | null>;
  scopedIndexReturnState: SubscriptionsWorkspaceReturnState | null;
  selectedAccountId: string | null;
  isLocalAccount: boolean;
  isAccountSyncEnabled: boolean;
  feedSyncStatuses: LocalFeedSyncStatusDto[] | undefined;
  feedSyncStatusesPending: boolean;
  feedSyncStatusesError: boolean;
  isFreshRssAccount: boolean;
  remoteFeedSyncStatuses: RemoteFeedSyncStatusDto[] | undefined;
  remoteFeedSyncStatusesPending: boolean;
  remoteFeedSyncStatusesError: boolean;
  feedLoad: QueryLoadState;
  summaryLoad: QueryLoadState;
  rowsPending: boolean;
  onRetryFeed: (feedId: string) => void;
  retryOutcomeFor: (feedId: string) => FeedRetryOutcomeKind | null;
  onEditFeed: (feedId: string) => void;
  isRetryingFeed: (feedId: string) => boolean;
  onCopyDiagnosticId: (diagnosticId: string) => void;
  onCopyFeedUrl: (feedUrl: string) => void;
  onCopyContentUrl: (url: string) => void;
  setDeleteTargetFeed: (feed: FeedDto | null) => void;
  setEditTargetFeed: (feed: FeedDto | null) => void;
  onRequestBulkUnsubscribe: () => void;
  onShowBulkUnsubscribeRun: () => void;
  onRequestResetKept: (keptCount: number) => void;
  onAddFeed?: () => void;
  bulkToggleRef: RefObject<HTMLButtonElement | null>;
  listHeadingRef: RefObject<HTMLHeadingElement | null>;
};

function resolveReloadFeedLabel(isLocalAccount: boolean, isFreshRssAccount: boolean, label: string) {
  if (isLocalAccount || isFreshRssAccount) return label;
  return undefined;
}

export function useSubscriptionsIndexViewProps({
  feeds,
  folders,
  accountArticles,
  feedArticleSummaries,
  reviewClock,
  viewportHeight,
  viewportWidth,
  workspaceScrollRef,
  scopedIndexReturnState,
  selectedAccountId,
  isLocalAccount,
  isAccountSyncEnabled,
  feedSyncStatuses,
  feedSyncStatusesPending,
  feedSyncStatusesError,
  isFreshRssAccount,
  remoteFeedSyncStatuses,
  remoteFeedSyncStatusesPending,
  remoteFeedSyncStatusesError,
  feedLoad,
  summaryLoad,
  rowsPending,
  onRetryFeed,
  retryOutcomeFor,
  onEditFeed,
  isRetryingFeed,
  onCopyDiagnosticId,
  onCopyFeedUrl,
  onCopyContentUrl,
  setDeleteTargetFeed,
  setEditTargetFeed,
  onRequestBulkUnsubscribe,
  onShowBulkUnsubscribeRun,
  onRequestResetKept,
  onAddFeed,
  bulkToggleRef,
  listHeadingRef,
}: UseSubscriptionsIndexViewPropsParams) {
  const { t, i18n } = useTranslation("subscriptions");
  const { t: tr } = useTranslation("reader");

  const candidates = useMemo(
    () =>
      buildSubscriptionReviewCandidates({
        feeds,
        folders,
        feedArticleSummaries,
        now: reviewClock,
        isLocalAccount,
        isAccountSyncEnabled,
      }),
    [feedArticleSummaries, feeds, folders, isAccountSyncEnabled, isLocalAccount, reviewClock],
  );

  const candidateMap = useMemo(() => buildSubscriptionReviewCandidateMap(candidates), [candidates]);
  const feedArticleSummaryMap = useMemo(() => buildFeedArticleSummaryMap(feedArticleSummaries), [feedArticleSummaries]);
  const folderNameById = useMemo(() => buildFolderNameByIdMap(folders), [folders]);
  const rows = useMemo(
    () =>
      attachRemoteFeedFetchFailures(
        attachLocalFeedFetchErrors(
          buildSubscriptionListRows({ feeds, candidateMap, feedArticleSummaryMap, folderNameById }),
          feeds,
          feedSyncStatuses,
          isLocalAccount,
        ),
        feeds,
        remoteFeedSyncStatuses,
        isFreshRssAccount,
      ),
    [
      candidateMap,
      feedArticleSummaryMap,
      feedSyncStatuses,
      feeds,
      folderNameById,
      isFreshRssAccount,
      isLocalAccount,
      remoteFeedSyncStatuses,
    ],
  );

  const state = useSubscriptionsIndexState(rows, {
    accountId: selectedAccountId,
    initialSummaryFilter: scopedIndexReturnState?.activeSummaryFilter,
    initialSelectedFeedId: scopedIndexReturnState?.selectedFeedId,
    initialExpandedGroups: scopedIndexReturnState?.expandedGroups,
    initialSearchQuery: scopedIndexReturnState?.searchQuery,
    noFolderLabel: t("meta_folder_none"),
    initialListScrollState: scopedIndexReturnState?.listScrollTop,
    viewportHeight,
    viewportWidth,
    selectionReady: !rowsPending,
  });
  const bulkRun = useBulkUnsubscribeStore((store) => store.run);
  const bulkRunActive = useBulkUnsubscribeStore((store) => store.runActive);
  const bulkRunAccountId = useBulkUnsubscribeStore((store) => store.request?.accountId ?? null);
  const bulkRunStatus: SubscriptionsBulkRunStatus | null =
    bulkRunActive && bulkRun.phase === "running" && bulkRunAccountId === selectedAccountId
      ? {
          done: bulkRun.rows.filter((row) => row.status === "done" || row.status === "failed").length,
          total: bulkRun.snapshot.length,
          waitingForSync: bulkRun.waitingForSync,
          stopRequested: bulkRun.stopRequested,
          labels: {
            status: (done, total) => t("bulk_run_status", { done, total }),
            waiting: t("bulk_dialog_waiting_for_sync"),
            showDetails: t("bulk_run_show_details"),
            stop: t("bulk_dialog_stop"),
            stopping: t("bulk_dialog_stopping"),
          },
          onStop: () => useBulkUnsubscribeStore.getState().requestStop(),
          onShowDetails: onShowBulkUnsubscribeRun,
        }
      : null;
  const scrollRegionRef = useRef<HTMLDivElement | null>(null);
  const preservePendingScroll = rowsPending && scopedIndexReturnState !== null;
  const captureState = (): SubscriptionsWorkspaceReturnState => ({
    accountId: selectedAccountId,
    activeSummaryFilter: state.activeSummaryFilter,
    selectedFeedId: state.selectedFeedId,
    expandedGroups: state.expandedGroups,
    listScrollTop: {
      ...state.listScrollState,
      ...(preservePendingScroll ? {} : { viewportWidth }),
      scrollTop: Math.max(
        0,
        preservePendingScroll
          ? state.listScrollState.scrollTop
          : ((viewportWidth < 1024 ? workspaceScrollRef.current : scrollRegionRef.current)?.scrollTop ??
              state.listScrollState.scrollTop),
      ),
    },
    searchQuery: state.searchQuery,
  });
  const selectedMetrics = resolveSelectedSubscriptionDetailMetrics({
    selectedRow: state.selectedRow,
    articles: accountArticles,
    feedArticleSummaryMap,
  });
  const selectedCandidate = resolveSelectedSubscriptionCandidate({ selectedRow: state.selectedRow, candidateMap });
  const selectedDetailCandidate = useMemo<SubscriptionDetailCandidate | null>(
    () =>
      buildSubscriptionDetailCandidate({
        selectedRow: state.selectedRow,
        selectedCandidate,
        labels: {
          statusLabel: (labelKey) => t(`status_${labelKey}`),
          summaryText: (summaryKey) => t(resolveSubscriptionReviewSummaryTranslationKey(summaryKey)),
          reasonFact: (fact) => t(resolveSubscriptionReviewReasonFactTranslationKey(fact.key), { count: fact.value }),
          reasonLabel: (reasonKey, staleDays) =>
            reasonKey === "no_articles" ? t("reason_no_articles") : t(`reason_${reasonKey}`, { count: staleDays ?? 0 }),
        },
      }),
    [selectedCandidate, state.selectedRow, t],
  );

  const selectedDisplayModeLabel = resolveSelectedSubscriptionDisplayModeLabel({
    selectedRow: state.selectedRow,
    labels: {
      default: tr("display_mode_default"),
      standard: tr("display_mode_standard"),
      preview: tr("display_mode_preview"),
    },
  });

  const groupedRows = useMemo(
    () => buildSubscriptionListGroups(state.visibleRows, t("meta_folder_none")),
    [state.visibleRows, t],
  );

  const filterBar = buildSubscriptionsFilterBarModel({
    rows,
    keptFeedIds: state.keptFeedIds,
    activeSummaryFilter: state.activeSummaryFilter,
    accountSelected: selectedAccountId !== null,
    feeds: feedLoad,
    summaries: summaryLoad,
    fetchStatuses: resolveSubscriptionsFetchStatuses({
      isLocalAccount,
      local: {
        hasData: feedSyncStatuses !== undefined,
        pending: feedSyncStatusesPending,
        error: feedSyncStatusesError,
      },
      isFreshRssAccount,
      remote: {
        hasData: remoteFeedSyncStatuses !== undefined,
        pending: remoteFeedSyncStatusesPending,
        error: remoteFeedSyncStatusesError,
      },
    }),
    labels: {
      group: t("summary_region_label"),
      all: t("summary_total"),
      stale: t("summary_stale"),
      frequent: t("summary_frequent"),
      frequentCriteria: t("summary_frequent_criteria", {
        days: SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS,
        threshold: SUBSCRIPTION_OVERLOADED_RECENT_ARTICLE_THRESHOLD,
        unread: SUBSCRIPTION_OVERLOADED_UNREAD_THRESHOLD,
      }),
      fetchErrors: t("summary_fetch_errors"),
    },
  });
  const inventoryHeading = resolveSubscriptionsInventoryHeading({
    activeSummaryFilter: state.activeSummaryFilter,
    filterOptions: filterBar.options,
    defaultHeading: t("inventory_heading"),
  });

  const actionRail = useSubscriptionActionRail({
    selectedRow: state.selectedRow,
    keptFeedIds: state.keptFeedIds,
    markSelectedFeedKept: state.markSelectedFeedKept,
    unkeepFeed: state.unkeepFeed,
    setDeleteTargetFeed,
    setEditTargetFeed,
  });

  const keptBanner = useSubscriptionsKeptBanner({
    activeSummaryFilter: state.activeSummaryFilter,
    showKept: state.showKept,
    hiddenKeptCount: state.hiddenKeptCount,
    existingKeptCount: state.existingKeptCount,
    onToggleShowKept: state.toggleShowKept,
    onRequestReset: onRequestResetKept,
  });

  const searchCondition =
    state.searchQuery.length > 0
      ? {
          label: t("search_condition", { query: state.searchQuery }),
          clearLabel: t("search_clear"),
          onClear: () => state.setSearchQuery(""),
        }
      : null;

  const viewProps = {
    filterBar,
    inventoryHeading,
    detailHeading: t("detail_heading"),
    groups: groupedRows,
    selectedFeedId: state.selectedFeedId,
    selectedRow: state.selectedRow,
    selectedMetrics,
    selectedDetailCandidate,
    selectedFetchError: state.selectedRow?.fetchError ?? null,
    selectedRemoteFetchFailure: state.selectedRow?.remoteFetchFailure ?? null,
    remoteFetchFailureLabels: {
      heading: t("detail_remote_fetch_error_heading"),
      body: t("detail_remote_fetch_error_body"),
      lastSuccess: t("detail_remote_fetch_error_last_success"),
    },
    fetchErrorLabels: {
      heading: t("detail_fetch_error_heading"),
      lastAttempt: t("detail_fetch_error_last_failed"),
      lastSuccess: t("detail_fetch_error_last_success"),
      errorCount: (count: number) => t("detail_fetch_error_consecutive_failures", { count }),
      copyDiagnosticId: t("detail_fetch_error_copy_diagnostic_id"),
      retry: t("detail_fetch_error_retry"),
      retrying: t("detail_fetch_error_retrying"),
      retryOutcome: (kind: FeedRetryOutcomeKind) => {
        switch (kind) {
          case "succeeded":
            return t("fetch_error_retry_succeeded");
          case "busy":
            return t("fetch_error_retry_busy");
          case "incomplete":
            return t("fetch_error_retry_incomplete");
          case "failed":
            return t("detail_fetch_error_retry_failed");
          case "refresh-failed":
            return t("fetch_error_refresh_failed");
        }
      },
      editFeedUrl: t("detail_fetch_error_edit_feed_url"),
      urlChangeGuidance: t("detail_fetch_error_url_change_guidance"),
      reason: (kind: NonNullable<LocalFeedSyncStatusDto["error_kind"]>) => t(`fetch_error_reason_${kind}`),
    },
    selectedRetryOutcome: state.selectedRow ? retryOutcomeFor(state.selectedRow.feed.id) : null,
    reloadFeedLabel: resolveReloadFeedLabel(isLocalAccount, isFreshRssAccount, t("detail_feed_reload")),
    onRetryFeed,
    onEditFeed: () => {
      if (state.selectedRow) onEditFeed(state.selectedRow.feed.id);
    },
    isRetryingFeed,
    onCopyDiagnosticId,
    onCopyFeedUrl,
    copyFeedUrlLabel: t("detail_feed_url_copy"),
    onCopyContentUrl,
    copyContentUrlLabel: t("detail_content_url_copy"),
    backToListLabel: t("detail_back_to_list"),
    onBackToList: () => {
      const heading = listHeadingRef.current;
      if (!heading) {
        return;
      }
      if (typeof heading.scrollIntoView === "function") {
        const reducedMotion = readMatchMedia("(prefers-reduced-motion: reduce)")?.matches ?? false;
        heading.scrollIntoView({ block: "start", behavior: reducedMotion ? "instant" : "smooth" });
      }
      heading.focus({ preventScroll: true });
    },
    listLoadState: resolveListLoadState({
      accountSelected: selectedAccountId !== null,
      rowsPending,
      feeds: feedLoad,
      labels: { loading: t("list_loading"), failure: t("list_load_failed"), retry: t("load_retry") },
    }),
    summaryLoadFailure: summaryLoad.error
      ? {
          message: t("summary_load_failed"),
          retryLabel: t("load_retry"),
          retrying: summaryLoad.fetching,
          onRetry: summaryLoad.retry,
        }
      : null,
    emptyLabel: buildSubscriptionsEmptyLabel({
      exceptionLabel: resolveSubscriptionsEmptyExceptionLabel(
        state.activeSummaryFilter,
        filterBar.options.find((option) => option.filterKey === "fetch_errors")?.count ?? null,
        isQueryUnavailable(summaryLoad),
        {
          fetchErrorsUnknown: t("summary_fetch_errors_unknown"),
          fetchErrorsEmpty: t("summary_fetch_errors_empty"),
          summariesUnavailable: t("empty_summary_unavailable"),
        },
      ),
      activeSummaryFilter: state.activeSummaryFilter,
      filterLabel: filterBar.options.find((option) => option.isActive)?.label ?? "",
      searchQuery: state.searchQuery,
      labels: {
        default: t("empty"),
        filterAndSearch: (filter, query) => t("empty_for_filter_and_search", { filter, query }),
        searchOnly: (query) => t("empty_for_search", { query }),
        filterOnly: (filter) => t("empty_for_filter", { filter }),
      },
    }),
    emptyShowAllLabel: t("empty_show_all"),
    searchQuery: state.searchQuery,
    searchLabel: t("search_label"),
    searchPlaceholder: t("search_placeholder"),
    searchClearLabel: t("search_clear"),
    addFeedLabel: tr("add_feed"),
    detailEmptyLabel: t("detail_empty"),
    statusLabels: {
      attention_30d: t("status_attention_30d"),
      stale_90d: t("status_stale_90d"),
      quiet_no_unread: t("status_quiet_no_unread"),
      no_articles: t("status_no_articles"),
    },
    reasonTooltipLabels: {
      no_articles_yet: t("tooltip_reason_no_articles_yet"),
      no_articles: t("tooltip_reason_no_articles"),
      attention_30d: t("tooltip_reason_attention_30d"),
      stale_90d: t("tooltip_reason_stale_90d"),
      quiet_no_unread: t("tooltip_reason_quiet_no_unread"),
      fetch_error: t("status_fetch_error"),
      remote_fetch_error: t("status_remote_fetch_error"),
    },
    fetchErrorLabel: t("status_fetch_error"),
    remoteFetchFailureLabel: t("status_remote_fetch_error"),
    formatUnreadCountLabel: (count) => t("meta_unread_count", { count }),
    latestArticleLabels: {
      srPrefix: t("meta_latest_article_label"),
      none: t("meta_latest_article_none"),
      formatDaysAgo: (days) =>
        days === 0 ? t("meta_latest_article_today") : t("meta_latest_article_days_ago", { count: days }),
    },
    dateLocale: i18n.language,
    folderLabel: t("folder"),
    folderNoneLabel: t("meta_folder_none"),
    listScrollResetKey: state.listScrollResetKey,
    listScrollTop: state.listScrollTop,
    feedScrollRequest: state.feedScrollRequest,
    scrollRegionRef,
    workspaceScrollRef,
    viewportWidth,
    scrollReady: !rowsPending || (!feedLoad.pending && !feedLoad.error && feeds.length === 0),
    kept: { feedIds: state.keptFeedIds, chipLabel: t("kept_chip") },
    keptBanner,
    searchCondition,
    listHeadingRef,
    bulkSelection: {
      mode: state.bulkSelectionMode,
      checkedFeedIds: state.checkedFeedIds,
      checkedCount: state.checkedCount,
      hiddenCheckedCount: state.hiddenCheckedCount,
      allVisibleCheckState: state.allVisibleCheckState,
      skippedKeptCount: state.skippedKeptCount,
      toggleButtonRef: bulkToggleRef,
      labels: {
        start: t("bulk_select_start"),
        end: t("bulk_select_end"),
        selectAllVisible: (count) => t("bulk_select_all_visible", { count }),
        selectAllVisibleAria: t("bulk_select_all_visible_aria"),
        skippedKept: (count) => t("bulk_skipped_kept", { count }),
        rowSelectAria: (title) => t("bulk_row_select_aria", { title }),
        selectedCount: (count) => t("bulk_selected_count", { count }),
        selectedCountHidden: (count, hidden) => t("bulk_selected_count_hidden", { count, hidden }),
        unsubscribeAction: t("bulk_unsubscribe_action"),
      },
      onStart: state.startBulkSelection,
      onEnd: state.endBulkSelection,
      onToggleFeed: state.toggleFeedChecked,
      onToggleAllVisible: state.toggleAllVisibleChecked,
      onRequestUnsubscribe: onRequestBulkUnsubscribe,
    },
    bulkRunStatus,
    latestArticleLabel: t("latest_article"),
    latestArticleEmptyLabel: t("meta_latest_article_none"),
    updateFrequencyLabel: t("update_frequency"),
    formatUpdateFrequencyValue: (recentArticleCount) => {
      const pace = resolveSubscriptionUpdatePace(recentArticleCount);
      if (pace.unit === "none") {
        return t("update_frequency_value_none", { days: SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS });
      }
      return t(`update_frequency_value_per_${pace.unit}`, {
        count: pace.count,
        total: recentArticleCount,
        days: SUBSCRIPTION_UPDATE_FREQUENCY_WINDOW_DAYS,
      });
    },
    overloadedBadgeLabel: t("update_frequency_overloaded_badge"),
    unreadCountLabel: t("unread_count"),
    starredCountLabel: t("starred_count"),
    reasonHeading: t("detail_reason_heading"),
    recentArticlesHeading: t("detail_recent_articles"),
    feedUrlLabel: t("detail_feed_url"),
    contentUrlLabel: t("detail_content_url"),
    displayModeLabel: tr("display_mode"),
    displayModeValue: selectedDisplayModeLabel,
    actionRail,
    isGroupExpanded: state.isGroupExpanded,
    onSelectSummaryFilter: state.setActiveSummaryFilter,
    onSelectFeed: state.setSelectedFeedId,
    onListScrollTopChange: state.setListScrollTop,
    onSearchQueryChange: state.setSearchQuery,
    onToggleGroup: state.toggleGroup,
    onAddFeed,
  } satisfies SubscriptionsIndexPageViewProps;
  const bulk: {
    selectionMode: boolean;
    targets: typeof state.bulkTargets;
    applyResult: typeof state.applyBulkUnsubscribeResult;
    endSelection: () => void;
  } = {
    selectionMode: state.bulkSelectionMode,
    targets: state.bulkTargets,
    applyResult: state.applyBulkUnsubscribeResult,
    endSelection: state.endBulkSelection,
  };
  const search = {
    active: state.searchQuery.length > 0,
    clear: () => state.setSearchQuery(""),
  };
  return {
    viewProps,
    captureState,
    search,
    navigateToSummaryFilter: state.navigateToSummaryFilter,
    navigateToFeed: state.navigateToFeed,
    purgeUnsubscribedFeed: state.purgeUnsubscribedFeed,
    collapseKept: state.collapseKept,
    bulk,
  };
}
