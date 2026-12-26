import { cva } from "class-variance-authority";
import { MOTION_CONTEXTUAL_SURFACE_CLASS_NAME, MOTION_INTERACTIVE_SURFACE_CLASS_NAME } from "@/constants";
import { resolveSubscriptionStatusTone } from "@/lib/subscriptions/subscription-status-tone";
import type { SubscriptionListRow, SubscriptionStatusTone } from "@/lib/subscriptions/subscriptions-index.types";
import type { SubscriptionsActionableStatusLabels } from "./subscriptions-list-row";

// The container query lives on the row wrapper, not on the button: the button's own padding would shrink the queried content box below the pane width.
// The wide grid starts at 40rem (640px): the list pane at the minimum split beside the 480px detail pane stays in the narrow layout,
// and the dedicated tag column has room for two chips plus the remaining count without clipping.
export const subscriptionsListRowButtonVariants = cva(
  [
    MOTION_CONTEXTUAL_SURFACE_CLASS_NAME,
    MOTION_INTERACTIVE_SURFACE_CLASS_NAME,
    "motion-list-item-enter motion-static-hover-surface block min-h-11 w-full rounded-md border px-3.5 py-2 text-left text-foreground select-none",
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

export function resolveSubscriptionRowStatusChip(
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
