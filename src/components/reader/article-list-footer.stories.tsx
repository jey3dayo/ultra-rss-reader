import type { Meta, StoryObj } from "@storybook/react-vite";
import { type CSSProperties, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fn } from "storybook/test";
import { ArticleFilterToggleButton, Button, ToggleGroup } from "@/design-system";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import { ArticleListFooter } from "./article-list-footer";

type FooterComparisonTheme = "light" | "dark";

type SlidingIndicatorGeometry = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type FooterModeDefinition = {
  value: ViewMode;
  labelKey: "filter_unread" | "filter_all" | "filter_starred";
};

const FOOTER_MODES = ["unread", "all", "starred"] as const satisfies readonly ViewMode[];

const FOOTER_MODE_DEFINITIONS = [
  { value: "unread", labelKey: "filter_unread" },
  { value: "all", labelKey: "filter_all" },
  { value: "starred", labelKey: "filter_starred" },
] satisfies readonly FooterModeDefinition[];

// Mirrors articleFilterInsetSelectionClassName without the per-button pressed background/shadow.
// The sliding variant moves that pressed surface as one shared indicator instead.
const slidingFooterButtonClassName =
  "h-11 rounded-md border-0 bg-transparent px-0 text-[0.82rem] font-medium tracking-[0.01em] shadow-none hover:bg-transparent focus-visible:bg-transparent focus-visible:outline-none data-[pressed]:bg-transparent disabled:cursor-default disabled:opacity-[0.45] disabled:text-muted-foreground disabled:hover:text-muted-foreground sm:rounded-md sm:bg-transparent sm:px-0 sm:text-(length:--font-size-sm) sm:font-medium sm:tracking-normal sm:shadow-none [&_[data-filter-toggle-content]]:rounded-md [&_[data-filter-toggle-content]]:px-3.5 [&_[data-filter-toggle-content]]:py-2 [&_[data-filter-toggle-content]]:transition-colors hover:[&_[data-filter-toggle-content]]:bg-surface-2/36 disabled:hover:[&_[data-filter-toggle-content]]:bg-transparent focus-visible:[&_[data-filter-toggle-content]]:bg-surface-2/56 focus-visible:[&_[data-filter-toggle-content]]:ring-2 focus-visible:[&_[data-filter-toggle-content]]:ring-focus-ring sm:[&_[data-filter-toggle-content]]:px-3";

const slidingFooterStyle = `
  [data-story-sliding-footer] button[data-pressed] [data-filter-toggle-content="true"] {
    background-color: transparent;
  }
`;

const filterFixtureArticles = [
  { id: "sample-unread-1", title: "Unread release notes", isRead: false, isStarred: false },
  { id: "sample-starred-1", title: "Starred design review", isRead: true, isStarred: true },
  { id: "sample-unread-2", title: "Unread incident report", isRead: false, isStarred: false },
  { id: "sample-read-1", title: "Read archive digest", isRead: true, isStarred: false },
] satisfies readonly { id: string; title: string; isRead: boolean; isStarred: boolean }[];

function isViewMode(value: string | undefined): value is ViewMode {
  return FOOTER_MODE_DEFINITIONS.some((mode) => mode.value === value);
}

function articleMatchesViewMode(article: (typeof filterFixtureArticles)[number], viewMode: ViewMode) {
  if (viewMode === "unread") return !article.isRead;
  if (viewMode === "starred") return article.isStarred;
  return true;
}

function StorybookThemeRoot({ theme, children }: { theme: FooterComparisonTheme; children: ReactNode }) {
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

function SlidingArticleListFooter({
  viewMode,
  modes,
  onSetViewMode,
}: {
  viewMode: ViewMode;
  modes: readonly ViewMode[];
  onSetViewMode: (mode: ViewMode) => void;
}) {
  const { t } = useTranslation("reader");
  const containerRef = useRef<HTMLDivElement>(null);
  const [indicatorGeometry, setIndicatorGeometry] = useState<SlidingIndicatorGeometry | null>(null);
  const visibleModes = FOOTER_MODE_DEFINITIONS.filter((mode) => modes.includes(mode.value));
  const handleChange = useCallback(
    (groupValue: string[]) => {
      const latest = groupValue[groupValue.length - 1];
      if (isViewMode(latest)) onSetViewMode(latest);
    },
    [onSetViewMode],
  );

  const measureIndicator = useCallback((mode: ViewMode) => {
    const container = containerRef.current;
    if (!container || container.dataset.viewMode !== mode) return;
    const selectedButton = container.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    const selectedContent = selectedButton?.querySelector<HTMLElement>('[data-filter-toggle-content="true"]');
    if (!selectedButton || !selectedContent) return;
    const containerBounds = container.getBoundingClientRect();
    const buttonBounds = selectedButton.getBoundingClientRect();
    const contentBounds = selectedContent.getBoundingClientRect();
    const nextGeometry: SlidingIndicatorGeometry = {
      left: contentBounds.left - containerBounds.left,
      // The pressed pill applies an existing 1px vertical lift; derive the untransformed top from
      // the button's center so measuring during a press transition cannot capture an intermediate y.
      top: buttonBounds.top - containerBounds.top + (buttonBounds.height - contentBounds.height) / 2,
      width: contentBounds.width,
      height: contentBounds.height,
    };
    setIndicatorGeometry((previous) =>
      previous !== null &&
      previous.left === nextGeometry.left &&
      previous.top === nextGeometry.top &&
      previous.width === nextGeometry.width &&
      previous.height === nextGeometry.height
        ? previous
        : nextGeometry,
    );
  }, []);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => measureIndicator(viewMode);
    measure();

    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(container);
    if (typeof window !== "undefined") {
      window.addEventListener("resize", measure);
    }

    return () => {
      observer?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", measure);
      }
    };
  }, [measureIndicator, viewMode]);

  const indicatorStyle: CSSProperties | undefined =
    indicatorGeometry === null
      ? undefined
      : {
          width: indicatorGeometry.width,
          height: indicatorGeometry.height,
          transform: `translate3d(${indicatorGeometry.left}px, ${indicatorGeometry.top}px, 0)`,
        };

  return (
    <>
      <style>{slidingFooterStyle}</style>
      <div
        data-story-sliding-footer=""
        data-testid="article-list-footer-sliding"
        className="flex min-h-11 items-center justify-center border-t border-[var(--subscriptions-pane-divider)] bg-[var(--workspace-header-surface)] px-4 backdrop-blur-sm"
      >
        <div ref={containerRef} data-view-mode={viewMode} className="relative flex items-center justify-center">
          {indicatorStyle ? (
            <span
              aria-hidden="true"
              data-testid="sliding-selection-indicator"
              data-selected-mode={viewMode}
              className="pointer-events-none absolute top-0 left-0 z-0 rounded-md bg-surface-2/72 shadow-active-inset-highlight transition-[transform,width,height] duration-(--motion-duration-contextual) ease-standard motion-safe:-mt-px motion-reduce:transition-none dark:bg-surface-3/72"
              style={indicatorStyle}
            />
          ) : null}
          <ToggleGroup
            value={[viewMode]}
            onValueChange={handleChange}
            className="relative z-10 flex items-center gap-1"
          >
            {visibleModes.map((mode) => {
              return (
                <ArticleFilterToggleButton
                  key={mode.value}
                  mode={mode.value}
                  value={mode.value}
                  pressed={viewMode === mode.value}
                  aria-label={t(mode.labelKey)}
                  className={slidingFooterButtonClassName}
                >
                  {t(mode.labelKey)}
                </ArticleFilterToggleButton>
              );
            })}
          </ToggleGroup>
        </div>
      </div>
    </>
  );
}

function ArticleListFooterComparison({
  modes,
  onSetViewMode,
}: {
  modes: readonly ViewMode[];
  onSetViewMode: (mode: ViewMode) => void;
}) {
  const { t } = useTranslation("reader");
  const [viewMode, setViewMode] = useState<ViewMode>("unread");
  const [theme, setTheme] = useState<FooterComparisonTheme>("light");
  const handleSetViewMode = useCallback(
    (mode: ViewMode) => {
      setViewMode(mode);
      onSetViewMode(mode);
    },
    [onSetViewMode],
  );
  const filteredArticles = filterFixtureArticles.filter((article) => articleMatchesViewMode(article, viewMode));
  const activeModeLabel = t(FOOTER_MODE_DEFINITIONS.find((mode) => mode.value === viewMode)?.labelKey ?? "filter_all");

  return (
    <StorybookThemeRoot theme={theme}>
      <div
        data-testid="article-list-footer-comparison"
        data-theme={theme}
        data-view-mode={viewMode}
        className="min-h-screen bg-background p-4 text-foreground"
      >
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Selected background comparison</h2>
              <p className="mt-1 max-w-[520px] text-xs leading-relaxed text-foreground-soft">
                Current baseline and the sliding selected background use the same modes and theme. The filtered list
                updates as soon as a mode changes.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              type="button"
              data-testid="comparison-theme-toggle"
              aria-pressed={theme === "dark"}
              onClick={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
            >
              Theme: {theme === "dark" ? "Dark" : "Light"}
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <section
              aria-labelledby="footer-variant-current-heading"
              data-testid="footer-variant-current"
              className="min-w-0"
            >
              <div className="mb-2">
                <h3 id="footer-variant-current-heading" className="text-xs font-semibold text-foreground">
                  Current baseline
                </h3>
                <p className="text-xs leading-relaxed text-foreground-soft">
                  The selected surface switches directly on the pressed button.
                </p>
              </div>
              <div className="overflow-hidden rounded-md border border-border bg-card shadow-elevation-1">
                <ArticleListFooter viewMode={viewMode} modes={modes} onSetViewMode={handleSetViewMode} />
              </div>
            </section>

            <section
              aria-labelledby="footer-variant-sliding-heading"
              data-testid="footer-variant-sliding"
              className="min-w-0"
            >
              <div className="mb-2">
                <h3 id="footer-variant-sliding-heading" className="text-xs font-semibold text-foreground">
                  Sliding selected background
                </h3>
                <p className="text-xs leading-relaxed text-foreground-soft">
                  Only the selected background moves and resizes to the destination pill; labels and icons stay in
                  place.
                </p>
              </div>
              <div className="overflow-hidden rounded-md border border-border bg-card shadow-elevation-1">
                <SlidingArticleListFooter viewMode={viewMode} modes={modes} onSetViewMode={handleSetViewMode} />
              </div>
            </section>
          </div>

          <section
            aria-labelledby="filtered-articles-heading"
            data-testid="filtered-articles-preview"
            className="rounded-md border border-border bg-card p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="filtered-articles-heading" className="text-xs font-semibold text-foreground">
                Filtered articles
              </h3>
              <span
                role="status"
                aria-live="polite"
                data-testid="filtered-articles-summary"
                data-filtered-count={filteredArticles.length}
                className="text-xs text-foreground-soft tabular-nums"
              >
                {activeModeLabel} · {filteredArticles.length}
              </span>
            </div>
            <ul aria-label="Filtered article samples" className="mt-2 space-y-1">
              {filteredArticles.map((article) => (
                <li
                  key={article.id}
                  data-testid={`filtered-article-${article.id}`}
                  className="flex items-center justify-between gap-2 text-xs text-foreground-soft"
                >
                  <span className="truncate">{article.title}</span>
                  <span className="shrink-0 text-[11px] text-foreground-muted">
                    {article.isStarred ? "Starred" : "Article"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </StorybookThemeRoot>
  );
}

const meta = {
  title: "Reader/Article List/ArticleListFooter",
  component: ArticleListFooter,
  tags: ["autodocs"],
  args: {
    viewMode: "all",
    modes: ["unread", "all", "starred"],
    disabledModes: [],
    onSetViewMode: fn(),
  },
  decorators: [
    (Story, { parameters }) =>
      parameters.footerComparison === true ? (
        <Story />
      ) : (
        <div className="bg-background p-4">
          <div className="w-full max-w-[320px] overflow-hidden rounded-md border border-border bg-card shadow-elevation-1">
            <Story />
          </div>
        </div>
      ),
  ],
} satisfies Meta<typeof ArticleListFooter>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AllSelected: Story = {};

export const UnreadSelected: Story = {
  args: {
    viewMode: "unread",
  },
};

export const StarredSelected: Story = {
  args: {
    viewMode: "starred",
  },
};

export const SelectedBackgroundComparison: Story = {
  parameters: {
    footerComparison: true,
    docs: {
      description: {
        story:
          "Compare the current baseline and sliding selected background with shared data/theme. Check light/dark, Unread → All → Starred and Unread ↔ Starred (crossing All), rapid clicks, keyboard activation, and reduced motion. Filtering updates immediately; with reduced motion the background switches instantly.",
      },
      story: { inline: false, height: "720px" },
    },
  },
  render: (args) => (
    <ArticleListFooterComparison modes={args.modes ?? FOOTER_MODES} onSetViewMode={args.onSetViewMode} />
  ),
};
