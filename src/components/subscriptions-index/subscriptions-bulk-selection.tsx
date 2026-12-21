import { cn } from "cn";
import { Minus } from "lucide-react";
import { type ReactNode, type RefObject, useId } from "react";
import {
  MOTION_DATA_STATE_ATTRIBUTE,
  MOTION_PRESSABLE_SURFACE_CLASS_NAME,
  MOTION_STATE_CLOSED,
  MOTION_STATE_OPEN,
} from "@/constants/motion";
import { Button, Checkbox, DeleteButton } from "@/design-system";

import { SubscriptionBulkLabelsAction } from "./subscription-tags";

export type SubscriptionsBulkSelection = {
  mode: boolean;
  checkedFeedIds: ReadonlySet<string>;
  checkedCount: number;
  hiddenCheckedCount: number;
  allVisibleCheckState: "none" | "some" | "all";
  visibleSelectableCount: number;
  matchingSelectableCount: number;
  skippedKeptCount: number;
  toggleButtonRef: RefObject<HTMLButtonElement | null>;
  labels: {
    start: string;
    end: string;
    selectAllVisible: (count: number) => string;
    selectAllVisibleAria: string;
    selectAllMatching: (count: number) => string;
    skippedKept: (count: number) => string;
    rowSelectAria: (title: string) => string;
    selectedCount: (count: number) => string;
    selectedCountHidden: (count: number, hiddenCount: number) => string;
    unsubscribeAction: string;
  };
  onStart: () => void;
  onEnd: () => void;
  onToggleFeed: (feedId: string) => void;
  onToggleAllVisible: () => void;
  onSelectAllMatching: () => void;
  onRequestUnsubscribe: () => void;
};

type SubscriptionsBulkSelectAllRowProps = {
  bulkSelection: SubscriptionsBulkSelection;
};

export const SUBSCRIPTIONS_LIST_LEFT_COLUMN = {
  rowsIndent: "pl-9",
  checkboxSlot: "flex w-9 shrink-0 items-center justify-center",
  rowCheckboxLabel:
    "motion-list-item-enter group absolute inset-y-0 -left-9 z-10 flex w-9 cursor-pointer items-center justify-center rounded-md",
  groupLeadingSlot: "flex w-[calc(2.25rem+0.875rem)] shrink-0 items-center gap-1 pl-2",
  selectAllRow: "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 pr-2.5",
} as const;

type SubscriptionsBulkDisclosureProps = {
  open: boolean;
  className?: string;
  testId: string;
  children: ReactNode;
};

function SubscriptionsBulkDisclosure({ open, className, testId, children }: SubscriptionsBulkDisclosureProps) {
  return (
    <div
      data-testid={testId}
      {...{ [MOTION_DATA_STATE_ATTRIBUTE]: open ? MOTION_STATE_OPEN : MOTION_STATE_CLOSED }}
      aria-hidden={open ? "false" : "true"}
      inert={open ? undefined : true}
      className={cn("motion-disclosure-panel", className)}
    >
      <div className="motion-disclosure-body">{children}</div>
    </div>
  );
}

export function SubscriptionsBulkSelectAllRow({ bulkSelection }: SubscriptionsBulkSelectAllRowProps) {
  const { allVisibleCheckState, visibleSelectableCount, matchingSelectableCount, skippedKeptCount, labels } =
    bulkSelection;
  const checkboxId = useId();

  return (
    // mb-0 cancels the scroll area's space-y margin so the closed panel takes no room; the gap lives in the body's pb-3.
    <SubscriptionsBulkDisclosure
      open={bulkSelection.mode}
      className="mb-0"
      testId="subscriptions-bulk-select-all-panel"
    >
      <div className="pb-3">
        <div className={SUBSCRIPTIONS_LIST_LEFT_COLUMN.selectAllRow}>
          <label
            htmlFor={checkboxId}
            className="group flex min-h-11 min-w-0 cursor-pointer items-center text-[0.88rem] font-medium text-foreground"
          >
            <span className={SUBSCRIPTIONS_LIST_LEFT_COLUMN.checkboxSlot}>
              <Checkbox
                id={checkboxId}
                checked={allVisibleCheckState === "all"}
                indeterminate={allVisibleCheckState === "some"}
                disabled={visibleSelectableCount === 0}
                aria-label={labels.selectAllVisibleAria}
                onCheckedChange={bulkSelection.onToggleAllVisible}
                className={cn(
                  MOTION_PRESSABLE_SURFACE_CLASS_NAME,
                  "group-hover:border-border-strong",
                  "data-[indeterminate]:border-state-success-border data-[indeterminate]:bg-state-success-surface data-[indeterminate]:text-state-success-foreground",
                )}
              >
                {allVisibleCheckState === "some" ? <Minus className="size-3.5" strokeWidth={2.4} /> : undefined}
              </Checkbox>
            </span>
            <span className="min-w-0 tabular-nums">{labels.selectAllVisible(visibleSelectableCount)}</span>
          </label>
          {matchingSelectableCount > visibleSelectableCount ? (
            <Button type="button" variant="outline" size="multiline" onClick={bulkSelection.onSelectAllMatching}>
              {labels.selectAllMatching(matchingSelectableCount)}
            </Button>
          ) : null}
          {skippedKeptCount > 0 ? (
            <span className="ml-auto text-[0.72rem] text-foreground-soft">{labels.skippedKept(skippedKeptCount)}</span>
          ) : null}
        </div>
      </div>
    </SubscriptionsBulkDisclosure>
  );
}

export function SubscriptionsBulkActionBar({ bulkSelection }: { bulkSelection: SubscriptionsBulkSelection }) {
  const { checkedCount, hiddenCheckedCount, labels } = bulkSelection;

  const endSelection = () => {
    bulkSelection.onEnd();
    bulkSelection.toggleButtonRef.current?.focus();
  };

  return (
    <SubscriptionsBulkDisclosure
      open={bulkSelection.mode}
      className="sticky bottom-0 z-10 shrink-0 lg:static [--motion-disclosure-offset:-8px]"
      testId="subscriptions-bulk-action-bar-panel"
    >
      <div className="pt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-md border border-[var(--workspace-low-wire-section-border)] bg-[var(--workspace-low-wire-action-surface)] px-3.5 py-2.5 backdrop-blur-sm">
          <p role="status" className="min-w-0 text-sm font-medium tabular-nums text-foreground">
            {hiddenCheckedCount > 0
              ? labels.selectedCountHidden(checkedCount, hiddenCheckedCount)
              : labels.selectedCount(checkedCount)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={endSelection}>
              {labels.end}
            </Button>
            <SubscriptionBulkLabelsAction checked={bulkSelection.checkedFeedIds} />
            <DeleteButton type="button" disabled={checkedCount === 0} onClick={bulkSelection.onRequestUnsubscribe}>
              {labels.unsubscribeAction}
            </DeleteButton>
          </div>
        </div>
      </div>
    </SubscriptionsBulkDisclosure>
  );
}
