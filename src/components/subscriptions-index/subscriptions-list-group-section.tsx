import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { MOTION_DATA_STATE_ATTRIBUTE, MOTION_STATE_CLOSED, MOTION_STATE_OPEN } from "@/constants/motion";
import type { SubscriptionListGroup, SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";
import type { SubscriptionsBulkSelection } from "./subscriptions-bulk-selection";
import { SUBSCRIPTIONS_LIST_LEFT_COLUMN } from "./subscriptions-list-layout";
import {
  type SubscriptionsActionableStatusLabels,
  type SubscriptionsKeptMarker,
  type SubscriptionsLatestArticleLabels,
  SubscriptionsListRow,
} from "./subscriptions-list-row";

const SUBSCRIPTION_ROWS_CLASS_NAME = `space-y-1.5 ${SUBSCRIPTIONS_LIST_LEFT_COLUMN.rowsIndent} pt-1`;

type SubscriptionGroupDisclosureButtonProps = {
  group: SubscriptionListGroup;
  expanded: boolean;
  controlsId: string;
  onToggleGroup: (groupKey: string) => void;
};

function SubscriptionGroupDisclosureButton({
  group,
  expanded,
  controlsId,
  onToggleGroup,
}: SubscriptionGroupDisclosureButtonProps) {
  return (
    <button
      type="button"
      data-testid={`subscriptions-folder-row-${group.folderId ?? "ungrouped"}`}
      data-folder-drop-target={group.folderId ? "true" : "false"}
      aria-expanded={expanded}
      aria-controls={controlsId}
      onClick={() => onToggleGroup(group.key)}
      className={cn(
        "motion-disclosure-trigger flex min-h-9 w-full items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-left text-foreground-soft transition-colors duration-150 hover:bg-subscriptions-list-row-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none",
      )}
    >
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "motion-disclosure-icon size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
          expanded ? "rotate-0" : "-rotate-90",
        )}
      />
      <span className="flex min-w-0 flex-1 items-center">
        <h3 className="min-w-0 truncate text-(length:--font-size-2xs) font-semibold uppercase tracking-[0.08em]">
          {group.label}
        </h3>
      </span>
      <span className="ml-auto shrink-0 text-(length:--font-size-2xs) font-medium tabular-nums text-foreground-soft">
        {group.rows.length}
      </span>
    </button>
  );
}

type SubscriptionGroupSectionProps = {
  group: SubscriptionListGroup;
  expanded: boolean;
  selectedFeedId: string | null;
  kept?: SubscriptionsKeptMarker;
  bulkSelection?: SubscriptionsBulkSelection;
  statusLabels: SubscriptionsActionableStatusLabels;
  reasonTooltipLabels: Partial<Record<NonNullable<SubscriptionListRow["reasonTooltipKey"]>, string>>;
  fetchErrorLabel: string;
  remoteFetchFailureLabel: string;
  formatUnreadCountLabel: (count: number) => string;
  latestArticleLabels: SubscriptionsLatestArticleLabels;
  onSelectFeed: (feedId: string) => void;
  onToggleGroup: (groupKey: string) => void;
};

export function SubscriptionGroupSection({
  group,
  expanded,
  selectedFeedId,
  kept,
  bulkSelection,
  statusLabels,
  reasonTooltipLabels,
  fetchErrorLabel,
  remoteFetchFailureLabel,
  formatUnreadCountLabel,
  latestArticleLabels,
  onSelectFeed,
  onToggleGroup,
}: SubscriptionGroupSectionProps) {
  const groupBodyId = `subscriptions-group-panel-${group.key}`;

  return (
    <div className="relative space-y-1">
      <SubscriptionGroupDisclosureButton
        group={group}
        expanded={expanded}
        controlsId={groupBodyId}
        onToggleGroup={onToggleGroup}
      />
      <div
        id={groupBodyId}
        {...{
          [MOTION_DATA_STATE_ATTRIBUTE]: expanded ? MOTION_STATE_OPEN : MOTION_STATE_CLOSED,
        }}
        aria-hidden={expanded ? "false" : "true"}
        inert={expanded ? undefined : true}
        className="motion-disclosure-panel"
      >
        <div className="motion-disclosure-body">
          <div
            data-testid={`subscriptions-folder-rows-${group.folderId ?? "ungrouped"}`}
            className={SUBSCRIPTION_ROWS_CLASS_NAME}
          >
            {group.rows.map((row) => (
              <SubscriptionsListRow
                key={row.feed.id}
                row={row}
                selected={selectedFeedId === row.feed.id}
                kept={kept?.feedIds.has(row.feed.id) ?? false}
                keptChipLabel={kept?.chipLabel ?? ""}
                bulkSelection={bulkSelection}
                statusLabels={statusLabels}
                reasonTooltipLabels={reasonTooltipLabels}
                fetchErrorLabel={fetchErrorLabel}
                remoteFetchFailureLabel={remoteFetchFailureLabel}
                formatUnreadCountLabel={formatUnreadCountLabel}
                latestArticleLabels={latestArticleLabels}
                onSelectFeed={onSelectFeed}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
