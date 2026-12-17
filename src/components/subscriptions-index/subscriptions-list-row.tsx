import { cva } from "class-variance-authority";
import { cn } from "cn";
import { type KeyboardEvent, type ReactElement, useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { CONTEXT_MENU_ACTION_IDS } from "@/components/reader/context-menu-action-policy";
import { contextMenuStyles } from "@/components/reader/context-menu-styles";
import { useContextMenuTargetSnapshot } from "@/components/reader/context-menu-target";
import {
  MOTION_CONTEXTUAL_SURFACE_CLASS_NAME,
  MOTION_INTERACTIVE_SURFACE_CLASS_NAME,
  MOTION_PRESSABLE_SURFACE_CLASS_NAME,
} from "@/constants";
import { AppTooltip, Checkbox, FeedFavicon, LabelChip, TooltipProvider } from "@/design-system";
import { ContextMenu } from "@/design-system/context-menu";
import { resolveSubscriptionStatusTone } from "@/lib/subscriptions/subscription-status-tone";
import type { SubscriptionListRow, SubscriptionStatusTone } from "@/lib/subscriptions/subscriptions-index.types";
import { SubscriptionRowTags, useSubscriptionRowActions } from "./subscription-tags";
import type { SubscriptionsBulkSelection } from "./subscriptions-bulk-selection";

export type SubscriptionsKeptMarker = {
  feedIds: ReadonlySet<string>;
  chipLabel: string;
};

export type SubscriptionsLatestArticleLabels = {
  srPrefix: string;
  none: string;
  formatDaysAgo: (days: number) => string;
};

export type SubscriptionsActionableStatusLabels = Record<
  Exclude<SubscriptionListRow["status"]["labelKey"], "normal">,
  string
>;

type SubscriptionsListRowProps = {
  row: SubscriptionListRow;
  selected: boolean;
  kept: boolean;
  keptChipLabel: string;
  bulkSelection?: SubscriptionsBulkSelection;
  statusLabels: SubscriptionsActionableStatusLabels;
  reasonTooltipLabels: Partial<Record<NonNullable<SubscriptionListRow["reasonTooltipKey"]>, string>>;
  fetchErrorLabel: string;
  remoteFetchFailureLabel: string;
  formatUnreadCountLabel: (count: number) => string;
  latestArticleLabels: SubscriptionsLatestArticleLabels;
  onSelectFeed: (feedId: string) => void;
};

// The container query lives on the button, and the grid inside it switches columns, because an element cannot query its own container.
const rowButtonVariants = cva(
  [
    MOTION_CONTEXTUAL_SURFACE_CLASS_NAME,
    MOTION_INTERACTIVE_SURFACE_CLASS_NAME,
    "motion-list-item-enter motion-static-hover-surface @container block min-h-11 w-full rounded-md border px-3.5 py-2 text-left text-foreground select-none",
    "focus-visible:border-border-strong focus-visible:bg-surface-2/90 focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none",
  ],
  {
    variants: {
      selected: {
        true: "border-[color:var(--subscriptions-list-row-selected-border)] bg-[color:var(--subscriptions-list-row-selected-surface)] shadow-[var(--subscriptions-list-row-selected-shadow)]",
        false:
          "border-transparent bg-surface-1/36 shadow-none hover:border-[color:var(--subscriptions-list-divider)] hover:bg-[color:var(--subscriptions-list-row-hover)]",
      },
    },
  },
);

const META_CELL_CLASS_NAME =
  "min-w-0 truncate text-(length:--font-size-2xs) text-foreground-soft tabular-nums @[28rem]:text-right";

function resolveStatusChip(
  row: SubscriptionListRow,
  statusLabels: SubscriptionsActionableStatusLabels,
  fetchErrorLabel: string,
  remoteFetchFailureLabel: string,
): { tone: SubscriptionStatusTone; label: string } | null {
  if (row.fetchError) {
    return { tone: "danger", label: fetchErrorLabel };
  }
  if (row.remoteFetchFailure) {
    return { tone: "danger", label: remoteFetchFailureLabel };
  }
  const statusKey = row.status.labelKey;
  if (statusKey === "normal") {
    return null;
  }
  return { tone: resolveSubscriptionStatusTone(statusKey), label: statusLabels[statusKey] };
}

function SubscriptionRowChips({
  statusChip,
  keptChipLabel,
}: {
  statusChip: ReturnType<typeof resolveStatusChip>;
  keptChipLabel: string | null;
}) {
  if (!statusChip && keptChipLabel === null) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {statusChip ? (
        <LabelChip tone={statusChip.tone} size="compact">
          {statusChip.label}
        </LabelChip>
      ) : null}
      {keptChipLabel === null ? null : (
        <LabelChip tone="neutral" size="compact">
          {keptChipLabel}
        </LabelChip>
      )}
    </div>
  );
}

function LatestArticleCell({ row, labels }: { row: SubscriptionListRow; labels: SubscriptionsLatestArticleLabels }) {
  if (row.latestArticleAt === null) {
    return <span className={META_CELL_CLASS_NAME}>{labels.none}</span>;
  }
  if (row.latestArticleDays === null) {
    return <span className={META_CELL_CLASS_NAME} />;
  }

  return (
    <span className={META_CELL_CLASS_NAME}>
      <span className="sr-only">{labels.srPrefix} </span>
      {labels.formatDaysAgo(row.latestArticleDays)}
    </span>
  );
}

function resolveReasonTooltipLabel(
  row: SubscriptionListRow,
  reasonTooltipLabels: SubscriptionsListRowProps["reasonTooltipLabels"],
  fetchErrorLabel: string,
): string | null {
  if (!row.reasonTooltipKey) {
    return null;
  }
  return reasonTooltipLabels[row.reasonTooltipKey] ?? (row.fetchError ? fetchErrorLabel : null);
}

function RowTooltip({ label, children }: { label: string | null; children: ReactElement }) {
  if (label === null) {
    return children;
  }

  return (
    <TooltipProvider>
      <AppTooltip label={label} side="top" align="start">
        {children}
      </AppTooltip>
    </TooltipProvider>
  );
}

function openContextMenuFromKeyboard(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))) return;
  event.preventDefault();
  const anchor = event.currentTarget;
  const rect = anchor.getBoundingClientRect();
  anchor.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left + 12,
      clientY: rect.bottom,
    }),
  );
}

export function SubscriptionsListRow({
  row,
  selected,
  kept,
  keptChipLabel,
  bulkSelection,
  statusLabels,
  reasonTooltipLabels,
  fetchErrorLabel,
  remoteFetchFailureLabel,
  formatUnreadCountLabel,
  latestArticleLabels,
  onSelectFeed,
}: SubscriptionsListRowProps) {
  const selecting = bulkSelection?.mode === true;
  const { t } = useTranslation("reader");
  const actions = useSubscriptionRowActions();
  const rowMenuDisabled = selecting || !actions;
  const tagMenuOpen = useRef(false);
  const tagMenuActions = useRef<ContextMenu.Root.Actions>(null);
  const rowTrigger = useRef<HTMLDivElement>(null);
  const { contextMenuTarget, captureTarget, clearTarget } = useContextMenuTargetSnapshot(row);
  const checkboxId = useId();
  useEffect(() => {
    if (rowMenuDisabled && tagMenuOpen.current) tagMenuActions.current?.close();
  }, [rowMenuDisabled]);
  const statusChip = resolveStatusChip(row, statusLabels, fetchErrorLabel, remoteFetchFailureLabel);
  const rowButton = (
    <button
      type="button"
      data-feed-id={row.feed.id}
      aria-pressed={selected}
      aria-current={selected ? "page" : undefined}
      onClick={() => onSelectFeed(row.feed.id)}
      className={cn(rowButtonVariants({ selected }), "min-w-0", selecting && "pl-[2.875rem]")}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 @[28rem]:grid-cols-[auto_minmax(0,1fr)_8.5rem_5.5rem]">
        <span
          className={cn(
            "row-span-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] transition-[background-color,border-color,opacity] duration-200 ease-standard motion-reduce:transition-none @[28rem]:row-span-1",
            selected ? "bg-surface-1 text-foreground" : "bg-surface-2/88 text-foreground",
          )}
          style={{
            borderColor: "var(--subscriptions-list-divider)",
            backgroundColor: selected
              ? "var(--subscriptions-list-favicon-surface)"
              : "var(--subscriptions-list-favicon-surface-muted)",
          }}
        >
          <FeedFavicon
            title={row.feed.title}
            url={row.feed.url}
            siteUrl={row.feed.site_url}
            iconUrl={row.feed.icon_url}
            size="md"
          />
        </span>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="min-w-0 max-w-full truncate text-[0.95rem] font-semibold tracking-[-0.02em] text-foreground">
            {row.feed.title}
          </span>
          <SubscriptionRowChips statusChip={statusChip} keptChipLabel={kept ? keptChipLabel : null} />
          <SubscriptionRowTags row={row} />
        </div>
        <div className="flex items-baseline gap-3 @[28rem]:contents">
          <LatestArticleCell row={row} labels={latestArticleLabels} />
          <span className={META_CELL_CLASS_NAME}>{formatUnreadCountLabel(row.feed.unread_count)}</span>
        </div>
      </div>
    </button>
  );
  const reasonTooltipLabel = resolveReasonTooltipLabel(row, reasonTooltipLabels, fetchErrorLabel);

  return (
    <div className="relative flex items-center">
      {bulkSelection && selecting ? (
        <label
          htmlFor={checkboxId}
          className="motion-list-item-enter group absolute inset-y-0 left-0 z-10 flex cursor-pointer items-center rounded-l-md pr-1.5 pl-[calc(0.875rem+1px)]"
        >
          <span className="flex size-6 items-center justify-center">
            <Checkbox
              id={checkboxId}
              checked={bulkSelection.checkedFeedIds.has(row.feed.id)}
              aria-label={bulkSelection.labels.rowSelectAria(row.feed.title)}
              onCheckedChange={() => bulkSelection.onToggleFeed(row.feed.id)}
              className={cn(
                MOTION_PRESSABLE_SURFACE_CLASS_NAME,
                "group-hover:border-border-strong group-hover:bg-surface-2",
              )}
            />
          </span>
        </label>
      ) : null}
      <ContextMenu.Root
        actionsRef={tagMenuActions}
        disabled={rowMenuDisabled}
        onOpenChange={(open) => {
          tagMenuOpen.current = open;
          if (!open) clearTarget();
        }}
      >
        <RowTooltip label={reasonTooltipLabel}>
          <ContextMenu.Trigger
            ref={rowTrigger}
            render={rowButton}
            style={rowMenuDisabled ? { WebkitTouchCallout: "default" } : undefined}
            onContextMenu={rowMenuDisabled ? undefined : captureTarget}
            onKeyDownCapture={rowMenuDisabled ? undefined : openContextMenuFromKeyboard}
            onClickCapture={(event) => {
              if (!rowMenuDisabled && (tagMenuOpen.current || event.ctrlKey)) event.stopPropagation();
            }}
          />
        </RowTooltip>
        {actions && !rowMenuDisabled ? (
          <ContextMenu.Portal>
            <ContextMenu.Positioner className={contextMenuStyles.positioner}>
              <ContextMenu.Popup className={contextMenuStyles.popup}>
                <ContextMenu.Item
                  className={contextMenuStyles.item}
                  data-action-id={CONTEXT_MENU_ACTION_IDS.feedEdit}
                  onClick={() => actions.editFeed(contextMenuTarget.feed.id)}
                >
                  {t("edit_ellipsis")}
                </ContextMenu.Item>
                <ContextMenu.Item
                  className={contextMenuStyles.item}
                  data-action-id={CONTEXT_MENU_ACTION_IDS.feedEditTags}
                  onClick={() => actions.edit(contextMenuTarget, rowTrigger.current ?? undefined)}
                >
                  {t("feed_tags.edit_menu")}
                </ContextMenu.Item>
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        ) : null}
      </ContextMenu.Root>
    </div>
  );
}
