import { cva } from "class-variance-authority";
import { Plus, Search } from "lucide-react";
import type { RefObject } from "react";
import { Button, fieldControlSizeVariants, Input } from "@/design-system";

const LIST_HEADER_CONTROL_CLASS_NAME = fieldControlSizeVariants({ size: "wide" });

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
      variant="outline"
      disabled={disabled}
      onClick={selecting ? bulkSelection.onEnd : bulkSelection.onStart}
      className={`${LIST_HEADER_CONTROL_CLASS_NAME} shrink-0`}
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
      <Button
        type="button"
        variant="default"
        onClick={onAddFeed}
        className={`${LIST_HEADER_CONTROL_CLASS_NAME} shrink-0`}
      >
        <Plus aria-hidden="true" className="size-4" />
        {addFeedLabel}
      </Button>
    ) : null;
  const searchField = (
    <div className="relative w-full min-w-0 sm:max-w-[20rem]">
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
        className={`${LIST_HEADER_CONTROL_CLASS_NAME} rounded-md border-[var(--workspace-low-wire-section-border)] bg-[var(--workspace-low-wire-group-surface)] pl-10 pr-3 text-[0.88rem] shadow-none`}
      />
    </div>
  );

  return (
    <div className="mb-4 flex flex-col gap-3 border-b border-border/55 pb-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2
          ref={headingRef}
          tabIndex={-1}
          id={headingId}
          className="min-w-[4rem] truncate font-sans text-[1.08rem] font-semibold tracking-[-0.025em] text-foreground"
        >
          {heading}
        </h2>
        {bulkSelection ? (
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1 sm:justify-end">
            {searchField}
            <BulkSelectionToggle bulkSelection={bulkSelection} disabled={bulkToggleDisabled} />
            {addFeedButton}
          </div>
        ) : addFeedButton ? (
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1 sm:justify-end">
            {searchField}
            {addFeedButton}
          </div>
        ) : (
          searchField
        )}
      </div>
      {bulkRunStatus ? <SubscriptionsBulkRunStatusView status={bulkRunStatus} /> : null}
      {filterBar ? (
        <SubscriptionsFilterBar
          {...filterBar}
          trailing={keptBanner ? <SubscriptionsKeptBannerView banner={keptBanner} /> : undefined}
        />
      ) : keptBanner ? (
        <div className="flex flex-wrap justify-end">
          <SubscriptionsKeptBannerView banner={keptBanner} />
        </div>
      ) : null}
    </div>
  );
}
