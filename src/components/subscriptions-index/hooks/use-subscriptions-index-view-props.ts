import type { ComponentProps, RefObject } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ArticleDto,
  FeedArticleSummaryDto,
  FeedDto,
  FolderDto,
  LocalFeedSyncStatusDto,
  RemoteFeedSyncStatusDto,
} from "@/api/tauri-commands";
import type { FeedRetryOutcomeFor } from "@/hooks/use-local-feed-sync-statuses";
import {
  buildFolderNameByIdMap,
  buildSubscriptionReviewCandidates,
} from "@/lib/subscriptions/subscription-review-candidates";
import {
  buildFeedArticleSummaryMap,
  buildSubscriptionListRows,
  buildSubscriptionReviewCandidateMap,
} from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";
import { useBulkUnsubscribeStore } from "@/stores/bulk-unsubscribe-store";
import { useSubscriptionTags } from "../subscription-tags";
import type { SubscriptionsBulkRunStatus } from "../subscriptions-bulk-run-status";
import type { SubscriptionsIndexPageView, SubscriptionsNarrowPane } from "../subscriptions-index-page-view";
import { SUBSCRIPTIONS_TWO_PANE_BREAKPOINT_PX } from "../subscriptions-list-layout";
import { useSubscriptionsIndexState } from "../use-subscriptions-index-state";
import {
  buildSubscriptionsIndexDetailViewProps,
  useSubscriptionsIndexSelectedDetail,
} from "./subscriptions-index-detail-view-props";
import { attachLocalFeedFetchErrors, attachRemoteFeedFetchFailures } from "./subscriptions-index-fetch-error-summary";
import {
  buildSubscriptionsIndexListFilterProps,
  buildSubscriptionsIndexListViewProps,
} from "./subscriptions-index-list-view-props";
import type { QueryLoadState } from "./subscriptions-index-load-state";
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
  retryOutcomeFor: FeedRetryOutcomeFor;
  onEditFeed: (feedId: string) => void;
  isRetryingFeed: (feedId: string) => boolean;
  onCopyDiagnosticId: (diagnosticId: string) => void;
  setDeleteTargetFeed: (feed: FeedDto | null) => void;
  setEditTargetFeed: (feed: FeedDto | null) => void;
  onRequestBulkUnsubscribe: () => void;
  onShowBulkUnsubscribeRun: () => void;
  onRequestResetKept: (keptCount: number) => void;
  onAddFeed?: () => void;
  bulkToggleRef: RefObject<HTMLButtonElement | null>;
  listHeadingRef: RefObject<HTMLHeadingElement | null>;
};

export function useSubscriptionsIndexViewProps({
  feeds,
  folders,
  accountArticles,
  feedArticleSummaries,
  reviewClock,
  viewportHeight,
  viewportWidth,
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
  rowsPending: accountRowsPending,
  onRetryFeed,
  retryOutcomeFor,
  onEditFeed,
  isRetryingFeed,
  onCopyDiagnosticId,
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

  const tags = useSubscriptionTags(selectedAccountId, rows, scopedIndexReturnState?.tagFilters);
  const rowsPending =
    accountRowsPending || ((tags.filters.tagIds.length > 0 || !!tags.filters.untagged) && tags.loading);
  const state = useSubscriptionsIndexState(tags.scopedRows, {
    accountRows: rows,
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
  const listPaneRef = useRef<HTMLElement | null>(null);
  const detailPaneRef = useRef<HTMLElement | null>(null);
  const isNarrow = viewportWidth < SUBSCRIPTIONS_TWO_PANE_BREAKPOINT_PX;
  const [narrowPane, setNarrowPane] = useState<SubscriptionsNarrowPane>("list");
  const [navigationDetailRequest, setNavigationDetailRequest] = useState<{
    feedId: string;
    sequence: number;
  } | null>(null);
  const navigationDetailSequenceRef = useRef(0);
  const savedListScrollTopRef = useRef(state.listScrollTop);
  const isListPaneHidden = isNarrow && narrowPane === "detail";
  const setListScrollTop = state.setListScrollTop;

  const captureVisibleListScrollTop = () => {
    if (isListPaneHidden) {
      return;
    }
    const domScrollTop = scrollRegionRef.current?.scrollTop;
    if (typeof domScrollTop !== "number" || !Number.isFinite(domScrollTop)) {
      return;
    }
    const nextScrollTop = Math.max(0, domScrollTop);
    savedListScrollTopRef.current = nextScrollTop;
    setListScrollTop(nextScrollTop);
  };

  const handleListScrollTopChange = (scrollTop: number) => {
    if (isListPaneHidden) {
      return;
    }
    const nextScrollTop = Math.max(0, scrollTop);
    savedListScrollTopRef.current = nextScrollTop;
    setListScrollTop(nextScrollTop);
  };

  const handleActivateFeed = () => {
    if (!isNarrow) {
      return;
    }
    captureVisibleListScrollTop();
    setNavigationDetailRequest(null);
    setNarrowPane("detail");
  };

  const handleBackToList = () => {
    setNavigationDetailRequest(null);
    setNarrowPane("list");
  };

  const captureVisibleListScrollTopRef = useRef(captureVisibleListScrollTop);
  useLayoutEffect(() => {
    captureVisibleListScrollTopRef.current = captureVisibleListScrollTop;
  });

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= SUBSCRIPTIONS_TWO_PANE_BREAKPOINT_PX) {
        return;
      }
      const activeElement = document.activeElement;
      if (activeElement instanceof Node && detailPaneRef.current?.contains(activeElement)) {
        captureVisibleListScrollTopRef.current();
        setNarrowPane("detail");
        return;
      }
      if (activeElement instanceof Node && listPaneRef.current?.contains(activeElement)) {
        setNarrowPane("list");
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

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
          : isListPaneHidden
            ? savedListScrollTopRef.current
            : (scrollRegionRef.current?.scrollTop ?? savedListScrollTopRef.current),
      ),
    },
    searchQuery: state.searchQuery,
    tagFilters: tags.filters,
  });
  const { selectedMetrics, selectedDetailCandidate } = useSubscriptionsIndexSelectedDetail({
    selectedRow: state.selectedRow,
    articles: accountArticles,
    feedArticleSummaryMap,
    candidateMap,
    t,
  });

  const { filterBar, inventoryHeading } = buildSubscriptionsIndexListFilterProps({
    rows: tags.scopedRows,
    keptFeedIds: state.keptFeedIds,
    activeSummaryFilter: state.activeSummaryFilter,
    selectedAccountId,
    isLocalAccount,
    isFreshRssAccount,
    feedSyncStatuses,
    feedSyncStatusesPending,
    feedSyncStatusesError,
    remoteFeedSyncStatuses,
    remoteFeedSyncStatusesPending,
    remoteFeedSyncStatusesError,
    feedLoad,
    summaryLoad,
    t,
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

  const detailViewProps = buildSubscriptionsIndexDetailViewProps({
    t,
    tr,
    selectedRow: state.selectedRow,
    isLocalAccount,
    isFreshRssAccount,
    retryOutcomeFor,
    onRetryFeed,
    onEditFeed,
    isRetryingFeed,
    onCopyDiagnosticId,
  });
  const listViewProps = buildSubscriptionsIndexListViewProps({
    filterBar,
    activeSummaryFilter: state.activeSummaryFilter,
    searchQuery: state.searchQuery,
    selectedAccountId,
    rowsPending,
    feedLoad,
    summaryLoad,
    dateLocale: i18n.language,
    t,
    tr,
  });

  const viewProps = {
    filterBar,
    inventoryHeading,
    groups: state.groupedRows,
    selectedFeedId: state.selectedFeedId,
    selectedRow: state.selectedRow,
    selectedMetrics,
    selectedDetailCandidate,
    ...detailViewProps,
    ...listViewProps,
    searchQuery: state.searchQuery,
    listScrollResetKey: state.listScrollResetKey,
    listScrollTop: state.listScrollTop,
    feedScrollRequest: state.feedScrollRequest,
    scrollRegionRef,
    viewportWidth,
    scrollReady: !rowsPending || (!feedLoad.pending && !feedLoad.error && feeds.length === 0),
    narrowPane,
    listPaneRef,
    detailPaneRef,
    navigationDetailRequest,
    pendingNavigationFeedId: state.pendingFeedNavigationFeedId,
    savedListScrollTopRef,
    onActivateFeed: handleActivateFeed,
    onBackToList: handleBackToList,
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
      visibleSelectableCount: state.visibleSelectableCount,
      matchingSelectableCount: state.matchingSelectableCount,
      skippedKeptCount: state.skippedKeptCount,
      toggleButtonRef: bulkToggleRef,
      labels: {
        start: t("bulk_select_start"),
        end: t("bulk_select_end"),
        selectAllVisible: (count) => t("bulk_select_all_visible", { count }),
        selectAllVisibleAria: t("bulk_select_all_visible_aria"),
        selectAllMatching: (count) =>
          t(
            state.searchQuery.trim().length > 0 ? "bulk_select_all_search_results" : "bulk_select_all_filtered_results",
            {
              count,
            },
          ),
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
      onSelectAllMatching: state.selectAllMatchingChecked,
      onRequestUnsubscribe: onRequestBulkUnsubscribe,
    },
    bulkRunStatus,
    actionRail,
    isGroupExpanded: state.isGroupExpanded,
    onSelectSummaryFilter: state.setActiveSummaryFilter,
    onSelectFeed: state.setSelectedFeedId,
    onListScrollTopChange: handleListScrollTopChange,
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
    tags,
    navigateToSummaryFilter: (filter: Parameters<typeof state.navigateToSummaryFilter>[0]) => {
      tags.clear();
      state.navigateToSummaryFilter(filter);
      savedListScrollTopRef.current = 0;
      setNavigationDetailRequest(null);
      setNarrowPane("list");
    },
    navigateToFeed: (id: string) => {
      tags.clear();
      captureVisibleListScrollTop();
      state.navigateToFeed(id);
      navigationDetailSequenceRef.current += 1;
      setNavigationDetailRequest({ feedId: id, sequence: navigationDetailSequenceRef.current });
      setNarrowPane("detail");
    },
    purgeUnsubscribedFeed: state.purgeUnsubscribedFeed,
    collapseKept: state.collapseKept,
    bulk,
  };
}
