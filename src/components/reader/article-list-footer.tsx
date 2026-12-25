import { cn } from "cn";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArticleFilterToggleButton, articleFilterSlidingSelectionClassName, ToggleGroup } from "@/design-system";
import type { ViewMode } from "@/lib/reader/view-mode.types";
import { useReaderPassiveLayoutNotify } from "./hooks/use-reader-passive-layout-context";

export type ArticleListFooterProps = {
  viewMode: ViewMode;
  hidden?: boolean;
  modes?: readonly ViewMode[];
  disabledModes?: readonly ViewMode[];
  onSetViewMode: (mode: ViewMode) => void;
};

type ArticleListFooterMode = {
  value: ViewMode;
  labelKey: "filter_unread" | "filter_all" | "filter_starred";
};

type SlidingIndicatorGeometry = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const VIEW_MODES = [
  { value: "unread", labelKey: "filter_unread" },
  { value: "all", labelKey: "filter_all" },
  { value: "starred", labelKey: "filter_starred" },
] satisfies readonly ArticleListFooterMode[];
const DEFAULT_VISIBLE_MODES: readonly ViewMode[] = ["unread", "all", "starred"];
const EMPTY_DISABLED_MODES: readonly ViewMode[] = [];

function isViewMode(value: string | undefined): value is ViewMode {
  return VIEW_MODES.some((mode) => mode.value === value);
}

export function ArticleListFooter({
  viewMode,
  hidden = false,
  modes,
  disabledModes,
  onSetViewMode,
}: ArticleListFooterProps) {
  const { t } = useTranslation("reader");
  const resolvedModes = modes ?? DEFAULT_VISIBLE_MODES;
  const resolvedDisabledModes = disabledModes ?? EMPTY_DISABLED_MODES;
  const handleChange = useCallback(
    (groupValue: string[]) => {
      const latest = groupValue[groupValue.length - 1];
      if (isViewMode(latest)) onSetViewMode(latest);
    },
    [onSetViewMode],
  );

  const visibleModes = VIEW_MODES.filter((mode) => resolvedModes.includes(mode.value));
  const isFooterMounted = !hidden && visibleModes.length > 0;
  const visibleModesKey = visibleModes.map((mode) => mode.value).join("|");
  const containerRef = useRef<HTMLDivElement>(null);
  const [indicatorGeometry, setIndicatorGeometry] = useState<SlidingIndicatorGeometry | null>(null);
  const notifyPassiveLayoutChange = useReaderPassiveLayoutNotify();

  // Mounting/unmounting the footer changes the list body's available height without necessarily
  // resizing the body element mid-transition; treat it as a known layout change explicitly.
  // biome-ignore lint/correctness/useExhaustiveDependencies: isFooterMounted (not read in the body) is the intended trigger.
  useEffect(() => {
    notifyPassiveLayoutChange();
  }, [isFooterMounted, notifyPassiveLayoutChange]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !isFooterMounted) return;
    const measure = () => {
      if (container.dataset.selectedMode !== viewMode || container.dataset.visibleModes !== visibleModesKey) return;
      const selectedButton = container.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      const selectedContent = selectedButton?.querySelector<HTMLElement>('[data-filter-toggle-content="true"]');
      if (!selectedButton || !selectedContent) {
        setIndicatorGeometry(null);
        return;
      }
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
    };

    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(container);
    for (const content of container.querySelectorAll<HTMLElement>('[data-filter-toggle-content="true"]')) {
      observer?.observe(content);
    }
    const handleWindowResize = () => measure();
    if (typeof window !== "undefined") {
      window.addEventListener("resize", handleWindowResize);
    }

    return () => {
      observer?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", handleWindowResize);
      }
    };
  }, [isFooterMounted, viewMode, visibleModesKey]);

  if (!isFooterMounted) {
    return null;
  }

  const indicatorStyle: CSSProperties | undefined =
    indicatorGeometry === null
      ? undefined
      : {
          width: indicatorGeometry.width,
          height: indicatorGeometry.height,
          transform: `translate3d(${indicatorGeometry.left}px, ${indicatorGeometry.top}px, 0)`,
        };
  const isSelectedModeDisabled = resolvedDisabledModes.includes(viewMode);

  return (
    <div className="flex min-h-11 items-center justify-center border-t border-[var(--subscriptions-pane-divider)] bg-[var(--workspace-header-surface)] px-4 backdrop-blur-sm">
      <div
        ref={containerRef}
        data-selected-mode={viewMode}
        data-visible-modes={visibleModesKey}
        className="relative flex items-center justify-center"
      >
        {indicatorStyle ? (
          <span
            aria-hidden="true"
            data-testid="sliding-selection-indicator"
            data-selected-mode={viewMode}
            className={cn(
              "pointer-events-none absolute top-0 left-0 z-0 rounded-md bg-surface-2/72 shadow-active-inset-highlight transition-[transform,width,height] duration-(--motion-duration-contextual) ease-standard motion-safe:-mt-px motion-reduce:transition-none dark:bg-surface-3/72",
              isSelectedModeDisabled && "opacity-[0.45]",
            )}
            style={indicatorStyle}
          />
        ) : null}
        <ToggleGroup value={[viewMode]} onValueChange={handleChange} className="relative z-10 flex items-center gap-1">
          {visibleModes.map((mode) => {
            const isDisabled = resolvedDisabledModes.includes(mode.value);
            return (
              <ArticleFilterToggleButton
                key={mode.value}
                mode={mode.value}
                value={mode.value}
                pressed={viewMode === mode.value}
                aria-label={t(mode.labelKey)}
                disabled={isDisabled}
                className={articleFilterSlidingSelectionClassName}
              >
                {t(mode.labelKey)}
              </ArticleFilterToggleButton>
            );
          })}
        </ToggleGroup>
      </div>
    </div>
  );
}
