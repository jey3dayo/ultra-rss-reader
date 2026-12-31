import { cn } from "cn";
import { Plus, Search } from "lucide-react";
import type { RefObject } from "react";
import { Button, fieldControlSizeVariants, Input } from "@/design-system";
import {
  SubscriptionActiveFilterConditions,
  SubscriptionFilterTrigger,
  SubscriptionTagLoadStatus,
} from "./subscription-tags";
import { type SubscriptionsBulkRunStatus, SubscriptionsBulkRunStatusView } from "./subscriptions-bulk-run-status";
import type { SubscriptionsFilterBarProps } from "./subscriptions-filter-bar";
import { SubscriptionsFilterRail } from "./subscriptions-filter-rail";
import { type SubscriptionsKeptBanner, SubscriptionsKeptBannerView } from "./subscriptions-kept-banner";
import { SubscriptionsLoadFailureBanner } from "./subscriptions-load-status";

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
  bulkRunStatus?: SubscriptionsBulkRunStatus | null;
  onSearchQueryChange: (query: string) => void;
};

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
  bulkRunStatus,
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
    <div className="relative min-w-[min(100%,8rem)] flex-1">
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
        className={cn(
          fieldControlSizeVariants({ size: "wide" }),
          "rounded-md border-[var(--workspace-low-wire-divider)] bg-[var(--workspace-low-wire-group-surface)] pl-10 pr-3 text-(length:--font-size-sm) shadow-none",
        )}
      />
    </div>
  );

  return (
    <div
      data-testid="subscriptions-list-pane-header"
      className="mb-3 flex min-w-0 flex-col gap-2 border-b border-border/55 pb-3"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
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
      <div data-testid="subscriptions-search-row" className="flex min-w-0 flex-wrap items-center gap-2">
        {searchField}
        <SubscriptionFilterTrigger />
      </div>
      <SubscriptionsFilterRail filterBar={filterBar} />
      <SubscriptionActiveFilterConditions />
      <SubscriptionTagLoadStatus />
      {filterBar?.loadFailure ? (
        <SubscriptionsLoadFailureBanner failure={filterBar.loadFailure} testId="subscriptions-summary-load-error" />
      ) : null}
      {bulkRunStatus ? <SubscriptionsBulkRunStatusView status={bulkRunStatus} /> : null}
      {keptBanner ? <SubscriptionsKeptBannerView banner={keptBanner} /> : null}
    </div>
  );
}
