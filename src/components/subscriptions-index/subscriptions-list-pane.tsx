import { cn } from "cn";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  MOTION_CONTENT_SWAP_CLASS_NAME,
  MOTION_CONTENT_SWAP_SLOW_DURATION_MS,
  MOTION_DATA_PHASE_ATTRIBUTE,
  MOTION_PHASE_ENTERING,
  MOTION_PHASE_STEADY,
  type MotionPhase,
} from "@/constants";
import { isImeCommitKeyEvent } from "@/lib/keyboard/ime-key-event";
import { readMatchMedia } from "@/lib/runtime/match-media-listener";
import { resolveAdjacentSubscriptionFeedId } from "@/lib/subscriptions/subscription-list-navigation";
import { countSubscriptionGroupRows } from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionListGroup, SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";
import { resolveListPaneDisplay } from "./hooks/subscriptions-index-load-state";
import type { SubscriptionsBulkRunStatus } from "./subscriptions-bulk-run-status";
import {
  SubscriptionsBulkActionBar,
  SubscriptionsBulkSelectAllRow,
  type SubscriptionsBulkSelection,
} from "./subscriptions-bulk-selection";
import type { SubscriptionsFilterBarProps } from "./subscriptions-filter-bar";
import type { SubscriptionsKeptBanner } from "./subscriptions-kept-banner";
import { SubscriptionsListEmptyState } from "./subscriptions-list-empty-state";
import { SubscriptionGroupSection } from "./subscriptions-list-group-section";
import { SubscriptionsListPaneHeader } from "./subscriptions-list-pane-header";
import type {
  SubscriptionsActionableStatusLabels,
  SubscriptionsKeptMarker,
  SubscriptionsLatestArticleLabels,
} from "./subscriptions-list-row";
import { SubscriptionsListTopBar } from "./subscriptions-list-top-bar";
import { type SubscriptionsListLoadState, SubscriptionsListLoadStatus } from "./subscriptions-load-status";
import { type SubscriptionsSearchCondition, SubscriptionsSearchConditionView } from "./subscriptions-search-condition";

const LIST_SCROLL_TOP_COMMIT_DELAY_MS = 120;
const READY_LOAD_STATE: SubscriptionsListLoadState = { status: "ready" };
type RowGroupsMotionStyle = CSSProperties &
  Record<"--motion-content-swap-offset" | "--motion-duration-content-swap", string>;
// Zero offset keeps the entrance fade-only: a translateY inside the scroll region
// shifts scrollIntoView and focus scrolling while the animation runs.
const ROW_GROUPS_MOTION_STYLE: RowGroupsMotionStyle = {
  "--motion-content-swap-offset": "0px",
  "--motion-duration-content-swap": MOTION_CONTENT_SWAP_SLOW_DURATION_MS,
};

type SubscriptionsListPaneProps = {
  heading: string;
  groups: SubscriptionListGroup[];
  selectedFeedId: string | null;
  emptyLabel: string;
  searchQuery: string;
  searchLabel: string;
  searchPlaceholder: string;
  searchClearLabel: string;
  addFeedLabel?: string;
  onAddFeed?: () => void;
  statusLabels: SubscriptionsActionableStatusLabels;
  reasonTooltipLabels: Partial<Record<NonNullable<SubscriptionListRow["reasonTooltipKey"]>, string>>;
  fetchErrorLabel?: string;
  remoteFetchFailureLabel?: string;
  formatUnreadCountLabel: (count: number) => string;
  latestArticleLabels: SubscriptionsLatestArticleLabels;
  isGroupExpanded: (groupKey: string) => boolean;
  initialScrollTop?: number;
  feedScrollRequest?: { feedId: string; sequence: number } | null;
  scrollRegionRef?: RefObject<HTMLDivElement | null>;
  scrollReady?: boolean;
  hidden?: boolean;
  paneRef?: RefObject<HTMLElement | null>;
  onActivateFeed?: (feedId: string) => void;
  scrollResetKey?: number;
  loadState?: SubscriptionsListLoadState;
  kept?: SubscriptionsKeptMarker;
  keptBanner?: SubscriptionsKeptBanner | null;
  searchCondition?: SubscriptionsSearchCondition | null;
  emptyShowAllLabel?: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  filterBar?: SubscriptionsFilterBarProps;
  bulkSelection?: SubscriptionsBulkSelection;
  bulkRunStatus?: SubscriptionsBulkRunStatus | null;
  onSelectFeed: (feedId: string) => void;
  onListScrollTopChange?: (scrollTop: number) => void;
  onSearchQueryChange: (query: string) => void;
  onToggleGroup: (groupKey: string) => void;
};

export function SubscriptionsListPane({
  heading,
  groups,
  selectedFeedId,
  emptyLabel,
  searchQuery,
  searchLabel,
  searchPlaceholder,
  searchClearLabel,
  addFeedLabel,
  onAddFeed,
  statusLabels,
  reasonTooltipLabels,
  fetchErrorLabel = "Fetch error",
  remoteFetchFailureLabel = "Fetch failed",
  formatUnreadCountLabel,
  latestArticleLabels,
  isGroupExpanded,
  initialScrollTop = 0,
  feedScrollRequest = null,
  scrollRegionRef: providedScrollRegionRef,
  scrollReady = true,
  scrollResetKey = 0,
  hidden = false,
  paneRef,
  onActivateFeed,
  loadState = READY_LOAD_STATE,
  kept,
  keptBanner,
  searchCondition,
  emptyShowAllLabel,
  headingRef,
  filterBar,
  bulkSelection,
  bulkRunStatus,
  onSelectFeed,
  onListScrollTopChange,
  onSearchQueryChange,
  onToggleGroup,
}: SubscriptionsListPaneProps) {
  const headingId = useId();
  const internalScrollRegionRef = useRef<HTMLDivElement | null>(null);
  const scrollRegionRef = providedScrollRegionRef ?? internalScrollRegionRef;
  const restoredScrollStateRef = useRef<{
    scrollTop: number;
    resetKey: number;
  } | null>(null);
  const wasHiddenRef = useRef(hidden);
  const pendingScrollTopRef = useRef<number | null>(null);
  const committedScrollTopRef = useRef<number | null>(null);
  const scrollCommitTimerRef = useRef<number | null>(null);
  const onListScrollTopChangeRef = useRef(onListScrollTopChange);
  const totalRowCount = countSubscriptionGroupRows(groups);
  const hasRows = totalRowCount > 0;
  const { loading, listUnavailable, showRows, showEmptyState, showKeptBanner } = resolveListPaneDisplay(
    loadState,
    hasRows,
  );

  useLayoutEffect(() => {
    onListScrollTopChangeRef.current = onListScrollTopChange;
  });

  const clearPendingScrollTopCommit = useCallback(() => {
    if (scrollCommitTimerRef.current !== null) {
      window.clearTimeout(scrollCommitTimerRef.current);
      scrollCommitTimerRef.current = null;
    }
  }, []);

  const commitPendingScrollTop = useCallback(() => {
    scrollCommitTimerRef.current = null;
    const pendingScrollTop = pendingScrollTopRef.current;
    pendingScrollTopRef.current = null;
    if (pendingScrollTop === null || committedScrollTopRef.current === pendingScrollTop) {
      return;
    }

    committedScrollTopRef.current = pendingScrollTop;
    onListScrollTopChangeRef.current?.(pendingScrollTop);
  }, []);

  useEffect(() => {
    const wasHidden = wasHiddenRef.current;
    wasHiddenRef.current = hidden;
    if (hidden || wasHidden) {
      return;
    }
    const scrollRegion = scrollRegionRef.current;
    if (!scrollRegion || !scrollReady || !hasRows) {
      return;
    }
    const restoredScrollState = restoredScrollStateRef.current;
    const targetScrollTop = initialScrollTop;
    if (restoredScrollState?.scrollTop === targetScrollTop && restoredScrollState.resetKey === scrollResetKey) {
      return;
    }

    clearPendingScrollTopCommit();
    pendingScrollTopRef.current = null;
    scrollRegion.scrollTop = targetScrollTop;
    restoredScrollStateRef.current = {
      scrollTop: targetScrollTop,
      resetKey: scrollResetKey,
    };
    committedScrollTopRef.current = targetScrollTop;
  }, [clearPendingScrollTopCommit, hasRows, hidden, initialScrollTop, scrollRegionRef, scrollResetKey, scrollReady]);

  useLayoutEffect(() => {
    if (!hidden) {
      return;
    }
    clearPendingScrollTopCommit();
    pendingScrollTopRef.current = null;
    committedScrollTopRef.current = null;
    restoredScrollStateRef.current = null;
  }, [clearPendingScrollTopCommit, hidden]);

  useEffect(() => {
    return () => {
      clearPendingScrollTopCommit();
      commitPendingScrollTop();
    };
  }, [clearPendingScrollTopCommit, commitPendingScrollTop]);

  // A feed deep link asks for its row to be scrolled into view once it is
  // rendered. Declared after the scroll-restore effect so it wins within a
  // commit, and keyed on the reset key so a later scroll restore (layout
  // generation change) re-applies the scroll instead of stranding the row.
  // While the pane is hidden the request stays pending until the list is shown
  // again, so the restored scroll position does not bury the selected row.
  const handledFeedScrollRef = useRef<{ sequence: number; resetKey: number } | null>(null);
  useEffect(() => {
    if (hidden || !feedScrollRequest || !showRows || totalRowCount === 0) {
      return;
    }
    const handled = handledFeedScrollRef.current;
    if (handled?.sequence === feedScrollRequest.sequence && handled?.resetKey === scrollResetKey) {
      return;
    }
    const rowButton = Array.from(
      scrollRegionRef.current?.querySelectorAll<HTMLButtonElement>("[data-feed-id]") ?? [],
    ).find((button) => button.dataset.feedId === feedScrollRequest.feedId);
    if (!rowButton) {
      return;
    }
    rowButton.scrollIntoView?.({ block: "nearest" });
    handledFeedScrollRef.current = { sequence: feedScrollRequest.sequence, resetKey: scrollResetKey };
  }, [feedScrollRequest, hidden, scrollResetKey, scrollRegionRef, showRows, totalRowCount]);

  const scheduleScrollTopCommit = useCallback(
    (scrollTop: number) => {
      pendingScrollTopRef.current = Math.max(0, scrollTop);
      clearPendingScrollTopCommit();
      scrollCommitTimerRef.current = window.setTimeout(commitPendingScrollTop, LIST_SCROLL_TOP_COMMIT_DELAY_MS);
    },
    [clearPendingScrollTopCommit, commitPendingScrollTop],
  );

  // Arrow keys move within the visible rows only: collapsed groups keep their
  // rows in the DOM as inert, so the order comes from the expanded groups
  // rather than from DOM enumeration. Movement selects as it goes and stops
  // at both ends (see docs/reader-keyboard-navigation.md). The handler sits on
  // the pane section, mirroring the sidebar pane, and only acts on events
  // that start on a row button.
  const handlePaneKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || isImeCommitKeyEvent(event.nativeEvent)) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const rowButton = target?.closest<HTMLButtonElement>("[data-feed-id]");
    if (!rowButton || !event.currentTarget.contains(rowButton)) {
      return;
    }
    const navigableFeedIds = groups
      .filter((group) => isGroupExpanded(group.key))
      .flatMap((group) => group.rows.map((row) => row.feed.id));
    const nextFeedId = resolveAdjacentSubscriptionFeedId(
      navigableFeedIds,
      rowButton.dataset.feedId ?? null,
      event.key === "ArrowDown" ? 1 : -1,
    );
    if (nextFeedId === null) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onSelectFeed(nextFeedId);
    const nextButton = Array.from(
      scrollRegionRef.current?.querySelectorAll<HTMLButtonElement>("[data-feed-id]") ?? [],
    ).find((button) => button.dataset.feedId === nextFeedId);
    nextButton?.focus();
    nextButton?.scrollIntoView?.({ block: "nearest" });
  };

  const handleRowSelect = (feedId: string) => {
    onSelectFeed(feedId);
    onActivateFeed?.(feedId);
  };

  return (
    <section
      ref={paneRef}
      aria-labelledby={headingId}
      hidden={hidden}
      inert={hidden ? true : undefined}
      aria-hidden={hidden ? "true" : undefined}
      className={cn(
        "min-h-0 min-w-0 flex-col bg-[color:var(--subscriptions-list-surface)] px-4 pt-3 sm:px-5",
        hidden ? "hidden" : "flex flex-1",
      )}
      style={{
        backgroundColor: "var(--subscriptions-list-surface)",
      }}
      onKeyDown={handlePaneKeyDown}
    >
      <div
        data-testid="subscriptions-list-header-scroll-region"
        className="min-h-0 max-h-[45dvh] shrink overflow-y-auto"
      >
        <SubscriptionsListPaneHeader
          heading={heading}
          headingId={headingId}
          headingRef={headingRef}
          searchQuery={searchQuery}
          searchLabel={searchLabel}
          searchPlaceholder={searchPlaceholder}
          filterBar={filterBar}
          keptBanner={showKeptBanner ? keptBanner : null}
          bulkRunStatus={bulkRunStatus}
          onSearchQueryChange={onSearchQueryChange}
        />
      </div>
      <div className="shrink-0">
        <SubscriptionsListTopBar
          bulkSelection={bulkSelection}
          bulkToggleDisabled={loading || listUnavailable}
          keptReset={showKeptBanner ? (keptBanner?.reset ?? null) : null}
        />
      </div>
      <div
        ref={scrollRegionRef}
        data-testid="subscriptions-list-scroll-region"
        className="min-h-24 flex-1 space-y-3 overflow-y-auto pb-4 pr-1.5"
        onScroll={(event) => {
          if (hidden) {
            return;
          }
          scheduleScrollTopCommit(event.currentTarget.scrollTop);
        }}
      >
        <SubscriptionsListLoadStatus loadState={loadState} />
        {showKeptBanner ? <SubscriptionsSearchConditionView condition={searchCondition} /> : null}
        {bulkSelection && showRows ? <SubscriptionsBulkSelectAllRow bulkSelection={bulkSelection} /> : null}
        {showEmptyState ? (
          <SubscriptionsListEmptyState
            emptyLabel={emptyLabel}
            filterBar={filterBar}
            searchQuery={searchQuery}
            searchClearLabel={searchClearLabel}
            emptyShowAllLabel={emptyShowAllLabel}
            addFeedLabel={addFeedLabel}
            onAddFeed={onAddFeed}
            onSearchQueryChange={onSearchQueryChange}
          />
        ) : null}
        {showRows ? (
          <SubscriptionRowGroupsMotion>
            {groups.map((group) => (
              <SubscriptionGroupSection
                key={group.key}
                group={group}
                expanded={isGroupExpanded(group.key)}
                selectedFeedId={selectedFeedId}
                kept={kept}
                bulkSelection={bulkSelection}
                statusLabels={statusLabels}
                reasonTooltipLabels={reasonTooltipLabels}
                fetchErrorLabel={fetchErrorLabel}
                remoteFetchFailureLabel={remoteFetchFailureLabel}
                formatUnreadCountLabel={formatUnreadCountLabel}
                latestArticleLabels={latestArticleLabels}
                onSelectFeed={handleRowSelect}
                onToggleGroup={onToggleGroup}
              />
            ))}
          </SubscriptionRowGroupsMotion>
        ) : null}
      </div>
      {bulkSelection ? <SubscriptionsBulkActionBar bulkSelection={bulkSelection} /> : null}
    </section>
  );
}

function SubscriptionRowGroupsMotion({ children }: { children: ReactNode }) {
  const [motionPhase, setMotionPhase] = useState<MotionPhase>(MOTION_PHASE_ENTERING);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Entering only on mount; settling to steady stops the CSS animation from
  // replaying when a hidden list pane is shown again. Reduced motion disables the
  // animation so no animationend fires; a pane hidden mid-animation cancels it.
  useEffect(() => {
    if (motionPhase !== MOTION_PHASE_ENTERING) {
      return;
    }
    if (readMatchMedia("(prefers-reduced-motion: reduce)")?.matches) {
      setMotionPhase(MOTION_PHASE_STEADY);
      return;
    }
    const node = wrapperRef.current;
    if (!node) {
      return;
    }
    const settle = (event: Event) => {
      if (event.target === node) {
        setMotionPhase(MOTION_PHASE_STEADY);
      }
    };
    node.addEventListener("animationend", settle);
    node.addEventListener("animationcancel", settle);
    return () => {
      node.removeEventListener("animationend", settle);
      node.removeEventListener("animationcancel", settle);
    };
  }, [motionPhase]);

  return (
    <div
      ref={wrapperRef}
      className={`${MOTION_CONTENT_SWAP_CLASS_NAME} space-y-3`}
      {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: motionPhase }}
      style={ROW_GROUPS_MOTION_STYLE}
    >
      {children}
    </div>
  );
}
