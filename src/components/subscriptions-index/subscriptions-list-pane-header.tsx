import { cva } from "class-variance-authority";
import { Plus, Search } from "lucide-react";
import type { RefObject } from "react";
import { Button, Input } from "@/design-system";
import { SubscriptionTagControls } from "./subscription-tags";
import { type SubscriptionsBulkRunStatus, SubscriptionsBulkRunStatusView } from "./subscriptions-bulk-run-status";
import type { SubscriptionsBulkSelection } from "./subscriptions-bulk-selection";
import { SubscriptionsFilterBar, type SubscriptionsFilterBarProps } from "./subscriptions-filter-bar";
import { type SubscriptionsKeptBanner, SubscriptionsKeptBannerView } from "./subscriptions-kept-banner";

const bulkToggleLabelVariants = cva(
  "col-start-1 row-start-1 transition-[opacity,visibility] duration-(--motion-duration-content-swap) ease-standard",
  {
    variants: {
      active: {
        true: "visible opacity-100",
        false: "invisible opacity-0",
      },
    },
  },
);

type SubscriptionsListPaneHeaderProps = {
  heading: string;
  headingId: string;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  searchQuery: string;
  searchLabel: string;
  searchPlaceholder: string;
  addFeedLabel?: string;
  onAddFeed?: () => void;
  filterBar?: SubscriptionsFilterBarProps;
  keptBanner?: SubscriptionsKeptBanner | null;
  bulkSelection?: SubscriptionsBulkSelection;
  bulkRunStatus?: SubscriptionsBulkRunStatus | null;
  bulkToggleDisabled: boolean;
  onSearchQueryChange: (query: string) => void;
};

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
      variant="ghost"
      disabled={disabled}
      onClick={selecting ? bulkSelection.onEnd : bulkSelection.onStart}
      size="multiline"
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

export function SubscriptionsListPaneHeader({
  heading,
  headingId,
  headingRef,
  searchQuery,
  searchLabel,
  searchPlaceholder,
  addFeedLabel,
  onAddFeed,
  filterBar,
  keptBanner,
  bulkSelection,
  bulkRunStatus,
  bulkToggleDisabled,
  onSearchQueryChange,
}: SubscriptionsListPaneHeaderProps) {
  const addFeedButton =
    addFeedLabel && onAddFeed ? (
      <Button type="button" variant="default" size="multiline" className="ml-auto" onClick={onAddFeed}>
        <Plus aria-hidden="true" className="size-4" />
        {addFeedLabel}
      </Button>
    ) : null;
  const searchField = (
    <div className="relative min-w-[min(100%,8rem)] flex-1 sm:max-w-[20rem]">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-soft"
      />
      <Input
        type="search"
        value={searchQuery}
        aria-label={searchLabel}
        placeholder={searchPlaceholder}
        onChange={(event) => onSearchQueryChange(event.currentTarget.value)}
        className="rounded-md border-[var(--workspace-low-wire-section-border)] bg-[var(--workspace-low-wire-group-surface)] pl-10 pr-3 text-[0.88rem] shadow-none"
      />
    </div>
  );

  return (
    <div className="mb-4 flex flex-col gap-3 border-b border-border/55 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2
          ref={headingRef}
          tabIndex={-1}
          id={headingId}
          className="min-w-0 break-words font-sans text-[1.08rem] font-semibold tracking-[-0.025em] text-foreground"
        >
          {heading}
        </h2>
        {addFeedButton}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {searchField}
        {bulkSelection ? (
          <div className="ml-auto max-w-full">
            <BulkSelectionToggle bulkSelection={bulkSelection} disabled={bulkToggleDisabled} />
          </div>
        ) : null}
      </div>
      <SubscriptionTagControls disabled={bulkToggleDisabled} />
      {bulkRunStatus ? <SubscriptionsBulkRunStatusView status={bulkRunStatus} /> : null}
      {filterBar ? <SubscriptionsFilterBar {...filterBar} /> : null}
      {keptBanner ? <SubscriptionsKeptBannerView banner={keptBanner} /> : null}
    </div>
  );
}
