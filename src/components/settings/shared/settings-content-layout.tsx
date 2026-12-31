import { cn } from "cn";
import { type CSSProperties, createContext, type ReactNode, use, useId } from "react";
import { useScrollOverflowState } from "@/components/settings/hooks/use-scroll-overflow-state";
import { FOCUSABLE_HEADING_CLASS_NAME } from "@/constants";
import { ScrollArea } from "@/design-system";
import { SETTINGS_PANE_INSET_CLASS } from "./settings-surface";

const HIDDEN_SCROLLBAR_CLASS = "[&>[data-slot='scroll-area-scrollbar']]:hidden";
const STABLE_BOTH_EDGES_SCROLLBAR_GUTTER_CLASS =
  "[&>[data-slot='scroll-area-viewport']]:[scrollbar-gutter:stable_both-edges]";

type SettingsContentLayoutProps = {
  title: string;
  subtitle?: string;
  headerSummary?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  titleControlId?: string;
  outerTestId?: string;
  contentTestId?: string;
  scrollBehavior?: "auto" | "always" | "never";
};

type SettingsToneVariables = CSSProperties & Record<"--section-heading-color" | "--form-row-label", string>;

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
  headerSummary,
  titleControlId,
}: {
  titleId: string;
  title: string;
  headerSummary?: ReactNode;
  titleControlId?: string;
}) {
  const titleControlProps = titleControlId
    ? { "data-settings-control": titleControlId, tabIndex: -1 }
    : { "data-settings-control": undefined, tabIndex: undefined };
  return (
    // Fixed header scrolls inside a capped height so a wrapped title cannot consume the body and footer on short viewports.
    // It stays keyboard-focusable so keyboard users can scroll a clipped title.
    <header
      data-testid="settings-content-header"
      tabIndex={0}
      className="flex max-h-[min(8rem,30dvh)] min-h-[4rem] shrink-0 items-center overflow-x-hidden overflow-y-auto border-[var(--settings-shell-divider-border)] py-0 backdrop-blur-sm [scrollbar-gutter:stable_both-edges] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset"
      style={{ backgroundColor: "var(--settings-shell-content-header)" }}
    >
      <div className={cn("my-auto flex min-h-10 w-full flex-wrap items-center gap-2 py-2", SETTINGS_PANE_INSET_CLASS)}>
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

export function SettingsContentLayout({
  title,
  subtitle,
  headerSummary,
  footer,
  children,
  titleControlId,
  outerTestId,
  contentTestId,
  scrollBehavior,
}: SettingsContentLayoutProps) {
  const titleId = useId();
  const inheritedScrollBehavior = use(SettingsContentScrollBehaviorContext);
  const resolvedScrollBehavior = scrollBehavior ?? inheritedScrollBehavior;
  const contentOverflow = useScrollOverflowState(children);
  const contentHasOverflow =
    resolvedScrollBehavior === "always"
      ? true
      : resolvedScrollBehavior === "never"
        ? false
        : contentOverflow.hasOverflow;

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
        headerSummary={headerSummary}
        titleControlId={titleControlId}
      />
      <div className="relative min-h-0 flex-1">
        <ScrollArea
          data-testid="settings-content-scroll-area"
          viewportRef={contentOverflow.viewportRef}
          contentClassName={cn("w-full", SETTINGS_PANE_INSET_CLASS, "pt-5 pb-12 sm:pt-6 sm:pb-12")}
          className={cn(
            "h-full min-h-0",
            !contentHasOverflow && HIDDEN_SCROLLBAR_CLASS,
            STABLE_BOTH_EDGES_SCROLLBAR_GUTTER_CLASS,
          )}
        >
          {subtitle ? (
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
