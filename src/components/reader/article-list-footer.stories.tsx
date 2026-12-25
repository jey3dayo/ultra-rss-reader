import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useCallback, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fn } from "storybook/test";
import { ArticleFilterToggleButton, articleFilterInsetSelectionClassName, Button, ToggleGroup } from "@/design-system";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import { ArticleListFooter } from "./article-list-footer";

type FooterComparisonTheme = "light" | "dark";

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

// Story-local static reference of the pre-sliding treatment so the comparison
// continues to show what changed while the production footer validates the result.
function StaticBaselineArticleListFooter({
  viewMode,
  modes,
  onSetViewMode,
}: {
  viewMode: ViewMode;
  modes: readonly ViewMode[];
  onSetViewMode: (mode: ViewMode) => void;
}) {
  const { t } = useTranslation("reader");
  const visibleModes = FOOTER_MODE_DEFINITIONS.filter((mode) => modes.includes(mode.value));
  const handleChange = useCallback(
    (groupValue: string[]) => {
      const latest = groupValue[groupValue.length - 1];
      if (isViewMode(latest)) onSetViewMode(latest);
    },
    [onSetViewMode],
  );

  return (
    <div className="flex min-h-11 items-center justify-center border-t border-[var(--subscriptions-pane-divider)] bg-[var(--workspace-header-surface)] px-4 backdrop-blur-sm">
      <ToggleGroup value={[viewMode]} onValueChange={handleChange} className="flex items-center gap-1">
        {visibleModes.map((mode) => (
          <ArticleFilterToggleButton
            key={mode.value}
            mode={mode.value}
            value={mode.value}
            pressed={viewMode === mode.value}
            aria-label={t(mode.labelKey)}
            className={articleFilterInsetSelectionClassName}
          >
            {t(mode.labelKey)}
          </ArticleFilterToggleButton>
        ))}
      </ToggleGroup>
    </div>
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
                The static baseline and the production sliding selected background use the same modes and theme. The
                filtered list updates as soon as a mode changes.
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
                  Current baseline (static)
                </h3>
                <p className="text-xs leading-relaxed text-foreground-soft">
                  Previous treatment: the selected surface switches directly on the pressed button.
                </p>
              </div>
              <div className="overflow-hidden rounded-md border border-border bg-card shadow-elevation-1">
                <StaticBaselineArticleListFooter viewMode={viewMode} modes={modes} onSetViewMode={handleSetViewMode} />
              </div>
            </section>

            <section
              aria-labelledby="footer-variant-sliding-heading"
              data-testid="footer-variant-sliding"
              className="min-w-0"
            >
              <div className="mb-2">
                <h3 id="footer-variant-sliding-heading" className="text-xs font-semibold text-foreground">
                  Production sliding selected background
                </h3>
                <p className="text-xs leading-relaxed text-foreground-soft">
                  Production ArticleListFooter: only the selected background moves and resizes to the destination pill;
                  labels and icons stay in place.
                </p>
              </div>
              <div className="overflow-hidden rounded-md border border-border bg-card shadow-elevation-1">
                <ArticleListFooter viewMode={viewMode} modes={modes} onSetViewMode={handleSetViewMode} />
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
          "Compare the previous static baseline with the production sliding selected background using shared data/theme. Check light/dark, Unread → All → Starred and Unread ↔ Starred (crossing All), rapid clicks, keyboard activation, and reduced motion. Filtering updates immediately; with reduced motion the background switches instantly.",
      },
      story: { inline: false, height: "720px" },
    },
  },
  render: (args) => (
    <ArticleListFooterComparison modes={args.modes ?? FOOTER_MODES} onSetViewMode={args.onSetViewMode} />
  ),
};
