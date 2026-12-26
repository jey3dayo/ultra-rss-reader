import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import type { LocalFeedSyncStatusDto } from "@/api/tauri-commands";
import type { FeedRetryOutcomeKind } from "@/hooks/use-local-feed-sync-statuses";
import type { SubscriptionActionRail } from "@/lib/subscriptions/subscriptions-index";
import type {
  SubscriptionDetailCandidate,
  SubscriptionDetailMetrics,
  SubscriptionListGroup,
  SubscriptionListRow,
  SubscriptionSummaryFilterKey,
} from "@/lib/subscriptions/subscriptions-index.types";
import type { FetchErrorLabels } from "./subscription-detail-fetch-status-card";
import { SubscriptionDetailPane } from "./subscription-detail-pane";
import type { SubscriptionDetailUrlLabelSet } from "./subscription-detail-sections";
import type { SubscriptionsBulkRunStatus } from "./subscriptions-bulk-run-status";
import type { SubscriptionsBulkSelection } from "./subscriptions-bulk-selection";
import type { SubscriptionsFilterBarModel } from "./subscriptions-filter-bar";
import type { SubscriptionsKeptBanner } from "./subscriptions-kept-banner";
import { SUBSCRIPTIONS_TWO_PANE_BREAKPOINT_PX } from "./subscriptions-list-layout";
import { SubscriptionsListPane } from "./subscriptions-list-pane";
import type {
  SubscriptionsActionableStatusLabels,
  SubscriptionsKeptMarker,
  SubscriptionsLatestArticleLabels,
} from "./subscriptions-list-row";
import type { SubscriptionsListLoadState, SubscriptionsLoadFailure } from "./subscriptions-load-status";
import type { SubscriptionsSearchCondition } from "./subscriptions-search-condition";

export type SubscriptionsNarrowPane = "list" | "detail";

type SubscriptionsIndexPageViewProps = {
  filterBar: SubscriptionsFilterBarModel;
  inventoryHeading: string;
  detailHeading: string;
  groups: SubscriptionListGroup[];
  selectedFeedId: string | null;
  selectedRow: SubscriptionListRow | null;
  selectedMetrics: SubscriptionDetailMetrics | null;
  selectedDetailCandidate: SubscriptionDetailCandidate | null;
  selectedFetchError: LocalFeedSyncStatusDto | null;
  fetchErrorLabels: FetchErrorLabels;
  selectedRemoteFetchFailure: { lastSuccessAt: string } | null;
  remoteFetchFailureLabels: {
    heading: string;
    body: string;
    lastSuccess: string;
    guidance: string;
  };
  selectedRetryOutcome: FeedRetryOutcomeKind | null;
  reloadFeedLabel?: string;
  onRetryFeed: (feedId: string) => void;
  onEditFeed: () => void;
  isRetryingFeed: (feedId: string) => boolean;
  onCopyDiagnosticId: (diagnosticId: string) => void;
  backToListLabel: string;
  emptyLabel: string;
  listLoadState: SubscriptionsListLoadState;
  summaryLoadFailure: SubscriptionsLoadFailure | null;
  searchQuery: string;
  searchLabel: string;
  searchPlaceholder: string;
  searchClearLabel: string;
  addFeedLabel: string;
  onAddFeed?: () => void;
  detailEmptyLabel: string;
  statusLabels: SubscriptionsActionableStatusLabels;
  reasonTooltipLabels: Partial<Record<NonNullable<SubscriptionListRow["reasonTooltipKey"]>, string>>;
  fetchErrorLabel: string;
  remoteFetchFailureLabel: string;
  formatUnreadCountLabel: (count: number) => string;
  latestArticleLabels: SubscriptionsLatestArticleLabels;
  dateLocale: string;
  listScrollResetKey: number;
  listScrollTop: number;
  feedScrollRequest?: { feedId: string; sequence: number } | null;
  scrollRegionRef: RefObject<HTMLDivElement | null>;
  viewportWidth: number;
  scrollReady: boolean;
  narrowPane: SubscriptionsNarrowPane;
  listPaneRef: RefObject<HTMLElement | null>;
  detailPaneRef: RefObject<HTMLElement | null>;
  navigationDetailRequest: { feedId: string; sequence: number } | null;
  pendingNavigationFeedId: string | null;
  savedListScrollTopRef: RefObject<number>;
  onActivateFeed: () => void;
  onBackToList: () => void;
  kept?: SubscriptionsKeptMarker;
  keptBanner?: SubscriptionsKeptBanner | null;
  searchCondition?: SubscriptionsSearchCondition | null;
  emptyShowAllLabel?: string;
  listHeadingRef?: RefObject<HTMLHeadingElement | null>;
  bulkSelection?: SubscriptionsBulkSelection;
  bulkRunStatus?: SubscriptionsBulkRunStatus | null;
  folderLabel: string;
  folderNoneLabel: string;
  detailFolderControl?: ReactNode;
  latestArticleLabel: string;
  latestArticleEmptyLabel: string;
  updateFrequencyLabel: string;
  formatUpdateFrequencyValue: (recentArticleCount: number) => string;
  overloadedBadgeLabel: string;
  unreadCountLabel: string;
  starredCountLabel: string;
  reasonHeading: string;
  recentArticlesHeading: string;
  feedUrlLabel: string;
  contentUrlLabel: string;
  activityHeading: string;
  settingsHeading: string;
  urlLabels: SubscriptionDetailUrlLabelSet;
  displayModeLabel: string;
  displayModeValue: string;
  actionRail: SubscriptionActionRail | null;
  isGroupExpanded: (groupKey: string) => boolean;
  onSelectSummaryFilter: (filterKey: SubscriptionSummaryFilterKey) => void;
  onSelectFeed: (feedId: string) => void;
  onListScrollTopChange: (scrollTop: number) => void;
  onSearchQueryChange: (query: string) => void;
  onToggleGroup: (groupKey: string) => void;
};

export function SubscriptionsIndexPageView({
  filterBar,
  inventoryHeading,
  detailHeading,
  groups,
  selectedFeedId,
  selectedRow,
  selectedMetrics,
  selectedDetailCandidate,
  selectedFetchError,
  fetchErrorLabels,
  selectedRemoteFetchFailure,
  remoteFetchFailureLabels,
  selectedRetryOutcome,
  reloadFeedLabel,
  onRetryFeed,
  onEditFeed,
  isRetryingFeed,
  onCopyDiagnosticId,
  backToListLabel,
  emptyLabel,
  listLoadState,
  summaryLoadFailure,
  searchQuery,
  searchLabel,
  searchPlaceholder,
  searchClearLabel,
  addFeedLabel,
  onAddFeed,
  detailEmptyLabel,
  statusLabels,
  reasonTooltipLabels,
  fetchErrorLabel,
  remoteFetchFailureLabel,
  formatUnreadCountLabel,
  latestArticleLabels,
  dateLocale,
  listScrollResetKey,
  listScrollTop,
  feedScrollRequest,
  scrollRegionRef,
  viewportWidth,
  scrollReady,
  narrowPane,
  listPaneRef,
  detailPaneRef,
  navigationDetailRequest,
  pendingNavigationFeedId,
  savedListScrollTopRef,
  onActivateFeed,
  onBackToList,
  kept,
  keptBanner,
  searchCondition,
  emptyShowAllLabel,
  listHeadingRef,
  bulkSelection,
  bulkRunStatus,
  folderLabel,
  folderNoneLabel,
  detailFolderControl,
  latestArticleLabel,
  latestArticleEmptyLabel,
  updateFrequencyLabel,
  formatUpdateFrequencyValue,
  overloadedBadgeLabel,
  unreadCountLabel,
  starredCountLabel,
  reasonHeading,
  recentArticlesHeading,
  feedUrlLabel,
  contentUrlLabel,
  activityHeading,
  settingsHeading,
  urlLabels,
  displayModeLabel,
  displayModeValue,
  actionRail,
  isGroupExpanded,
  onSelectSummaryFilter,
  onSelectFeed,
  onListScrollTopChange,
  onSearchQueryChange,
  onToggleGroup,
}: SubscriptionsIndexPageViewProps) {
  const isNarrow = viewportWidth < SUBSCRIPTIONS_TWO_PANE_BREAKPOINT_PX;
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const handledNavigationRequestRef = useRef<number | null>(null);
  const listHidden = isNarrow && narrowPane === "detail";
  const detailHidden = isNarrow && narrowPane === "list";
  const previousListHiddenRef = useRef(listHidden);
  const previousDetailHiddenRef = useRef(detailHidden);

  useLayoutEffect(() => {
    const wasListHidden = previousListHiddenRef.current;
    previousListHiddenRef.current = listHidden;
    if (listHidden || !wasListHidden) {
      return;
    }
    const scrollRegion = scrollRegionRef.current;
    if (scrollRegion) {
      scrollRegion.scrollTop = savedListScrollTopRef.current;
    }
    if (!isNarrow) {
      return;
    }
    if (listPaneRef.current?.contains(document.activeElement)) {
      return;
    }
    const rowButtons = Array.from(scrollRegion?.querySelectorAll<HTMLButtonElement>("[data-feed-id]") ?? []).filter(
      (button) => button.closest('[hidden], [inert], [aria-hidden="true"]') === null,
    );
    const selectedButton = rowButtons.find((button) => button.dataset.feedId === selectedFeedId);
    const focusTarget = selectedButton ?? rowButtons[0] ?? null;
    if (focusTarget) {
      focusTarget.focus({ preventScroll: true });
    } else {
      listHeadingRef?.current?.focus({ preventScroll: true });
    }
  }, [isNarrow, listHeadingRef, listHidden, listPaneRef, savedListScrollTopRef, scrollRegionRef, selectedFeedId]);

  useLayoutEffect(() => {
    const wasDetailHidden = previousDetailHiddenRef.current;
    previousDetailHiddenRef.current = detailHidden;
    if (!isNarrow || !wasDetailHidden || detailHidden) {
      return;
    }
    detailHeadingRef.current?.focus({ preventScroll: true });
  }, [detailHidden, isNarrow]);

  // A feed navigation request selects its row asynchronously (deep links wait for rows
  // and search/filter recovery). Once it resolves it is consumed even in the wide layout,
  // so narrowing later does not move focus back to the heading. In narrow detail it
  // focuses the requested row's heading or, when the feed is absent, the repaired row's
  // heading or the back action.
  useLayoutEffect(() => {
    if (navigationDetailRequest === null) {
      return;
    }
    const { feedId, sequence } = navigationDetailRequest;
    if (handledNavigationRequestRef.current === sequence) {
      return;
    }
    if (pendingNavigationFeedId === feedId) {
      return;
    }
    const heading = detailHeadingRef.current;
    const hasVisibleRows = groups.some((group) => group.rows.length > 0);
    if (heading === null && (selectedFeedId === feedId || hasVisibleRows)) {
      return;
    }
    handledNavigationRequestRef.current = sequence;
    if (!isNarrow || detailHidden) {
      return;
    }
    const focusTarget = heading ?? detailPaneRef.current?.querySelector<HTMLButtonElement>("button") ?? null;
    focusTarget?.focus({ preventScroll: true });
  }, [detailHidden, detailPaneRef, groups, isNarrow, navigationDetailRequest, pendingNavigationFeedId, selectedFeedId]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        data-testid="subscriptions-workspace-shell"
        className="flex min-h-0 flex-1 flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_480px]"
      >
        <SubscriptionsListPane
          heading={inventoryHeading}
          groups={groups}
          selectedFeedId={selectedFeedId}
          emptyLabel={emptyLabel}
          loadState={listLoadState}
          searchQuery={searchQuery}
          searchLabel={searchLabel}
          searchPlaceholder={searchPlaceholder}
          searchClearLabel={searchClearLabel}
          addFeedLabel={addFeedLabel}
          onAddFeed={onAddFeed}
          statusLabels={statusLabels}
          reasonTooltipLabels={reasonTooltipLabels}
          fetchErrorLabel={fetchErrorLabel}
          remoteFetchFailureLabel={remoteFetchFailureLabel}
          formatUnreadCountLabel={formatUnreadCountLabel}
          latestArticleLabels={latestArticleLabels}
          isGroupExpanded={isGroupExpanded}
          scrollResetKey={listScrollResetKey}
          initialScrollTop={listScrollTop}
          feedScrollRequest={feedScrollRequest}
          scrollRegionRef={scrollRegionRef}
          scrollReady={scrollReady}
          hidden={listHidden}
          paneRef={listPaneRef}
          onActivateFeed={onActivateFeed}
          kept={kept}
          keptBanner={keptBanner}
          searchCondition={searchCondition}
          emptyShowAllLabel={emptyShowAllLabel}
          headingRef={listHeadingRef}
          filterBar={{ model: filterBar, loadFailure: summaryLoadFailure, onSelect: onSelectSummaryFilter }}
          bulkSelection={bulkSelection}
          bulkRunStatus={bulkRunStatus}
          onSelectFeed={onSelectFeed}
          onListScrollTopChange={onListScrollTopChange}
          onSearchQueryChange={onSearchQueryChange}
          onToggleGroup={onToggleGroup}
        />
        <SubscriptionDetailPane
          heading={detailHeading}
          row={selectedRow}
          metrics={selectedMetrics}
          detailCandidate={selectedDetailCandidate}
          fetchError={selectedFetchError}
          fetchErrorLabels={fetchErrorLabels}
          remoteFetchFailure={selectedRemoteFetchFailure}
          remoteFetchFailureLabels={remoteFetchFailureLabels}
          retryOutcome={selectedRetryOutcome}
          reloadFeedLabel={reloadFeedLabel}
          onRetryFeed={onRetryFeed}
          onEditFeed={onEditFeed}
          isRetryingFeed={isRetryingFeed}
          onCopyDiagnosticId={onCopyDiagnosticId}
          backToListLabel={backToListLabel}
          onBackToList={onBackToList}
          hidden={detailHidden}
          paneRef={detailPaneRef}
          detailHeadingRef={detailHeadingRef}
          emptyLabel={detailEmptyLabel}
          folderLabel={folderLabel}
          folderNoneLabel={folderNoneLabel}
          folderControl={detailFolderControl}
          latestArticleLabel={latestArticleLabel}
          latestArticleEmptyLabel={latestArticleEmptyLabel}
          updateFrequencyLabel={updateFrequencyLabel}
          formatUpdateFrequencyValue={formatUpdateFrequencyValue}
          overloadedBadgeLabel={overloadedBadgeLabel}
          unreadCountLabel={unreadCountLabel}
          starredCountLabel={starredCountLabel}
          reasonHeading={reasonHeading}
          recentArticlesHeading={recentArticlesHeading}
          feedUrlLabel={feedUrlLabel}
          contentUrlLabel={contentUrlLabel}
          activityHeading={activityHeading}
          settingsHeading={settingsHeading}
          urlLabels={urlLabels}
          displayModeLabel={displayModeLabel}
          displayModeValue={displayModeValue}
          dateLocale={dateLocale}
          actionRail={actionRail}
        />
      </div>
    </div>
  );
}
