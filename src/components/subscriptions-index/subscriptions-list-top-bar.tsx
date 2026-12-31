import { cva } from "class-variance-authority";
import { Button } from "@/design-system";
import type { SubscriptionsBulkSelection } from "./subscriptions-bulk-selection";
import type { SubscriptionsKeptReset } from "./subscriptions-kept-banner";
import { SUBSCRIPTIONS_LIST_LEFT_COLUMN } from "./subscriptions-list-layout";

const bulkToggleLabelVariants = cva(
  "col-start-1 row-start-1 transition-[opacity,visibility] duration-(--motion-duration-content-swap) ease-standard motion-reduce:transition-none",
  {
    variants: {
      active: {
        true: "visible opacity-100",
        false: "invisible opacity-0",
      },
    },
  },
);

function BulkSelectionToggle({
  bulkSelection,
  disabled,
}: {
  bulkSelection: SubscriptionsBulkSelection;
  disabled: boolean;
}) {
  const selecting = bulkSelection.mode;

  return (
    <Button
      ref={bulkSelection.toggleButtonRef}
      type="button"
      variant={selecting ? "outline" : "ghost"}
      disabled={disabled}
      onClick={selecting ? bulkSelection.onEnd : bulkSelection.onStart}
      size="multiline"
      className="text-(length:--font-size-xs)"
    >
      <span className="grid justify-items-center">
        <span aria-hidden={selecting ? "true" : undefined} className={bulkToggleLabelVariants({ active: !selecting })}>
          {bulkSelection.labels.start}
        </span>
        <span aria-hidden={selecting ? undefined : "true"} className={bulkToggleLabelVariants({ active: selecting })}>
          {bulkSelection.labels.end}
        </span>
      </span>
    </Button>
  );
}

type SubscriptionsListTopBarProps = {
  bulkSelection?: SubscriptionsBulkSelection;
  bulkToggleDisabled: boolean;
  keptReset?: SubscriptionsKeptReset | null;
};

export function SubscriptionsListTopBar({
  bulkSelection,
  bulkToggleDisabled,
  keptReset,
}: SubscriptionsListTopBarProps) {
  if (!bulkSelection && !keptReset) {
    return null;
  }

  return (
    <div className={SUBSCRIPTIONS_LIST_LEFT_COLUMN.selectAllRow}>
      {bulkSelection ? <BulkSelectionToggle bulkSelection={bulkSelection} disabled={bulkToggleDisabled} /> : null}
      {keptReset ? (
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-(length:--font-size-2xs)">
          <p className="min-w-0 text-foreground-soft">{keptReset.scopeLabel}</p>
          <Button
            type="button"
            variant="ghost"
            size="multiline"
            className="text-(length:--font-size-sm)"
            onClick={keptReset.onReset}
          >
            {keptReset.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
