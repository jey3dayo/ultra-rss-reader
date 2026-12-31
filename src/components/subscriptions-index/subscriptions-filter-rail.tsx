import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { readMatchMedia } from "@/lib/runtime/match-media-listener";
import { SubscriptionTagOverview, useSubscriptionTagOverviewVisible } from "./subscription-tags";
import { type SubscriptionsFilterBarProps, SubscriptionsSummaryOptions } from "./subscriptions-filter-bar";

type SubscriptionsFilterRailProps = {
  filterBar?: SubscriptionsFilterBarProps;
};

type RailEdges = { start: boolean; end: boolean };

const RAIL_EDGE_TOLERANCE_PX = 1;
const RAIL_FADE_CLASS_NAME =
  "pointer-events-none absolute inset-y-0 w-10 from-[color:var(--subscriptions-filter-rail-fade)] to-transparent";
const RAIL_SCROLL_BUTTON_CLASS_NAME =
  "absolute top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md border border-border/70 bg-surface-1/95 text-foreground-soft shadow-elevation-1 hover:bg-surface-3 hover:text-foreground";

function scrollRailByPage(rail: HTMLDivElement, direction: -1 | 1) {
  const delta = Math.max(160, Math.round(rail.clientWidth * 0.7)) * direction;
  const reducedMotion = readMatchMedia("(prefers-reduced-motion: reduce)")?.matches ?? false;
  if (typeof rail.scrollBy === "function") {
    rail.scrollBy({ left: delta, behavior: reducedMotion ? "auto" : "smooth" });
  } else {
    rail.scrollLeft += delta;
  }
}

function TagOverviewRail() {
  const railRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<RailEdges>({ start: false, end: false });

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const measure = () => {
      const start = rail.scrollLeft > RAIL_EDGE_TOLERANCE_PX;
      const end = rail.scrollLeft + rail.clientWidth < rail.scrollWidth - RAIL_EDGE_TOLERANCE_PX;
      setEdges((previous) => (previous.start === start && previous.end === end ? previous : { start, end }));
    };
    measure();
    rail.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(rail);
    const content = rail.firstElementChild;
    if (content instanceof HTMLElement) observer?.observe(content);
    return () => {
      rail.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);

  return (
    <div className="relative min-w-0 max-w-full">
      <div
        ref={railRef}
        data-testid="subscriptions-tag-overview-rail"
        className="-mx-1 -my-0.5 flex min-w-0 max-w-full scroll-px-9 items-center overflow-x-auto overflow-y-hidden px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <SubscriptionTagOverview />
      </div>
      {edges.start ? (
        <>
          <div aria-hidden="true" className={cn(RAIL_FADE_CLASS_NAME, "left-0 bg-linear-to-r")} />
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            data-testid="subscriptions-tag-rail-scroll-start"
            className={cn(RAIL_SCROLL_BUTTON_CLASS_NAME, "left-0.5")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const rail = railRef.current;
              if (rail) scrollRailByPage(rail, -1);
            }}
          >
            <ChevronLeft aria-hidden="true" className="size-3.5" />
          </button>
        </>
      ) : null}
      {edges.end ? (
        <>
          <div aria-hidden="true" className={cn(RAIL_FADE_CLASS_NAME, "right-0 bg-linear-to-l")} />
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            data-testid="subscriptions-tag-rail-scroll-end"
            className={cn(RAIL_SCROLL_BUTTON_CLASS_NAME, "right-0.5")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const rail = railRef.current;
              if (rail) scrollRailByPage(rail, 1);
            }}
          >
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </button>
        </>
      ) : null}
    </div>
  );
}

export function SubscriptionsFilterRail({ filterBar }: SubscriptionsFilterRailProps) {
  const hasTagOverview = useSubscriptionTagOverviewVisible();
  if (!hasTagOverview && !filterBar) return null;
  return (
    <div data-testid="subscriptions-filter-rail" className="flex min-w-0 max-w-full flex-col gap-1.5">
      {filterBar ? <SubscriptionsSummaryOptions model={filterBar.model} onSelect={filterBar.onSelect} /> : null}
      {hasTagOverview ? <TagOverviewRail /> : null}
    </div>
  );
}
