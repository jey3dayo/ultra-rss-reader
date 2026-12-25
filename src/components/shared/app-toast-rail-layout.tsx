import { cn } from "cn";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { READER_CHROME_HEIGHT_PX } from "@/constants/ui-layout";
import type { BrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";
import { APP_STACKING_CLASS_NAMES } from "@/lib/window/window-chrome";
import { APP_TOAST_BROWSER_RAIL_POSITION_CLASS_NAME } from "./app-toast-placement";

const BROWSER_TOAST_DOCK_BOTTOM_MARGIN_PX = 16;

export type AppToastRailLayoutProps = {
  grouped: boolean;
  railBounds: BrowserRailToastBounds | null;
  children: ReactNode;
};

export function orderToastRailNodes<T>(
  inRail: boolean,
  nodes: {
    primary: T;
    protectedCards: T;
    secondaryStack: T | null;
    followups: readonly (T | null)[];
  },
): (T | null)[] {
  return inRail
    ? [nodes.primary, nodes.protectedCards, nodes.secondaryStack, ...nodes.followups]
    : [...nodes.followups, nodes.protectedCards, nodes.secondaryStack, nodes.primary];
}

export function AppToastRailLayout({ grouped, railBounds, children }: AppToastRailLayoutProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!grouped || !group) return;
    const root = group.ownerDocument.documentElement;
    const placeToasts = () => {
      const { width, height } = group.getBoundingClientRect();
      const dock = !railBounds || width > railBounds.maxWidthPx || height > READER_CHROME_HEIGHT_PX - 8;
      group.toggleAttribute("data-docked", dock);
      if (dock) {
        const dockedRect = group.getBoundingClientRect();
        const rawInset = Math.ceil(root.clientHeight - dockedRect.top);
        const maxInset =
          root.clientHeight > 0 ? Math.max(0, root.clientHeight - BROWSER_TOAST_DOCK_BOTTOM_MARGIN_PX) : rawInset;
        const inset = `${Math.min(Math.max(rawInset, 0), maxInset)}px`;
        if (root.style.getPropertyValue("--browser-toast-inset") !== inset) {
          root.style.setProperty("--browser-toast-inset", inset);
        }
      } else {
        root.style.removeProperty("--browser-toast-inset");
      }
    };
    placeToasts();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(placeToasts) : null;
    observer?.observe(group);
    return () => {
      observer?.disconnect();
      group.removeAttribute("data-docked");
      root.style.removeProperty("--browser-toast-inset");
    };
  }, [grouped, railBounds]);

  return (
    <div
      ref={groupRef}
      data-testid={grouped ? "browser-rail-toasts" : undefined}
      style={grouped && railBounds ? { right: railBounds.rightInsetPx } : undefined}
      className={
        grouped
          ? cn(
              APP_TOAST_BROWSER_RAIL_POSITION_CLASS_NAME,
              APP_STACKING_CLASS_NAMES.toast,
              "pointer-events-auto flex w-max max-w-[calc(100vw-2rem)] flex-wrap items-center justify-end gap-2 [&>*]:shrink-0 data-docked:static data-docked:max-h-[calc(100dvh-2rem)] data-docked:flex-col data-docked:flex-nowrap data-docked:items-end data-docked:justify-start data-docked:overflow-y-auto data-docked:overscroll-contain data-docked:p-1 data-docked:pr-2 touch:gap-y-3.5",
            )
          : "contents"
      }
    >
      {children}
    </div>
  );
}
