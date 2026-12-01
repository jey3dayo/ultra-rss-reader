import { type RefObject, useLayoutEffect } from "react";
import { resolveBrowserRailToastBounds, setBrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";

export function useBrowserRailToastBoundsPublisher(
  leadingRef: RefObject<HTMLElement | null>,
  trailingRef: RefObject<HTMLElement | null>,
  active: boolean,
) {
  useLayoutEffect(() => {
    const leading = leadingRef.current;
    const trailing = trailingRef.current;
    if (!active || !leading || !trailing) return;

    const publish = () => {
      setBrowserRailToastBounds(
        resolveBrowserRailToastBounds(
          leading.getBoundingClientRect(),
          trailing.getBoundingClientRect(),
          document.documentElement.clientWidth,
        ),
      );
    };

    publish();
    window.addEventListener("resize", publish);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(publish) : null;
    for (const element of [leading, trailing, leading.parentElement]) {
      if (element) observer?.observe(element);
    }

    return () => {
      window.removeEventListener("resize", publish);
      observer?.disconnect();
      setBrowserRailToastBounds(null);
    };
  }, [active, leadingRef, trailingRef]);
}
