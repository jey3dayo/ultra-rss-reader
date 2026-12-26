import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cn } from "cn";
import { useMemo, useRef, useState } from "react";
import { WORKSPACE_CANVAS_CLASS, WORKSPACE_CHROME_SPACING_CLASS, workspaceSplitShellClassName } from "@/design-system";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import type { SubscriptionActionRail } from "@/lib/subscriptions/subscriptions-index";
import type { SubscriptionListGroup } from "@/lib/subscriptions/subscriptions-index.types";
import enSubscriptions from "@/locales/en/subscriptions.json";
import jaSubscriptions from "@/locales/ja/subscriptions.json";
import { SubscriptionDetailPane } from "./subscription-detail-pane";
import { SubscriptionTags, useSubscriptionTags } from "./subscription-tags";
import {
  DEMO_ACCOUNT_ID,
  DEMO_DATE_LOCALE,
  DEMO_FEED_TAGS,
  DEMO_FETCH_ERROR_LABELS,
  DEMO_FILTER_BAR_MODEL,
  DEMO_LATEST_ARTICLE_LABELS,
  DEMO_REASON_TOOLTIP_LABELS,
  DEMO_STATUS_LABELS,
  findDemoRow,
  formatDemoUnreadCount,
  formatDemoUpdateFrequencyValue,
} from "./subscription-two-pane-demo-fixtures";
import { SubscriptionsListPane } from "./subscriptions-list-pane";

// Storybook loads deferred namespaces only in test mode, while the production tag context reads subscriptions copy.
if (!i18n.hasResourceBundle("en", "subscriptions")) {
  i18n.addResourceBundle("en", "subscriptions", enSubscriptions, true, true);
}
if (!i18n.hasResourceBundle("ja", "subscriptions")) {
  i18n.addResourceBundle("ja", "subscriptions", jaSubscriptions, true, true);
}

// Production narrow behavior is viewport-driven; this demo-only scope neutralizes the lg: utilities while the
// narrow comparison renders inside a desktop Storybook viewport.
const NARROW_CURRENT_SIMULATION_CSS = `
.demo-current-narrow [class~="lg:hidden"] { display: block !important; }
.demo-current-narrow [class~="lg:min-h-0"] { min-height: auto !important; }
.demo-current-narrow [class~="lg:flex-1"] { flex: none !important; }
.demo-current-narrow [class~="lg:overflow-y-auto"] { overflow-y: visible !important; }
.demo-current-narrow [class~="lg:rounded-r-none"] {
  border-top-right-radius: var(--radius-md) !important;
  border-bottom-right-radius: var(--radius-md) !important;
}
.demo-current-narrow [class~="lg:border-r"] { border-right-width: 0 !important; }
.demo-current-narrow [class~="lg:mt-4"] { margin-top: 0.75rem !important; }
`;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function createDemoQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: Number.POSITIVE_INFINITY,
      },
    },
  });
  client.setQueryData(queryKeys.feedTags.byAccount(DEMO_ACCOUNT_ID), DEMO_FEED_TAGS);
  return client;
}

export type SubscriptionTwoPaneCurrentProps = {
  groups: SubscriptionListGroup[];
  selectedFeedId: string | null;
  onSelectFeed: (feedId: string) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  isGroupExpanded: (groupKey: string) => boolean;
  onToggleGroup: (groupKey: string) => void;
  refetchingFeedIds?: ReadonlySet<string>;
  layout?: "wide" | "narrow";
  onEditFeed?: (feedId: string) => void;
  onUnsubscribe?: (feedId: string) => void;
  onReloadFeed?: (feedId: string) => void;
  onAddFeed?: () => void;
};

function resolveCurrentSelectedFeedId(
  groups: SubscriptionListGroup[],
  visibleFeedIds: ReadonlySet<string>,
  selectedFeedId: string | null,
): string | null {
  if (selectedFeedId !== null && visibleFeedIds.has(selectedFeedId)) {
    return selectedFeedId;
  }
  const orderedFeedIds = groups.flatMap((group) => group.rows.map((row) => row.feed.id));
  const selectedIndex = selectedFeedId === null ? -1 : orderedFeedIds.indexOf(selectedFeedId);
  if (selectedIndex >= 0) {
    const next = orderedFeedIds.slice(selectedIndex + 1).find((feedId) => visibleFeedIds.has(feedId));
    if (next !== undefined) {
      return next;
    }
    const earlier = orderedFeedIds.slice(0, selectedIndex).findLast((feedId) => visibleFeedIds.has(feedId));
    if (earlier !== undefined) {
      return earlier;
    }
  }
  return orderedFeedIds.find((feedId) => visibleFeedIds.has(feedId)) ?? null;
}

function CurrentWorkspace({
  groups,
  selectedFeedId,
  onSelectFeed,
  searchQuery,
  onSearchQueryChange,
  isGroupExpanded,
  onToggleGroup,
  refetchingFeedIds,
  layout = "wide",
  onEditFeed,
  onUnsubscribe,
  onReloadFeed,
  onAddFeed,
}: SubscriptionTwoPaneCurrentProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);
  const state = useSubscriptionTags(DEMO_ACCOUNT_ID, rows);
  // Keep row tags while omitting the tag overview nav so the current baseline stays within the a11y baseline.
  const baselineState = { ...state, overview: { ...state.overview, isEmpty: true } };
  const scopedFeedIds = useMemo(() => new Set(state.scopedRows.map((row) => row.feed.id)), [state.scopedRows]);
  const scopedGroups = useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          rows: group.rows.filter((row) => scopedFeedIds.has(row.feed.id)),
        }))
        .filter((group) => group.rows.length > 0),
    [groups, scopedFeedIds],
  );
  const effectiveSelectedFeedId = resolveCurrentSelectedFeedId(groups, scopedFeedIds, selectedFeedId);
  const selected = findDemoRow(effectiveSelectedFeedId);
  const selectedRow = selected?.row ?? null;
  const isNarrow = layout === "narrow";

  const handleBackToList = () => {
    const heading = headingRef.current;
    if (!heading) {
      return;
    }
    if (typeof heading.scrollIntoView === "function") {
      heading.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "instant" : "smooth" });
    }
    heading.focus({ preventScroll: true });
  };

  const actionRail: SubscriptionActionRail | null = selectedRow
    ? {
        decision:
          selectedRow.status.labelKey !== "normal" && !selectedRow.fetchError
            ? {
                kind: "keep",
                label: "Exclude from review",
                onClick: () => undefined,
                remainsAfterClick: true,
              }
            : null,
        editLabel: "Edit",
        deleteLabel: "Unsubscribe",
        onEdit: () => {
          if (effectiveSelectedFeedId) onEditFeed?.(effectiveSelectedFeedId);
        },
        onDelete: () => {
          if (effectiveSelectedFeedId) onUnsubscribe?.(effectiveSelectedFeedId);
        },
      }
    : null;

  return (
    <SubscriptionTags
      state={baselineState}
      accountId={DEMO_ACCOUNT_ID}
      onEditFeed={() => undefined}
      endSelection={() => undefined}
      heading={headingRef}
    >
      <div
        data-testid="subscription-two-pane-current"
        data-layout={layout}
        className={cn(
          "flex min-h-0 flex-col bg-background text-foreground",
          !isNarrow && "h-full",
          isNarrow && "demo-current-narrow",
        )}
      >
        {isNarrow ? <style>{NARROW_CURRENT_SIMULATION_CSS}</style> : null}
        <div className={cn(WORKSPACE_CHROME_SPACING_CLASS, "pt-2 sm:pt-3")}>
          <div className={cn(WORKSPACE_CANVAS_CLASS, "gap-4 sm:gap-5")}>
            <div
              data-testid="subscription-two-pane-current-shell"
              className={workspaceSplitShellClassName("mt-0 bg-clip-padding")}
              style={{
                backgroundColor: "transparent",
                boxShadow: "var(--subscriptions-workspace-shadow)",
                ...(isNarrow
                  ? {
                      gridTemplateColumns: "minmax(0, 1fr)",
                      overflow: "visible",
                      flex: "none",
                      marginTop: "0.75rem",
                    }
                  : {}),
              }}
            >
              <SubscriptionsListPane
                heading="All subscriptions"
                headingRef={headingRef}
                groups={scopedGroups}
                selectedFeedId={effectiveSelectedFeedId}
                emptyLabel="No subscriptions match this filter."
                searchQuery={searchQuery}
                searchLabel="Search subscriptions"
                searchPlaceholder="Search subscriptions"
                searchClearLabel="Clear search"
                addFeedLabel="Add feed"
                onAddFeed={onAddFeed ?? (() => undefined)}
                statusLabels={DEMO_STATUS_LABELS}
                reasonTooltipLabels={DEMO_REASON_TOOLTIP_LABELS}
                fetchErrorLabel="Fetch error"
                remoteFetchFailureLabel="Fetch failed"
                formatUnreadCountLabel={formatDemoUnreadCount}
                latestArticleLabels={DEMO_LATEST_ARTICLE_LABELS}
                isGroupExpanded={isGroupExpanded}
                filterBar={{
                  model: DEMO_FILTER_BAR_MODEL,
                  loadFailure: null,
                  onSelect: () => undefined,
                }}
                onSelectFeed={onSelectFeed}
                onSearchQueryChange={onSearchQueryChange}
                onToggleGroup={onToggleGroup}
              />
              <SubscriptionDetailPane
                heading="Subscription details"
                emptyLabel="Select a subscription to view details."
                row={selectedRow}
                metrics={selected?.metrics ?? null}
                detailCandidate={selected?.detailCandidate ?? null}
                fetchError={selectedRow?.fetchError ?? null}
                fetchErrorLabels={DEMO_FETCH_ERROR_LABELS}
                onRetryFeed={(feedId) => onReloadFeed?.(feedId)}
                onEditFeed={() => {
                  if (effectiveSelectedFeedId) onEditFeed?.(effectiveSelectedFeedId);
                }}
                isRetryingFeed={(feedId) => refetchingFeedIds?.has(feedId) ?? false}
                onCopyDiagnosticId={() => undefined}
                backToListLabel="Back to list"
                onBackToList={handleBackToList}
                folderLabel="Folder"
                folderNoneLabel="No folder"
                latestArticleLabel="Latest article"
                latestArticleEmptyLabel="No articles fetched"
                updateFrequencyLabel="Update frequency"
                formatUpdateFrequencyValue={formatDemoUpdateFrequencyValue}
                overloadedBadgeLabel="Can't keep up"
                unreadCountLabel="Unread"
                starredCountLabel="Starred"
                reasonHeading="Why it stands out"
                recentArticlesHeading="Recent articles"
                feedUrlLabel="Feed URL"
                contentUrlLabel="Website URL"
                displayModeLabel="Display mode"
                displayModeValue="Default"
                dateLocale={DEMO_DATE_LOCALE}
                actionRail={actionRail}
                reloadFeedLabel="Reload feed"
              />
            </div>
          </div>
        </div>
      </div>
    </SubscriptionTags>
  );
}

export function SubscriptionTwoPaneCurrent(props: SubscriptionTwoPaneCurrentProps) {
  const [queryClient] = useState(createDemoQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <CurrentWorkspace {...props} />
    </QueryClientProvider>
  );
}
