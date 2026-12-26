import { cn } from "cn";
import { ChevronDown, Plus, Search, UserRound } from "lucide-react";
import { type RefObject, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, FeedFavicon, Input, LabelChip, TagChip } from "@/design-system";
import { resolveSubscriptionStatusTone } from "@/lib/subscriptions/subscription-status-tone";
import { SubscriptionTwoPaneProposalDetail } from "./subscription-two-pane-demo-detail";
import {
  DEMO_ACCOUNT_DETAIL,
  DEMO_ACCOUNT_LABEL,
  DEMO_FILTER_BAR_MODEL,
  DEMO_LATEST_ARTICLE_LABELS,
  type DemoGroup,
  type DemoRow,
  findDemoRow,
  formatDemoUnreadCount,
} from "./subscription-two-pane-demo-fixtures";
import { SubscriptionsFilterBar } from "./subscriptions-filter-bar";

export type ProposalRowState = "normal" | "hover" | "selected" | "focus";

type RowStatusChip = { label: string; tone: "neutral" | "warning" | "danger" };

function resolveRowStatusChip(demoRow: DemoRow): RowStatusChip | null {
  if (demoRow.row.fetchError) {
    return { label: "Fetch error", tone: "danger" };
  }
  if (demoRow.row.status.labelKey === "normal") {
    return null;
  }
  return {
    label: demoRow.detailCandidate.statusLabel,
    tone: resolveSubscriptionStatusTone(demoRow.row.status.labelKey),
  };
}

function ProposalRowMeta({ demoRow }: { demoRow: DemoRow }) {
  const { row } = demoRow;
  const latest =
    row.latestArticleAt === null ? (
      DEMO_LATEST_ARTICLE_LABELS.none
    ) : row.latestArticleDays === null ? null : (
      <>
        <span className="sr-only">{DEMO_LATEST_ARTICLE_LABELS.srPrefix} </span>
        {DEMO_LATEST_ARTICLE_LABELS.formatDaysAgo(row.latestArticleDays)}
      </>
    );

  return (
    <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-foreground-soft @[25rem]:col-start-3 @[25rem]:flex-col @[25rem]:items-end @[25rem]:justify-center @[25rem]:gap-y-0.5 @[25rem]:text-right">
      {latest === null ? null : <span className="min-w-0 truncate">{latest}</span>}
      <span className="whitespace-nowrap tabular-nums">{formatDemoUnreadCount(row.feed.unread_count)}</span>
    </div>
  );
}

export function ProposalListRow({
  demoRow,
  selected,
  forcedState,
  onSelect,
}: {
  demoRow: DemoRow;
  selected: boolean;
  forcedState?: ProposalRowState;
  onSelect: (feedId: string) => void;
}) {
  const visualState = forcedState ?? (selected ? "selected" : "normal");
  const stateClassName =
    visualState === "selected"
      ? "border-[color:var(--subscriptions-list-row-selected-border)] bg-[color:var(--subscriptions-list-row-selected-surface)] shadow-[inset_2px_0_0_var(--control-active-warm)]"
      : visualState === "hover"
        ? "border-[color:var(--subscriptions-list-divider)] bg-[color:var(--subscriptions-list-row-hover)]"
        : visualState === "focus"
          ? "border-border-strong bg-surface-2/80 ring-2 ring-focus-ring"
          : "border-transparent bg-transparent hover:border-[color:var(--subscriptions-list-divider)] hover:bg-[color:var(--subscriptions-list-row-hover)]";
  const statusChip = resolveRowStatusChip(demoRow);
  const { row, tags } = demoRow;

  return (
    <button
      type="button"
      data-feed-id={row.feed.id}
      data-row-state={visualState}
      aria-pressed={selected}
      aria-current={selected ? "page" : undefined}
      onClick={() => onSelect(row.feed.id)}
      className={cn(
        "@container block min-h-11 w-full min-w-0 rounded-md border px-3 py-2 text-left text-foreground transition-[background-color,border-color,box-shadow] duration-150 ease-standard focus-visible:border-border-strong focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none motion-reduce:transition-none",
        stateClassName,
      )}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 @[25rem]:grid-cols-[auto_minmax(0,1fr)_auto]">
        <span
          className={cn(
            "row-span-2 inline-flex size-8 shrink-0 items-center justify-center rounded-md border @[25rem]:row-span-1",
            selected
              ? "bg-[color:var(--subscriptions-list-favicon-surface)]"
              : "bg-[color:var(--subscriptions-list-favicon-surface-muted)]",
          )}
          style={{ borderColor: "var(--subscriptions-list-divider)" }}
        >
          <FeedFavicon
            title={row.feed.title}
            url={row.feed.url}
            siteUrl={row.feed.site_url}
            iconUrl={row.feed.icon_url}
            size="md"
          />
        </span>
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="line-clamp-2 min-w-0 max-w-full break-words text-[0.92rem] font-semibold leading-snug tracking-[-0.015em] text-foreground">
              {row.feed.title}
            </span>
            {statusChip ? (
              <LabelChip tone={statusChip.tone} size="compact" className="shrink-0">
                {statusChip.label}
              </LabelChip>
            ) : null}
          </div>
          {tags.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {tags.map((tag) => (
                <TagChip key={tag.id} label={tag.name} color={tag.color} className="max-w-full" />
              ))}
            </div>
          ) : null}
        </div>
        <ProposalRowMeta demoRow={demoRow} />
      </div>
    </button>
  );
}

function ProposalGroupSection({
  group,
  expanded,
  selectedFeedId,
  forcedRowStates,
  onSelectFeed,
  onToggleGroup,
}: {
  group: DemoGroup;
  expanded: boolean;
  selectedFeedId: string | null;
  forcedRowStates?: Partial<Record<string, ProposalRowState>>;
  onSelectFeed: (feedId: string) => void;
  onToggleGroup: (groupKey: string) => void;
}) {
  const bodyId = useId();

  return (
    <div className="pt-1.5 first:pt-0">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => onToggleGroup(group.key)}
          className="flex min-h-9 w-full items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-left text-foreground-soft transition-colors duration-150 hover:bg-[color:var(--subscriptions-list-row-hover)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
              expanded ? "rotate-0" : "-rotate-90",
            )}
          />
          <span className="min-w-0 truncate text-[0.72rem] font-semibold uppercase tracking-[0.08em]">
            {group.label}
          </span>
          <span className="ml-auto shrink-0 text-[0.72rem] font-medium tabular-nums">{group.rows.length}</span>
        </button>
      </h2>
      <div
        id={bodyId}
        hidden={!expanded}
        aria-hidden={expanded ? "false" : "true"}
        inert={expanded ? undefined : true}
        className="pt-1"
      >
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {group.rows.map((demoRow) => (
            <li key={demoRow.row.feed.id}>
              <ProposalListRow
                demoRow={demoRow}
                selected={selectedFeedId === demoRow.row.feed.id}
                forcedState={forcedRowStates?.[demoRow.row.feed.id]}
                onSelect={onSelectFeed}
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ProposalListPane({
  groups,
  selectedFeedId,
  onSelectFeed,
  searchQuery,
  searchLabel,
  searchPlaceholder,
  onSearchQueryChange,
  isGroupExpanded,
  onToggleGroup,
  forcedRowStates,
  hidden,
  listScrollRef,
  searchInputRef,
  onListScroll,
}: {
  groups: DemoGroup[];
  selectedFeedId: string | null;
  onSelectFeed: (feedId: string) => void;
  searchQuery: string;
  searchLabel: string;
  searchPlaceholder: string;
  onSearchQueryChange: (query: string) => void;
  isGroupExpanded: (groupKey: string) => boolean;
  onToggleGroup: (groupKey: string) => void;
  forcedRowStates?: Partial<Record<string, ProposalRowState>>;
  hidden: boolean;
  listScrollRef: RefObject<HTMLDivElement | null>;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onListScroll: (scrollTop: number) => void;
}) {
  return (
    <section
      aria-label="Subscription list"
      data-testid="subscription-two-pane-list"
      className={cn("flex min-h-0 min-w-0 flex-col bg-[color:var(--subscriptions-list-surface)]", hidden && "hidden")}
      {...(hidden ? { inert: true, "aria-hidden": "true" } : {})}
    >
      <div className="shrink-0 space-y-2 px-4 pb-2 pt-3 sm:px-5">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-soft"
          />
          <Input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            aria-label={searchLabel}
            placeholder={searchPlaceholder}
            onChange={(event) => onSearchQueryChange(event.currentTarget.value)}
            className="rounded-md border-[color:var(--workspace-low-wire-section-border)] bg-[color:var(--workspace-low-wire-group-surface)] pl-10 pr-3 text-[0.88rem] shadow-none"
          />
        </div>
        <SubscriptionsFilterBar model={DEMO_FILTER_BAR_MODEL} onSelect={() => undefined} />
      </div>
      <div
        ref={listScrollRef}
        data-testid="subscription-two-pane-list-scroll"
        className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-4"
        onScroll={(event) => onListScroll(event.currentTarget.scrollTop)}
      >
        {groups.length === 0 ? (
          <p className="px-2 py-6 text-sm text-foreground-soft">No subscriptions match this search.</p>
        ) : (
          groups.map((group) => (
            <ProposalGroupSection
              key={group.key}
              group={group}
              expanded={isGroupExpanded(group.key)}
              selectedFeedId={selectedFeedId}
              forcedRowStates={forcedRowStates}
              onSelectFeed={onSelectFeed}
              onToggleGroup={onToggleGroup}
            />
          ))
        )}
      </div>
    </section>
  );
}

export type SubscriptionTwoPaneProposalProps = {
  groups: DemoGroup[];
  selectedFeedId: string | null;
  onSelectFeed: (feedId: string) => void;
  accountLabel?: string;
  accountDetail?: string;
  addFeedLabel?: string;
  onAddFeed?: () => void;
  onEditFeed?: (feedId: string) => void;
  onUnsubscribe?: (feedId: string) => void;
  onReloadFeed?: (feedId: string) => void;
  searchQuery: string;
  searchLabel?: string;
  searchPlaceholder?: string;
  onSearchQueryChange: (query: string) => void;
  isGroupExpanded: (groupKey: string) => boolean;
  onToggleGroup: (groupKey: string) => void;
  layout?: "wide" | "narrow";
  narrowPane?: "list" | "detail";
  initialNarrowPane?: "list" | "detail";
  onNarrowPaneChange?: (pane: "list" | "detail") => void;
  refetchingFeedIds?: ReadonlySet<string>;
  forcedRowStates?: Partial<Record<string, ProposalRowState>>;
  className?: string;
};

export function SubscriptionTwoPaneProposal({
  groups,
  selectedFeedId,
  onSelectFeed,
  accountLabel = DEMO_ACCOUNT_LABEL,
  accountDetail = DEMO_ACCOUNT_DETAIL,
  addFeedLabel = "Add feed",
  onAddFeed,
  onEditFeed,
  onUnsubscribe,
  onReloadFeed,
  searchQuery,
  searchLabel = "Search subscriptions",
  searchPlaceholder = "Search subscriptions",
  onSearchQueryChange,
  isGroupExpanded,
  onToggleGroup,
  layout = "wide",
  narrowPane: controlledNarrowPane,
  initialNarrowPane = "list",
  onNarrowPaneChange,
  refetchingFeedIds,
  forcedRowStates,
  className,
}: SubscriptionTwoPaneProposalProps) {
  const [internalNarrowPane, setInternalNarrowPane] = useState<"list" | "detail">(initialNarrowPane);
  const narrowPane = controlledNarrowPane ?? internalNarrowPane;
  const listScrollRef = useRef<HTMLDivElement>(null);
  const listSearchInputRef = useRef<HTMLInputElement>(null);
  const savedScrollTopRef = useRef(0);
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousPaneRef = useRef<"list" | "detail">(narrowPane);
  const selectedDemoRow = findDemoRow(selectedFeedId);
  const isRefetching = selectedFeedId !== null && (refetchingFeedIds?.has(selectedFeedId) ?? false);

  const setNarrowPane = (pane: "list" | "detail") => {
    if (controlledNarrowPane === undefined) {
      setInternalNarrowPane(pane);
    }
    onNarrowPaneChange?.(pane);
  };

  const handleSelectFeed = (feedId: string) => {
    onSelectFeed(feedId);
    if (layout === "narrow") {
      setNarrowPane("detail");
    }
  };

  const handleBackToList = () => {
    setNarrowPane("list");
  };

  useLayoutEffect(() => {
    if (layout !== "narrow") {
      previousPaneRef.current = narrowPane;
      return;
    }
    const previous = previousPaneRef.current;
    previousPaneRef.current = narrowPane;
    if (narrowPane === "list" && previous === "detail") {
      const scrollRegion = listScrollRef.current;
      if (scrollRegion) {
        scrollRegion.scrollTop = savedScrollTopRef.current;
      }
      const buttons = Array.from(
        listScrollRef.current?.querySelectorAll<HTMLButtonElement>("[data-feed-id]") ?? [],
      ).filter((button) => button.closest("[hidden]") === null);
      const selectedButton = buttons.find((button) => button.dataset.feedId === selectedFeedId);
      const focusTarget = selectedButton ?? buttons[0];
      if (focusTarget) {
        focusTarget.focus({ preventScroll: true });
      } else {
        listSearchInputRef.current?.focus({ preventScroll: true });
      }
    } else if (narrowPane === "detail" && previous === "list") {
      detailHeadingRef.current?.focus({ preventScroll: true });
    }
  }, [layout, narrowPane, selectedFeedId]);

  const listPane = (hidden: boolean) => (
    <ProposalListPane
      groups={groups}
      selectedFeedId={selectedFeedId}
      onSelectFeed={handleSelectFeed}
      searchQuery={searchQuery}
      searchLabel={searchLabel}
      searchPlaceholder={searchPlaceholder}
      onSearchQueryChange={onSearchQueryChange}
      isGroupExpanded={isGroupExpanded}
      onToggleGroup={onToggleGroup}
      forcedRowStates={forcedRowStates}
      hidden={hidden}
      listScrollRef={listScrollRef}
      searchInputRef={listSearchInputRef}
      onListScroll={(scrollTop) => {
        if (layout === "wide" || narrowPane === "list") {
          savedScrollTopRef.current = scrollTop;
        }
      }}
    />
  );

  const detailPane = (hidden: boolean, onBack?: () => void) => (
    <SubscriptionTwoPaneProposalDetail
      demoRow={selectedDemoRow}
      isRefetching={isRefetching}
      hidden={hidden}
      onEdit={selectedFeedId ? () => onEditFeed?.(selectedFeedId) : undefined}
      onUnsubscribe={selectedFeedId ? () => onUnsubscribe?.(selectedFeedId) : undefined}
      onReload={selectedFeedId ? () => onReloadFeed?.(selectedFeedId) : undefined}
      onBack={onBack}
      backLabel="Back to list"
      headingRef={detailHeadingRef}
      className={layout === "wide" ? "border-l border-[color:var(--subscriptions-pane-divider)]" : undefined}
    />
  );

  return (
    <div
      data-testid="subscription-two-pane-proposal"
      data-layout={layout}
      className={cn("flex h-full min-h-0 flex-col bg-background text-foreground", className)}
    >
      <header
        data-testid="subscription-two-pane-shared-header"
        className="@container flex min-h-12 shrink-0 items-center gap-2 border-b border-[color:var(--subscriptions-pane-divider)] px-4 py-2 sm:px-5"
        style={{ backgroundColor: "var(--workspace-header-surface)" }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h1 className="shrink-0 font-sans text-[1.05rem] font-semibold tracking-[-0.025em] text-foreground">
            Subscriptions
          </h1>
          <span aria-hidden="true" className="shrink-0 text-foreground-soft">
            ·
          </span>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-foreground-soft">
            <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{accountLabel}</span>
            <span aria-hidden="true" className="hidden shrink-0 @[26rem]:inline">
              ·
            </span>
            <span className="hidden truncate @[26rem]:inline">{accountDetail}</span>
          </span>
        </div>
        <Button type="button" variant="default" size="sm" className="shrink-0" onClick={onAddFeed ?? (() => undefined)}>
          <Plus aria-hidden="true" className="size-3.5" />
          {addFeedLabel}
        </Button>
      </header>
      {layout === "wide" ? (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_480px]">
          {listPane(false)}
          {detailPane(false)}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {listPane(narrowPane === "detail")}
          {detailPane(narrowPane === "list", handleBackToList)}
        </div>
      )}
    </div>
  );
}
