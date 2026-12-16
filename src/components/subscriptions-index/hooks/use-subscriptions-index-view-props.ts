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
import {
  buildFolderNameByIdMap,
  buildSubscriptionReviewCandidates,
} from "@/lib/subscriptions/subscription-review-candidates";
import {
  buildFeedArticleSummaryMap,
  buildSubscriptionListGroups,
  buildSubscriptionListRows,
  buildSubscriptionReviewCandidateMap,
} from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";
import { useBulkUnsubscribeStore } from "@/stores/bulk-unsubscribe-store";
import { resolveGroupExpansion } from "../lib/subscriptions-index-state-model";
import { useSubscriptionTags } from "../subscription-tags";
import type { SubscriptionsBulkRunStatus } from "../subscriptions-bulk-run-status";
import type { SubscriptionsIndexPageView } from "../subscriptions-index-page-view";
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
  const rowsPending = accountRowsPending || (tags.filters.tagIds.length > 0 && tags.loading);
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
    tagFilters: tags.filters,
  });
  const { selectedMetrics, selectedDetailCandidate } = useSubscriptionsIndexSelectedDetail({
    selectedRow: state.selectedRow,
    articles: accountArticles,
    feedArticleSummaryMap,
    candidateMap,
    t,
  });

  const groupedRows = useMemo(
    () => buildSubscriptionListGroups(state.visibleRows, t("meta_folder_none")),
    [state.visibleRows, t],
  );

  const visibleTagRows = useMemo(
    () =>
      groupedRows
        .filter((group) => resolveGroupExpansion(state.expandedGroups, group.key))
        .flatMap((group) => group.rows),
    [groupedRows, state.expandedGroups],
  );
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
    listHeadingRef,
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
    groups: groupedRows,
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
    tags,
    visibleTagRows,
    navigateToSummaryFilter: (filter: Parameters<typeof state.navigateToSummaryFilter>[0]) => {
      tags.clear();
      state.navigateToSummaryFilter(filter);
    },
    navigateToFeed: (id: string) => {
      tags.clear();
      state.navigateToFeed(id);
    },
    purgeUnsubscribedFeed: state.purgeUnsubscribedFeed,
    collapseKept: state.collapseKept,
    bulk,
  };
}
