import type { Meta, StoryObj } from "@storybook/react-vite";
import { cn } from "cn";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LabelChip } from "@/design-system";
import { SubscriptionTwoPaneCurrent } from "./subscription-two-pane-demo-current";
import {
  DEMO_ERROR_FEED_ID,
  DEMO_GROUPS,
  DEMO_SELECTED_FEED_ID,
  filterDemoGroups,
  findDemoRow,
} from "./subscription-two-pane-demo-fixtures";
import {
  ProposalListRow,
  type ProposalRowState,
  SubscriptionTwoPaneProposal,
} from "./subscription-two-pane-demo-proposal";

type DemoTheme = "light" | "dark";
type DemoLayout = "wide" | "narrow";
type DemoVariant = "comparison" | "row-states";
type NarrowPane = "list" | "detail";

const noop = () => undefined;

function StorybookThemeRoot({ theme, children }: { theme: DemoTheme; children: ReactNode }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousDark = root.classList.contains("dark");
    root.classList.toggle("dark", theme === "dark");
    return () => {
      root.classList.toggle("dark", previousDark);
    };
  }, [theme]);

  return children;
}

type TwoPaneDemoCanvasProps = {
  theme: DemoTheme;
  layout: DemoLayout;
  selectedFeedId: string | null;
  variant?: DemoVariant;
  showCurrent?: boolean;
  showProposal?: boolean;
  initialNarrowPane?: NarrowPane;
  initialRefetchingFeedId?: string | null;
  description?: string;
};

function ComparisonCanvas({
  theme,
  layout,
  selectedFeedId: initialSelectedFeedId,
  showCurrent = true,
  showProposal = true,
  initialNarrowPane = "list",
  initialRefetchingFeedId = null,
  description = "Current production panes and the accepted two-pane proposal use the same fixture data. Select rows, search, collapse folders, show full URLs, copy URLs, and retry or reload to inspect states.",
}: TwoPaneDemoCanvasProps) {
  const [selectedFeedId, setSelectedFeedId] = useState<string | null>(initialSelectedFeedId);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [narrowPane, setNarrowPane] = useState<NarrowPane>(initialNarrowPane);
  const [refetchingFeedIds, setRefetchingFeedIds] = useState<ReadonlySet<string>>(
    () => new Set(initialRefetchingFeedId ? [initialRefetchingFeedId] : []),
  );
  const reloadTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (reloadTimerRef.current !== null) {
        window.clearTimeout(reloadTimerRef.current);
      }
    },
    [],
  );

  const visibleGroups = useMemo(() => filterDemoGroups(DEMO_GROUPS, searchQuery), [searchQuery]);
  const visibleListGroups = useMemo(
    () =>
      visibleGroups.map((group) => ({
        key: group.key,
        folderId: group.folderId,
        label: group.label,
        rows: group.rows.map((demoRow) => demoRow.row),
      })),
    [visibleGroups],
  );

  const isGroupExpanded = (groupKey: string) => !collapsedGroups.has(groupKey);
  const handleToggleGroup = (groupKey: string) => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  };

  const handleSearchChange = (query: string) => {
    setSearchQuery(query);
    const nextVisibleFeedIds = filterDemoGroups(DEMO_GROUPS, query).flatMap((group) =>
      group.rows.map((demoRow) => demoRow.row.feed.id),
    );
    setSelectedFeedId((current) =>
      current !== null && nextVisibleFeedIds.includes(current) ? current : (nextVisibleFeedIds[0] ?? null),
    );
  };

  const handleReloadFeed = (feedId: string) => {
    if (reloadTimerRef.current !== null) {
      window.clearTimeout(reloadTimerRef.current);
    }
    setRefetchingFeedIds(new Set([feedId]));
    reloadTimerRef.current = window.setTimeout(() => {
      setRefetchingFeedIds(new Set());
      reloadTimerRef.current = null;
    }, 1500);
  };

  return (
    <div
      data-testid="subscription-two-pane-demo"
      data-theme={theme}
      data-layout={layout}
      className="min-h-screen bg-background p-4 text-foreground sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Subscription list and detail layout comparison</h2>
            <p className="mt-1 max-w-[820px] text-xs leading-relaxed text-foreground-soft">{description}</p>
          </div>
          <div className="flex items-center gap-2">
            <LabelChip tone="neutral" size="compact">
              {theme === "dark" ? "Dark" : "Light"}
            </LabelChip>
            <LabelChip tone="neutral" size="compact">
              {layout === "wide" ? "Wide panes" : "Narrow panes"}
            </LabelChip>
          </div>
        </header>
        <div className={cn("flex min-w-0", layout === "wide" ? "flex-col gap-6" : "flex-wrap items-start gap-6")}>
          {showCurrent ? (
            <section
              aria-labelledby="two-pane-current-heading"
              className={cn("min-w-0", layout === "narrow" && "w-[390px] max-w-full")}
            >
              <div className="mb-2">
                <h3 id="two-pane-current-heading" className="text-xs font-semibold text-foreground">
                  Current
                </h3>
                <p className="text-xs leading-relaxed text-foreground-soft">
                  {layout === "narrow"
                    ? "Production narrow panes stacked inside the rounded inner frame, including the visible Back to list action."
                    : "Production panes inside the rounded inner frame with duplicate headings and the bottom action rail."}
                </p>
              </div>
              <div
                className={cn(
                  "overflow-hidden rounded-xl border border-border bg-background shadow-elevation-1",
                  layout === "wide" ? "h-[720px]" : "h-[680px] overflow-y-auto",
                )}
              >
                <SubscriptionTwoPaneCurrent
                  groups={visibleListGroups}
                  selectedFeedId={selectedFeedId}
                  onSelectFeed={setSelectedFeedId}
                  searchQuery={searchQuery}
                  onSearchQueryChange={handleSearchChange}
                  isGroupExpanded={isGroupExpanded}
                  onToggleGroup={handleToggleGroup}
                  refetchingFeedIds={refetchingFeedIds}
                  layout={layout}
                  onReloadFeed={handleReloadFeed}
                  onEditFeed={noop}
                  onUnsubscribe={noop}
                  onAddFeed={noop}
                />
              </div>
            </section>
          ) : null}
          {showProposal ? (
            <section
              aria-labelledby="two-pane-proposal-heading"
              className={cn("min-w-0", layout === "narrow" && "w-[390px] max-w-full")}
            >
              <div className="mb-2">
                <h3 id="two-pane-proposal-heading" className="text-xs font-semibold text-foreground">
                  Accepted proposal
                </h3>
                <p className="text-xs leading-relaxed text-foreground-soft">
                  Shared header, thin divider, folder headings, gently emphasized selection, and detail ordered by
                  name/status, activity, then settings and links.
                </p>
              </div>
              <div
                className={cn(
                  "overflow-hidden rounded-xl border border-border bg-background shadow-elevation-1",
                  layout === "wide" ? "h-[720px]" : "h-[680px]",
                )}
              >
                <SubscriptionTwoPaneProposal
                  groups={visibleGroups}
                  selectedFeedId={selectedFeedId}
                  onSelectFeed={setSelectedFeedId}
                  onAddFeed={noop}
                  onEditFeed={noop}
                  onUnsubscribe={noop}
                  onReloadFeed={handleReloadFeed}
                  searchQuery={searchQuery}
                  onSearchQueryChange={handleSearchChange}
                  isGroupExpanded={isGroupExpanded}
                  onToggleGroup={handleToggleGroup}
                  layout={layout}
                  narrowPane={narrowPane}
                  onNarrowPaneChange={setNarrowPane}
                  refetchingFeedIds={refetchingFeedIds}
                />
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function RowStatesCanvas({ theme }: { theme: DemoTheme }) {
  const demoRow = findDemoRow(DEMO_SELECTED_FEED_ID);
  if (!demoRow) {
    throw new Error("Demo fixture is missing the selected row");
  }
  const states = [
    { state: "normal", label: "Normal", selected: false },
    { state: "hover", label: "Hover", selected: false },
    { state: "selected", label: "Selected", selected: true },
    { state: "focus", label: "Keyboard focus", selected: false },
  ] satisfies readonly { state: ProposalRowState; label: string; selected: boolean }[];

  return (
    <div
      data-testid="subscription-two-pane-row-states"
      data-theme={theme}
      className="min-h-screen bg-background p-4 text-foreground sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4">
        <header>
          <h2 className="text-sm font-semibold text-foreground">Row states — accepted proposal</h2>
          <p className="mt-1 text-xs leading-relaxed text-foreground-soft">
            Normal, hover, selected, and keyboard focus states use the same long-name feed with multiple tags. Current
            rows use production SubscriptionsListRow; inspect hover, focus, and selection interactively in the
            comparison stories.
          </p>
        </header>
        <div className="grid gap-3 sm:grid-cols-2">
          {states.map(({ state, label, selected }) => (
            <section
              key={state}
              aria-label={`${label} row state`}
              className="rounded-md border border-border/70 bg-[color:var(--subscriptions-list-surface)] p-2"
            >
              <h3 className="mb-1.5 px-1 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-foreground-soft">
                {label}
              </h3>
              <ProposalListRow demoRow={demoRow} selected={selected} forcedState={state} onSelect={noop} />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function TwoPaneDemoCanvas(props: TwoPaneDemoCanvasProps) {
  return (
    <StorybookThemeRoot theme={props.theme}>
      {props.variant === "row-states" ? <RowStatesCanvas theme={props.theme} /> : <ComparisonCanvas {...props} />}
    </StorybookThemeRoot>
  );
}

const meta = {
  title: "Subscriptions/Detail/SubscriptionTwoPaneDemo",
  component: TwoPaneDemoCanvas,
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
    docs: { story: { inline: false, height: "calc(780px + 2rem)" } },
  },
  args: {
    theme: "light",
    layout: "wide",
    selectedFeedId: DEMO_SELECTED_FEED_ID,
    variant: "comparison",
    showCurrent: true,
    showProposal: true,
    initialNarrowPane: "list",
    initialRefetchingFeedId: null,
  },
} satisfies Meta<typeof TwoPaneDemoCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WideLight: Story = {};

export const WideDark: Story = {
  args: { theme: "dark" },
};

export const NarrowLight: Story = {
  args: { layout: "narrow" },
};

export const NarrowDark: Story = {
  args: { layout: "narrow", theme: "dark" },
};

const narrowDetailArgs = {
  layout: "narrow",
  initialNarrowPane: "detail",
  showCurrent: false,
  description:
    "Narrow detail state: choosing a row moves from the list to detail; Back to list restores the list scroll position and focus to the selected row.",
} satisfies Partial<TwoPaneDemoCanvasProps>;

export const NarrowDetailLight: Story = {
  args: narrowDetailArgs,
};

export const NarrowDetailDark: Story = {
  args: { ...narrowDetailArgs, theme: "dark" },
};

const narrowDetailEmptyArgs = {
  layout: "narrow",
  initialNarrowPane: "detail",
  showCurrent: false,
  selectedFeedId: null,
  description: "Narrow empty detail: clearing the selection keeps Back to list available so the list can be reopened.",
} satisfies Partial<TwoPaneDemoCanvasProps>;

export const NarrowDetailEmptyLight: Story = {
  args: narrowDetailEmptyArgs,
};

export const NarrowDetailEmptyDark: Story = {
  args: { ...narrowDetailEmptyArgs, theme: "dark" },
};

const errorStateArgs = {
  selectedFeedId: DEMO_ERROR_FEED_ID,
  description:
    "Error state: selecting the feed with a fetch error puts the reason and Retry ahead of activity and settings.",
} satisfies Partial<TwoPaneDemoCanvasProps>;

export const ErrorStateLight: Story = {
  args: errorStateArgs,
};

export const ErrorStateDark: Story = {
  args: { ...errorStateArgs, theme: "dark" },
};

const refetchingStateArgs = {
  initialRefetchingFeedId: DEMO_SELECTED_FEED_ID,
  description: "Refetching state: normal reload is secondary; selecting Reload feed shows the refetching state.",
} satisfies Partial<TwoPaneDemoCanvasProps>;

export const RefetchingStateLight: Story = {
  args: refetchingStateArgs,
};

export const RefetchingStateDark: Story = {
  args: { ...refetchingStateArgs, theme: "dark" },
};

export const RowStatesLight: Story = {
  args: { variant: "row-states" },
};

export const RowStatesDark: Story = {
  args: { variant: "row-states", theme: "dark" },
};
