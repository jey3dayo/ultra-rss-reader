import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cn } from "cn";
import { type ReactNode, useMemo, useRef, useState } from "react";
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

function CurrentTagProvider({ groups, children }: { groups: SubscriptionListGroup[]; children: ReactNode }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);
  const state = useSubscriptionTags(DEMO_ACCOUNT_ID, rows);
  // Keep row tags while omitting the tag overview nav so the current baseline stays within the a11y baseline.
  const baselineState = { ...state, overview: { ...state.overview, isEmpty: true } };

  return (
    <SubscriptionTags
      state={baselineState}
      accountId={DEMO_ACCOUNT_ID}
      onEditFeed={() => undefined}
      endSelection={() => undefined}
      heading={headingRef}
    >
      {children}
    </SubscriptionTags>
  );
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
  onBackToList?: () => void;
  onEditFeed?: (feedId: string) => void;
  onUnsubscribe?: (feedId: string) => void;
  onReloadFeed?: (feedId: string) => void;
  onAddFeed?: () => void;
};

export function SubscriptionTwoPaneCurrent({
  groups,
  selectedFeedId,
  onSelectFeed,
  searchQuery,
  onSearchQueryChange,
  isGroupExpanded,
  onToggleGroup,
  refetchingFeedIds,
  layout = "wide",
  onBackToList,
  onEditFeed,
  onUnsubscribe,
  onReloadFeed,
  onAddFeed,
}: SubscriptionTwoPaneCurrentProps) {
  const [queryClient] = useState(createDemoQueryClient);
  const selected = findDemoRow(selectedFeedId);
  const selectedRow = selected?.row ?? null;
  const isNarrow = layout === "narrow";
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
          if (selectedFeedId) onEditFeed?.(selectedFeedId);
        },
        onDelete: () => {
          if (selectedFeedId) onUnsubscribe?.(selectedFeedId);
        },
      }
    : null;

  return (
    <QueryClientProvider client={queryClient}>
      <CurrentTagProvider groups={groups}>
        <div
          data-testid="subscription-two-pane-current"
          data-layout={layout}
          className={cn("flex min-h-0 flex-col bg-background text-foreground", !isNarrow && "h-full")}
        >
          <div className={cn(WORKSPACE_CHROME_SPACING_CLASS, "pt-2 sm:pt-3")}>
            <div className={cn(WORKSPACE_CANVAS_CLASS, "gap-4 sm:gap-5")}>
              <div
                data-testid="subscription-two-pane-current-shell"
                className={workspaceSplitShellClassName("mt-0 bg-clip-padding")}
                style={{
                  backgroundColor: "transparent",
                  boxShadow: "var(--subscriptions-workspace-shadow)",
                  ...(isNarrow ? { gridTemplateColumns: "minmax(0, 1fr)", overflow: "visible", flex: "none" } : {}),
                }}
              >
                <SubscriptionsListPane
                  heading="All subscriptions"
                  groups={groups}
                  selectedFeedId={selectedFeedId}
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
                    if (selectedFeedId) onEditFeed?.(selectedFeedId);
                  }}
                  isRetryingFeed={(feedId) => refetchingFeedIds?.has(feedId) ?? false}
                  onCopyDiagnosticId={() => undefined}
                  backToListLabel="Back to list"
                  onBackToList={isNarrow ? onBackToList : undefined}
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
      </CurrentTagProvider>
    </QueryClientProvider>
  );
}
