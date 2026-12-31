import { cva } from "class-variance-authority";
import { cn } from "cn";
import { type CSSProperties, createContext, type ReactNode, use, useId } from "react";
import { useScrollOverflowState } from "@/components/settings/hooks/use-scroll-overflow-state";
import { FOCUSABLE_HEADING_CLASS_NAME } from "@/constants";
import { ScrollArea } from "@/design-system";
import {
  SETTINGS_CARD_CONTENT_INSET_CLASS,
  SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS,
  SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS,
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_PANE_INSET_CLASS,
  SETTINGS_PANE_SCROLLBAR_GUTTER_CLASS,
} from "./settings-surface";

const HIDDEN_SCROLLBAR_CLASS = "[&>[data-slot='scroll-area-scrollbar']]:hidden";
const STABLE_BOTH_EDGES_SCROLLBAR_GUTTER_CLASS =
  "[&>[data-slot='scroll-area-viewport']]:[scrollbar-gutter:stable_both-edges]";

type SettingsTitleLayout = "sticky-centered" | "stacked-left";
// Omitted titleLayout uses the unified left-aligned layout; explicit legacy values keep their old geometry until callers migrate.
type SettingsResolvedTitleLayout = "unified" | SettingsTitleLayout;
type SettingsTitleAlign = boolean | "compact" | "dense";

function resolvesScrollbarGutter(titleLayout: SettingsResolvedTitleLayout, maxWidthClassName?: string): boolean {
  return titleLayout === "unified" || (titleLayout === "stacked-left" && maxWidthClassName !== undefined);
}

type SettingsContentLayoutProps = {
  title: string;
  subtitle?: string;
  headerSummary?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  titleLayout?: SettingsTitleLayout;
  maxWidthClassName?: string;
  alignTitleToCardContent?: SettingsTitleAlign;
  titleControlId?: string;
  outerTestId?: string;
  contentTestId?: string;
  scrollBehavior?: "auto" | "always" | "never";
};

type SettingsContentHeaderProps = {
  titleId: string;
  title: string;
  subtitle?: string;
  headerSummary?: ReactNode;
  titleLayout: SettingsResolvedTitleLayout;
  alignTitleToCardContent: SettingsTitleAlign;
  titleControlId?: string;
  maxWidthClassName?: string;
};

type SettingsToneVariables = CSSProperties & Record<"--section-heading-color" | "--form-row-label", string>;

const STACKED_HEADER_CLASS = "flex min-h-[4rem] shrink-0 items-center py-0 backdrop-blur-sm";

// Horizontal padding lives on the max-width box so the title stays aligned with the body
// content edge when maxWidthClassName caps the column.
const stackedHeaderContentVariants = cva(
  "flex min-h-10 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between",
  {
    variants: {
      alignToCardContent: {
        true: SETTINGS_CARD_CONTENT_INSET_CLASS,
        compact: SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS,
        dense: SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS,
        false: "px-5 sm:px-6",
      },
    },
  },
);

const toneVariables: SettingsToneVariables = {
  "--section-heading-color": "var(--settings-shell-section-label)",
  "--form-row-label": "var(--settings-shell-field-label)",
};

const SettingsContentScrollBehaviorContext = createContext<SettingsContentLayoutProps["scrollBehavior"]>("auto");

export function SettingsContentScrollBehaviorProvider({
  children,
  value,
}: {
  children: ReactNode;
  value: SettingsContentLayoutProps["scrollBehavior"];
}) {
  return (
    <SettingsContentScrollBehaviorContext.Provider value={value}>
      {children}
    </SettingsContentScrollBehaviorContext.Provider>
  );
}

function SettingsContentHeader({
  titleId,
  title,
  subtitle,
  headerSummary,
  titleLayout,
  alignTitleToCardContent,
  titleControlId,
  maxWidthClassName,
}: SettingsContentHeaderProps) {
  const titleControlProps = titleControlId
    ? { "data-settings-control": titleControlId, tabIndex: -1 }
    : { "data-settings-control": undefined, tabIndex: undefined };
  if (titleLayout === "sticky-centered") {
    return (
      <header
        data-testid="settings-content-header"
        className={cn(
          "flex min-h-[4rem] shrink-0 items-center justify-center px-5 text-center backdrop-blur-sm sm:px-8",
          SETTINGS_DIVIDER_CLASS,
        )}
        style={{ backgroundColor: "var(--settings-shell-content-header)" }}
      >
        <h2
          id={titleId}
          data-testid="settings-content-title"
          {...titleControlProps}
          className={cn(
            "font-sans text-[21px] leading-tight font-semibold tracking-[-0.02em] text-[color:var(--settings-shell-content-title)]",
            titleControlId && FOCUSABLE_HEADING_CLASS_NAME,
          )}
        >
          {title}
        </h2>
      </header>
    );
  }

  if (titleLayout === "unified") {
    return (
      <header
        data-testid="settings-content-header"
        className={cn(STACKED_HEADER_CLASS, SETTINGS_DIVIDER_CLASS, SETTINGS_PANE_SCROLLBAR_GUTTER_CLASS)}
        style={{ backgroundColor: "var(--settings-shell-content-header)" }}
      >
        <div className={cn("flex min-h-10 w-full flex-wrap items-center gap-2 py-2", SETTINGS_PANE_INSET_CLASS)}>
          <div className="min-w-0">
            <h2
              id={titleId}
              data-testid="settings-content-title"
              {...titleControlProps}
              className={cn(
                "min-w-0 wrap-anywhere font-sans text-[22px] font-medium tracking-[-0.03em] text-[color:var(--settings-shell-content-title)] sm:text-[24px]",
                titleControlId && FOCUSABLE_HEADING_CLASS_NAME,
              )}
            >
              {title}
            </h2>
          </div>
          {headerSummary ? (
            <div className="ms-auto flex flex-wrap items-center justify-end gap-2">{headerSummary}</div>
          ) : null}
        </div>
      </header>
    );
  }

  const headerContentClassName = cn("w-full", titleLayout === "stacked-left" && "mx-auto", maxWidthClassName);

  return (
    <header
      data-testid="settings-content-header"
      className={cn(
        STACKED_HEADER_CLASS,
        SETTINGS_DIVIDER_CLASS,
        resolvesScrollbarGutter(titleLayout, maxWidthClassName) && SETTINGS_PANE_SCROLLBAR_GUTTER_CLASS,
      )}
      style={{ backgroundColor: "var(--settings-shell-content-header)" }}
    >
      <div
        className={cn(
          headerContentClassName,
          stackedHeaderContentVariants({ alignToCardContent: alignTitleToCardContent }),
        )}
      >
        <div className="min-w-0">
          <h2
            id={titleId}
            data-testid="settings-content-title"
            {...titleControlProps}
            className={cn(
              "font-sans text-[22px] font-medium tracking-[-0.03em] text-[color:var(--settings-shell-content-title)] sm:text-[24px]",
              titleControlId && FOCUSABLE_HEADING_CLASS_NAME,
            )}
          >
            {title}
          </h2>
          {subtitle ? (
            <p className="max-w-[42rem] font-sans text-(length:--font-size-sm) leading-5 text-[color:var(--settings-shell-section-label)]">
              {subtitle}
            </p>
          ) : null}
        </div>
        {headerSummary ? <div className="w-full sm:w-auto sm:pl-4">{headerSummary}</div> : null}
      </div>
    </header>
  );
}

export function SettingsContentLayout({
  title,
  subtitle,
  headerSummary,
  footer,
  children,
  titleLayout,
  maxWidthClassName,
  alignTitleToCardContent = false,
  titleControlId,
  outerTestId,
  contentTestId,
  scrollBehavior,
}: SettingsContentLayoutProps) {
  const titleId = useId();
  const inheritedScrollBehavior = use(SettingsContentScrollBehaviorContext);
  const resolvedScrollBehavior = scrollBehavior ?? inheritedScrollBehavior;
  const resolvedTitleLayout: SettingsResolvedTitleLayout = titleLayout ?? "unified";
  const contentOverflow = useScrollOverflowState(children);
  const contentHasOverflow =
    resolvedScrollBehavior === "always"
      ? true
      : resolvedScrollBehavior === "never"
        ? false
        : contentOverflow.hasOverflow;
  const bodyContentClassName =
    resolvedTitleLayout === "unified"
      ? cn("w-full", SETTINGS_PANE_INSET_CLASS, "pt-5 pb-12 sm:pt-6 sm:pb-12")
      : cn(
          "w-full",
          resolvedTitleLayout === "sticky-centered" ? "px-5 py-6 sm:px-8 sm:py-8" : "p-5 sm:p-6",
          "pb-12 sm:pb-12",
          resolvedTitleLayout === "stacked-left" && "mx-auto",
          maxWidthClassName,
        );

  return (
    <section
      data-testid={outerTestId}
      aria-labelledby={titleId}
      style={toneVariables}
      className="flex h-full min-h-0 flex-col"
    >
      <SettingsContentHeader
        titleId={titleId}
        title={title}
        subtitle={subtitle}
        headerSummary={headerSummary}
        titleLayout={resolvedTitleLayout}
        alignTitleToCardContent={alignTitleToCardContent}
        titleControlId={titleControlId}
        maxWidthClassName={maxWidthClassName}
      />
      <div className="relative min-h-0 flex-1">
        <ScrollArea
          data-testid="settings-content-scroll-area"
          viewportRef={contentOverflow.viewportRef}
          contentClassName={bodyContentClassName}
          className={cn(
            "h-full min-h-0",
            !contentHasOverflow && HIDDEN_SCROLLBAR_CLASS,
            resolvesScrollbarGutter(resolvedTitleLayout, maxWidthClassName) && STABLE_BOTH_EDGES_SCROLLBAR_GUTTER_CLASS,
          )}
        >
          {resolvedTitleLayout === "unified" && subtitle ? (
            <p className="mb-4 max-w-[42rem] font-sans text-(length:--font-size-sm) leading-5 text-[color:var(--settings-shell-section-label)]">
              {subtitle}
            </p>
          ) : null}
          <div data-testid={contentTestId}>{children}</div>
        </ScrollArea>
        {contentHasOverflow ? (
          <div
            data-testid="settings-content-fade-bottom"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8"
            style={{ backgroundImage: "var(--settings-shell-content-fade-reverse)" }}
          />
        ) : null}
      </div>
      {footer}
    </section>
  );
}
