import { SubscriptionTagOverview, useSubscriptionTagOverviewVisible } from "./subscription-tags";
import { type SubscriptionsFilterBarProps, SubscriptionsSummaryOptions } from "./subscriptions-filter-bar";

type SubscriptionsFilterRailProps = {
  filterBar?: SubscriptionsFilterBarProps;
};

export function SubscriptionsFilterRail({ filterBar }: SubscriptionsFilterRailProps) {
  const hasTagOverview = useSubscriptionTagOverviewVisible();
  if (!hasTagOverview && !filterBar) return null;
  return (
    <div
      data-testid="subscriptions-filter-rail"
      className="-mx-1 -my-0.5 flex min-w-0 max-w-full items-center gap-2 overflow-x-auto overflow-y-hidden px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {hasTagOverview ? (
        <>
          <SubscriptionTagOverview />
          {filterBar ? (
            <span aria-hidden="true" className="h-6 w-px shrink-0 bg-[var(--workspace-low-wire-divider)]" />
          ) : null}
        </>
      ) : null}
      {filterBar ? <SubscriptionsSummaryOptions model={filterBar.model} onSelect={filterBar.onSelect} nowrap /> : null}
    </div>
  );
}
