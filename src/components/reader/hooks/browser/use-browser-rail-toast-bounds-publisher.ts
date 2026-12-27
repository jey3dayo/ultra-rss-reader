import { type RefObject, useLayoutEffect, useState } from "react";
import {
  type BrowserRailFreeSpan,
  resolveBrowserRailFreeSpan,
  resolveBrowserRailToastBounds,
  setBrowserRailToastBounds,
} from "@/lib/browser/browser-rail-toast-bounds";

export function useBrowserRailToastBoundsPublisher(
  leadingRef: RefObject<HTMLElement | null>,
  trailingRef: RefObject<HTMLElement | null>,
  active: boolean,
): BrowserRailFreeSpan | null {
  const [freeSpan, setFreeSpan] = useState<BrowserRailFreeSpan | null>(null);

  useLayoutEffect(() => {
    const leading = leadingRef.current;
    const trailing = trailingRef.current;
    if (!active || !leading || !trailing) return;

    const overlayHost = leading.parentElement?.parentElement ?? null;
    const publish = () => {
      const leadingRect = leading.getBoundingClientRect();
      const trailingRect = trailing.getBoundingClientRect();
      setBrowserRailToastBounds(
        resolveBrowserRailToastBounds(leadingRect, trailingRect, document.documentElement.clientWidth),
      );
      const nextFreeSpan = overlayHost
        ? resolveBrowserRailFreeSpan(leadingRect, trailingRect, overlayHost.getBoundingClientRect())
        : null;
      setFreeSpan((previous) =>
        previous && nextFreeSpan && previous.left === nextFreeSpan.left && previous.width === nextFreeSpan.width
          ? previous
          : nextFreeSpan,
      );
    };

    publish();
    window.addEventListener("resize", publish);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(publish) : null;
    // The overlay host resizes with its pane (e.g. the sidebar collapsing) without a window resize.
    for (const element of [leading, trailing, overlayHost]) {
      if (element) observer?.observe(element);
    }

    return () => {
      window.removeEventListener("resize", publish);
      observer?.disconnect();
      setBrowserRailToastBounds(null);
      setFreeSpan(null);
    };
  }, [active, leadingRef, trailingRef]);

  return freeSpan;
}
