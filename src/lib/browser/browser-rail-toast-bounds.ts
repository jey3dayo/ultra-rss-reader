// The web preview rail publishes the free span between its leading and trailing controls so the app-level
// toast can sit inside it; the rail lives in a pane while the toast is fixed to the viewport.
export type BrowserRailToastBounds = {
  rightInsetPx: number;
  maxWidthPx: number;
};

const RAIL_TOAST_GAP_PX = 8;

let currentBounds: BrowserRailToastBounds | null = null;
const listeners = new Set<() => void>();

export function getBrowserRailToastBounds(): BrowserRailToastBounds | null {
  return currentBounds;
}

export function subscribeBrowserRailToastBounds(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setBrowserRailToastBounds(next: BrowserRailToastBounds | null): void {
  if (
    currentBounds === next ||
    (currentBounds !== null &&
      next !== null &&
      currentBounds.rightInsetPx === next.rightInsetPx &&
      currentBounds.maxWidthPx === next.maxWidthPx)
  ) {
    return;
  }
  currentBounds = next;
  for (const listener of listeners) {
    listener();
  }
}

type HorizontalEdges = { left: number; right: number; width: number };

export type BrowserRailFreeSpan = {
  left: number;
  width: number;
};

export function resolveBrowserRailFreeSpan(
  leading: HorizontalEdges,
  trailing: HorizontalEdges,
  overlay: HorizontalEdges,
): BrowserRailFreeSpan | null {
  if (leading.width <= 0 || trailing.width <= 0 || overlay.width <= 0) {
    return null;
  }
  const left = Math.max(0, Math.ceil(leading.right - overlay.left + RAIL_TOAST_GAP_PX));
  const right = Math.floor(trailing.left - overlay.left - RAIL_TOAST_GAP_PX);
  return {
    left,
    width: Math.max(0, right - left),
  };
}

/** Returns null when either control group has no layout box (jsdom, hidden rail), so callers keep the default placement. */
export function resolveBrowserRailToastBounds(
  leading: HorizontalEdges,
  trailing: HorizontalEdges,
  viewportWidth: number,
): BrowserRailToastBounds | null {
  if (leading.width <= 0 || trailing.width <= 0 || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return null;
  }
  return {
    rightInsetPx: Math.max(0, Math.round(viewportWidth - trailing.left + RAIL_TOAST_GAP_PX)),
    maxWidthPx: Math.max(0, Math.floor(trailing.left - leading.right - RAIL_TOAST_GAP_PX * 2)),
  };
}
