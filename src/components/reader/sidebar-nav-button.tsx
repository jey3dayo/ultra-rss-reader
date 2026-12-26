import { cva } from "class-variance-authority";
import { cn } from "cn";
import type { ComponentPropsWithoutRef, ReactNode, Ref } from "react";
import { useId } from "react";
import { MOTION_DATA_SIDEBAR_BADGE_LEAVING_ATTRIBUTE, MOTION_SIDEBAR_BADGE_CLASS_NAME } from "@/constants";
import { MotionNumber, SIDEBAR_RIGHT_RAIL_CLASS_NAME } from "@/design-system";
import { useUiStore } from "@/stores/ui-store";
import { useSidebarNavButtonTrailing } from "./hooks/sidebar/use-sidebar-nav-button-trailing";
import type { SidebarDensity } from "./sidebar-density";
import { getSidebarDensityTokens } from "./sidebar-density";

type SidebarNavButtonProps = ComponentPropsWithoutRef<"button"> & {
  children?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
  activePane?: boolean;
  registerSidebarNavigationTarget?: boolean;
  selectedIndicatorMode?: "always" | "hide-on-row-hover" | "hidden";
  selectedIndicatorTone?: "accent" | "neutral";
  size?: "default" | "compact";
  density?: SidebarDensity;
  contentClassName?: string;
  ref?: Ref<HTMLButtonElement>;
  trailingClassName?: string;
  /** Tooltip for the trailing badge (e.g. exact unread count when the label is capped). */
  trailingTitle?: string;
  /**
   * Keeps rendering the last non-empty `trailing` value, fading it out
   * instead of unmounting it the instant `trailing` becomes empty (e.g. an
   * unread count dropping to 0). Opt-in: callers that rely on `trailing`
   * disappearing immediately (smart views, tag list, the account service
   * picker) must not set this.
   */
  trailingKeepLastOnClear?: boolean;
};

type SidebarNavButtonTrailingBadgeProps = {
  trailing: ReactNode;
  isLeaving: boolean;
  className: string;
  title?: string;
};

function SidebarNavButtonTrailingBadge({ trailing, isLeaving, className, title }: SidebarNavButtonTrailingBadgeProps) {
  if (trailing === null || trailing === undefined) {
    return null;
  }
  const hideAbbreviatedCountFromAccessibilityTree = isLeaving || Boolean(title);
  return (
    <span
      className={cn(MOTION_SIDEBAR_BADGE_CLASS_NAME, "shrink-0")}
      title={title}
      aria-hidden={hideAbbreviatedCountFromAccessibilityTree ? "true" : undefined}
      {...{ [MOTION_DATA_SIDEBAR_BADGE_LEAVING_ATTRIBUTE]: isLeaving ? "true" : undefined }}
    >
      {typeof trailing === "string" || typeof trailing === "number" ? (
        <MotionNumber key={trailing} value={trailing} className={className} />
      ) : (
        <span className={className}>{trailing}</span>
      )}
    </span>
  );
}

const selectedIndicatorVariants = cva(
  "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:transition-opacity before:duration-150",
  {
    variants: {
      tone: {
        accent: "before:bg-primary/85",
        neutral: "before:bg-border-strong/70 before:opacity-70",
      },
    },
    defaultVariants: {
      tone: "accent",
    },
  },
);

type SidebarNavButtonSelection = {
  selected: boolean;
  activePane: boolean;
  selectedIndicatorMode: NonNullable<SidebarNavButtonProps["selectedIndicatorMode"]>;
  selectedIndicatorTone: NonNullable<SidebarNavButtonProps["selectedIndicatorTone"]>;
};

type SidebarNavButtonTokens = ReturnType<typeof getSidebarDensityTokens>;

function selectedSurfaceClassName(activePane: boolean): string {
  return activePane
    ? "bg-[image:var(--sidebar-selection-gradient)] text-[var(--sidebar-selection-foreground)] focus-visible:bg-[image:var(--sidebar-selection-gradient)]"
    : "bg-[image:var(--sidebar-selection-gradient)] text-sidebar-foreground focus-visible:bg-[image:var(--sidebar-selection-gradient)]";
}

function selectedIndicatorClassName(selection: SidebarNavButtonSelection): string | undefined {
  if (selection.selectedIndicatorMode === "hidden") {
    return undefined;
  }
  return cn(
    selectedIndicatorVariants({
      tone: selection.activePane ? selection.selectedIndicatorTone : "neutral",
    }),
    selection.selectedIndicatorMode === "hide-on-row-hover" &&
      "group-hover/feed-row:before:opacity-0 group-focus-within/feed-row:before:opacity-0",
  );
}

function selectedNavButtonClassName(selection: SidebarNavButtonSelection): string {
  return cn(selectedSurfaceClassName(selection.activePane), selectedIndicatorClassName(selection));
}

function navButtonClassName({
  selection,
  size,
  tokens,
  className,
}: {
  selection: SidebarNavButtonSelection;
  size: NonNullable<SidebarNavButtonProps["size"]>;
  tokens: SidebarNavButtonTokens;
  className: string | undefined;
}): string {
  return cn(
    "motion-contextual-surface relative flex w-full items-center justify-between overflow-hidden rounded-md text-sm select-none transition-[background-color,color,box-shadow] duration-150 focus:outline-none motion-reduce:transition-none",
    tokens.navButtonPaddingX,
    size === "default" ? "min-h-11 py-2" : tokens.navButton,
    selection.selected
      ? selectedNavButtonClassName(selection)
      : "text-sidebar-foreground hover:bg-[var(--sidebar-hover-surface)] hover:text-[var(--sidebar-selection-foreground)] focus-visible:bg-[image:var(--sidebar-focus-gradient)] focus-visible:text-[var(--sidebar-selection-foreground)]",
    className,
  );
}

function trailingClassName({
  selected,
  activePane,
  trailingClassName: trailingClassNameOverride,
}: {
  selected: boolean;
  activePane: boolean;
  trailingClassName: string | undefined;
}): string {
  return cn(
    SIDEBAR_RIGHT_RAIL_CLASS_NAME,
    "text-[0.75rem] font-medium text-[var(--sidebar-foreground-muted-strong)]",
    selected && activePane && "text-[var(--sidebar-selection-muted)]",
    trailingClassNameOverride,
  );
}

function resolveExactUnreadCountDescription({
  trailingTitle,
  trailingIsLeaving,
  ariaLabel,
  ariaDescribedBy,
  exactUnreadCountId,
}: {
  trailingTitle: string | undefined;
  trailingIsLeaving: boolean;
  ariaLabel: string | undefined;
  ariaDescribedBy: string | undefined;
  exactUnreadCountId: string;
}) {
  const showExactUnreadCount = Boolean(trailingTitle) && !trailingIsLeaving;
  const exactUnreadCountDescribedBy = showExactUnreadCount && ariaLabel ? exactUnreadCountId : undefined;
  const mergedAriaDescribedBy = [ariaDescribedBy, exactUnreadCountDescribedBy].filter(Boolean).join(" ") || undefined;
  return { showExactUnreadCount, exactUnreadCountDescribedBy, mergedAriaDescribedBy };
}

export function SidebarNavButton({
  children,
  className,
  contentClassName,
  selected = false,
  activePane: activePaneProp,
  registerSidebarNavigationTarget = true,
  selectedIndicatorMode = "always",
  selectedIndicatorTone = "accent",
  size = "compact",
  density = "normal",
  ref,
  trailing,
  trailingClassName: trailingClassNameOverride,
  trailingTitle,
  trailingKeepLastOnClear = false,
  type = "button",
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  ...props
}: SidebarNavButtonProps) {
  const exactUnreadCountId = useId();
  const tokens = getSidebarDensityTokens(density);
  const focusedPane = useUiStore((state) => state.focusedPane);
  const activePane = activePaneProp ?? focusedPane === "sidebar";
  const selection: SidebarNavButtonSelection = {
    selected,
    activePane,
    selectedIndicatorMode,
    selectedIndicatorTone,
  };

  const { trailing: resolvedTrailing, isLeaving: trailingIsLeaving } = useSidebarNavButtonTrailing({
    trailing,
    keepLastOnClear: trailingKeepLastOnClear,
  });
  const { showExactUnreadCount, exactUnreadCountDescribedBy, mergedAriaDescribedBy } =
    resolveExactUnreadCountDescription({
      trailingTitle,
      trailingIsLeaving,
      ariaLabel,
      ariaDescribedBy,
      exactUnreadCountId,
    });

  return (
    <button
      ref={ref}
      type={type}
      aria-label={ariaLabel}
      aria-describedby={mergedAriaDescribedBy}
      data-sidebar-navigation-target={registerSidebarNavigationTarget ? "true" : undefined}
      data-active-pane={selected ? String(activePane) : undefined}
      className={navButtonClassName({ selection, size, tokens, className })}
      {...props}
    >
      <span
        className={cn("flex min-w-0 flex-1 items-center justify-start", tokens.navButtonContentGap, contentClassName)}
      >
        {children}
      </span>{" "}
      <SidebarNavButtonTrailingBadge
        trailing={resolvedTrailing}
        isLeaving={trailingIsLeaving}
        className={trailingClassName({
          selected,
          activePane,
          trailingClassName: trailingClassNameOverride,
        })}
        title={trailingTitle}
      />
      {showExactUnreadCount ? (
        <span id={exactUnreadCountDescribedBy ? exactUnreadCountId : undefined} className="sr-only">
          {trailingTitle}
        </span>
      ) : null}
    </button>
  );
}

SidebarNavButton.displayName = "SidebarNavButton";
