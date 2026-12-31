import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  getBrowserRailToastBounds,
  resolveBrowserRailFreeSpan,
  resolveBrowserRailToastBounds,
  setBrowserRailToastBounds,
  subscribeBrowserRailToastBounds,
} from "@/lib/browser/browser-rail-toast-bounds";

const edges = (left: number, width: number) => ({ left, right: left + width, width });

describe("resolveBrowserRailToastBounds", () => {
  it("fits the toast between a pane rail's leading and trailing controls", () => {
    expect(resolveBrowserRailToastBounds(edges(672, 176), edges(1172, 96), 1280)).toEqual({
      rightInsetPx: 116,
      maxWidthPx: 308,
    });
  });

  it("reports the actual gap even when it cannot fit an action", () => {
    expect(resolveBrowserRailToastBounds(edges(672, 176), edges(900, 96), 1000)?.maxWidthPx).toBe(36);
    expect(resolveBrowserRailToastBounds(edges(672, 176), edges(844, 96), 1000)?.maxWidthPx).toBe(0);
  });

  it("falls back to the default placement when a control group has no layout box or the viewport is unknown", () => {
    expect(resolveBrowserRailToastBounds(edges(0, 0), edges(1172, 96), 1280)).toBeNull();
    expect(resolveBrowserRailToastBounds(edges(672, 176), edges(0, 0), 1280)).toBeNull();
    expect(resolveBrowserRailToastBounds(edges(672, 176), edges(1172, 96), Number.NaN)).toBeNull();
  });
});

describe("resolveBrowserRailFreeSpan", () => {
  it("returns the free span between controls relative to the overlay", () => {
    expect(resolveBrowserRailFreeSpan(edges(140, 176), edges(700, 96), edges(0, 900))).toEqual({
      left: 324,
      width: 368,
    });
  });

  it("clamps the free span to zero when the controls overlap", () => {
    expect(resolveBrowserRailFreeSpan(edges(140, 300), edges(360, 96), edges(0, 500))).toEqual({
      left: 448,
      width: 0,
    });
  });

  it("returns null when any layout box is missing", () => {
    expect(resolveBrowserRailFreeSpan(edges(0, 0), edges(700, 96), edges(0, 900))).toBeNull();
    expect(resolveBrowserRailFreeSpan(edges(140, 176), edges(0, 0), edges(0, 900))).toBeNull();
    expect(resolveBrowserRailFreeSpan(edges(140, 176), edges(700, 96), edges(0, 0))).toBeNull();
  });
});

describe("browser rail toast bounds store", () => {
  afterEach(() => {
    setBrowserRailToastBounds(null);
  });

  it("notifies only when the published bounds change", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeBrowserRailToastBounds(listener);

    setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx: 308 });
    setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx: 308 });
    setBrowserRailToastBounds(null);
    unsubscribe();
    setBrowserRailToastBounds({ rightInsetPx: 1, maxWidthPx: 200 });

    expect(listener).toHaveBeenCalledTimes(2);
    expect(getBrowserRailToastBounds()).toEqual({ rightInsetPx: 1, maxWidthPx: 200 });
  });
});
