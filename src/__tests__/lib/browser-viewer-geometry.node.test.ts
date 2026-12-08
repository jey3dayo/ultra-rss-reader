import { describe, expect, it } from "vitest";
import { resolveBrowserViewerGeometry } from "@/lib/browser/browser-viewer-geometry";

describe("resolveBrowserViewerGeometry", () => {
  it("exposes the content-pane inset geometry contract", () => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "content-pane",
      viewportWidth: 1280,
      diagnosticsVisible: false,
    });

    expect(geometry.compact).toBe(false);
    expect(geometry.ultraCompact).toBe(false);
    expect(geometry.chromeRail.visible).toBe(true);
    expect(geometry.chromeRail).toEqual({ visible: true, left: 0, right: 0, top: 0, height: 48 });
    expect(geometry.stage).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
    expect(geometry.host).toEqual({ left: 0, top: 48, right: 0, bottom: 0 });
    expect(geometry.chrome.visualHeaderHeight).toBe(48);
    expect(geometry.chrome.leading.left).toBe(16);
    expect(geometry.chrome.leading.top).toBe(2);
    expect(geometry.chrome.action.right).toBe(16);
    expect(geometry.chrome.action.top).toBe(2);
    expect(geometry.chrome.action.size).toBe(44);
    expect(geometry.diagnostics).toEqual({ compact: false, top: 16 });
  });

  it.each([
    [390, 12],
    [639, 12],
    [640, 16],
  ])("aligns the content-pane insets with the mobile layout breakpoint at width %i", (viewportWidth, inset) => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "content-pane",
      viewportWidth,
      diagnosticsVisible: false,
    });

    expect(geometry.chrome.leading.left).toBe(inset);
    expect(geometry.chrome.action.right).toBe(inset);
  });

  it("moves the content-pane stage below diagnostics when diagnostics are visible", () => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "content-pane",
      viewportWidth: 1280,
      diagnosticsVisible: true,
    });

    expect(geometry.stage).toEqual({ left: 0, top: 48, right: 0, bottom: 0 });
    expect(geometry.host).toEqual({ left: 0, top: 48, right: 0, bottom: 0 });
    expect(geometry.diagnostics.top).toBe(16);
  });

  it("exposes the compact main-stage floating chrome contract", () => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 620,
      diagnosticsVisible: false,
    });

    expect(geometry.compact).toBe(true);
    expect(geometry.ultraCompact).toBe(false);
    expect(geometry.stage.left).toBe(0);
    expect(geometry.stage.top).toBe(0);
    expect(geometry.stage.right).toBe(0);
    expect(geometry.stage.bottom).toBe(0);
    expect(geometry.chromeRail.visible).toBe(true);
    expect(geometry.chromeRail.left).toBe(0);
    expect(geometry.chromeRail.right).toBe(0);
    expect(geometry.chromeRail.top).toBe(0);
    expect(geometry.chromeRail.height).toBe(48);
    expect(geometry.host.left).toBe(0);
    expect(geometry.host.top).toBe(48);
    expect(geometry.host.right).toBe(0);
    expect(geometry.host.bottom).toBe(0);
    expect(geometry.diagnostics.compact).toBe(true);
    expect(geometry.diagnostics.top).toBe(50);
    expect(geometry.chrome.visualHeaderHeight).toBe(48);
    expect(geometry.chrome.leadingSafeInset).toBe(12);
    expect(geometry.chrome.leading.left).toBe(12);
    expect(geometry.chrome.leading.top).toBe(2);
    expect(geometry.chrome.action.right).toBe(12);
    expect(geometry.chrome.action.top).toBe(2);
    expect(geometry.chrome.action.size).toBe(44);
  });

  it("keeps diagnostics from changing the compact main-stage geometry", () => {
    const hiddenDiagnostics = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 620,
      diagnosticsVisible: false,
    });
    const visibleDiagnostics = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 620,
      diagnosticsVisible: true,
    });

    expect(hiddenDiagnostics.diagnostics.compact).toBe(true);
    expect(hiddenDiagnostics.diagnostics.top).toBe(50);
    expect(visibleDiagnostics.diagnostics.compact).toBe(true);
    expect(visibleDiagnostics.diagnostics.top).toBe(50);
    expect(visibleDiagnostics).toEqual(hiddenDiagnostics);
  });

  it("exposes the desktop main-stage floating chrome contract", () => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 1280,
      diagnosticsVisible: true,
    });

    expect(geometry.compact).toBe(false);
    expect(geometry.ultraCompact).toBe(false);
    expect(geometry.stage.left).toBe(0);
    expect(geometry.stage.top).toBe(0);
    expect(geometry.stage.right).toBe(0);
    expect(geometry.stage.bottom).toBe(0);
    expect(geometry.chromeRail.visible).toBe(true);
    expect(geometry.chromeRail.left).toBe(0);
    expect(geometry.chromeRail.right).toBe(0);
    expect(geometry.chromeRail.top).toBe(0);
    expect(geometry.chromeRail.height).toBe(48);
    expect(geometry.host.left).toBe(0);
    expect(geometry.host.top).toBe(48);
    expect(geometry.host.right).toBe(0);
    expect(geometry.host.bottom).toBe(0);
    expect(geometry.diagnostics.compact).toBe(false);
    expect(geometry.diagnostics.top).toBe(56);
    expect(geometry.chrome.visualHeaderHeight).toBe(48);
    expect(geometry.chrome.leadingSafeInset).toBe(16);
    expect(geometry.chrome.leading.left).toBe(16);
    expect(geometry.chrome.leading.top).toBe(2);
    expect(geometry.chrome.action.right).toBe(16);
    expect(geometry.chrome.action.top).toBe(2);
    expect(geometry.chrome.action.size).toBe(44);
  });

  it("keeps the desktop browser chrome below the macOS overlay titlebar", () => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 1280,
      diagnosticsVisible: true,
      overlayTitlebar: true,
    });

    expect(geometry.stage.top).toBe(0);
    expect(geometry.chromeRail.top).toBe(44);
    expect(geometry.chromeRail.height).toBe(48);
    expect(geometry.host.top).toBe(92);
    expect(geometry.chrome.visualHeaderHeight).toBe(48);
    expect(geometry.chrome.leadingSafeInset).toBe(72);
    expect(geometry.chrome.leading.left).toBe(72);
    expect(geometry.chrome.leading.top).toBe(46);
    expect(geometry.chrome.action.right).toBe(16);
    expect(geometry.chrome.action.top).toBe(46);
    expect(geometry.chrome.action.size).toBe(44);
    expect(geometry.diagnostics.top).toBe(100);
  });

  it("keeps the compact macOS overlay contract below the titlebar", () => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 620,
      diagnosticsVisible: false,
      overlayTitlebar: true,
    });

    expect(geometry.stage.top).toBe(0);
    expect(geometry.chromeRail.top).toBe(44);
    expect(geometry.chromeRail.height).toBe(48);
    expect(geometry.host.top).toBe(92);
    expect(geometry.chrome.visualHeaderHeight).toBe(48);
    expect(geometry.chrome.leadingSafeInset).toBe(64);
    expect(geometry.chrome.leading.left).toBe(64);
    expect(geometry.chrome.leading.top).toBe(46);
    expect(geometry.chrome.action.right).toBe(12);
    expect(geometry.chrome.action.top).toBe(46);
    expect(geometry.chrome.action.size).toBe(44);
  });

  it("keeps the ultra-compact main-stage contract aligned with the control rail host inset", () => {
    const geometry = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 520,
      diagnosticsVisible: false,
    });

    expect(geometry.compact).toBe(true);
    expect(geometry.ultraCompact).toBe(true);
    expect(geometry.stage.left).toBe(0);
    expect(geometry.stage.top).toBe(0);
    expect(geometry.stage.right).toBe(0);
    expect(geometry.stage.bottom).toBe(0);
    expect(geometry.chromeRail.visible).toBe(true);
    expect(geometry.chromeRail.left).toBe(0);
    expect(geometry.chromeRail.right).toBe(0);
    expect(geometry.chromeRail.top).toBe(0);
    expect(geometry.chromeRail.height).toBe(48);
    expect(geometry.host.left).toBe(0);
    expect(geometry.host.top).toBe(48);
    expect(geometry.host.right).toBe(0);
    expect(geometry.host.bottom).toBe(0);
    expect(geometry.diagnostics.compact).toBe(true);
    expect(geometry.diagnostics.top).toBe(50);
    expect(geometry.chrome.visualHeaderHeight).toBe(48);
    expect(geometry.chrome.leadingSafeInset).toBe(12);
    expect(geometry.chrome.leading.left).toBe(12);
    expect(geometry.chrome.leading.top).toBe(2);
    expect(geometry.chrome.action.right).toBe(12);
    expect(geometry.chrome.action.top).toBe(2);
    expect(geometry.chrome.action.size).toBe(44);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1])(
    "normalizes invalid main-stage viewport widths to the compact-safe fallback: %s",
    (viewportWidth) => {
      const geometry = resolveBrowserViewerGeometry({
        scope: "main-stage",
        viewportWidth,
        diagnosticsVisible: false,
      });

      expect(geometry.compact).toBe(true);
      expect(geometry.ultraCompact).toBe(true);
      expect(geometry.stage.top).toBe(0);
      expect(geometry.chromeRail.height).toBe(48);
      expect(geometry.chrome.action.size).toBe(44);
      expect(geometry.diagnostics).toEqual({ compact: true, top: 50 });
    },
  );

  it("keeps desktop diagnostics below the fullscreen chrome without changing the stage contract", () => {
    const hiddenDiagnostics = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 1280,
      diagnosticsVisible: false,
    });
    const visibleDiagnostics = resolveBrowserViewerGeometry({
      scope: "main-stage",
      viewportWidth: 1280,
      diagnosticsVisible: true,
    });

    expect(hiddenDiagnostics.stage).toEqual(visibleDiagnostics.stage);
    expect(hiddenDiagnostics.host).toEqual(visibleDiagnostics.host);
    expect(hiddenDiagnostics.chrome).toEqual(visibleDiagnostics.chrome);
    expect(hiddenDiagnostics.chromeRail).toEqual(visibleDiagnostics.chromeRail);
    expect(hiddenDiagnostics.diagnostics.top).toBe(16);
    expect(visibleDiagnostics.diagnostics.top).toBe(56);
  });
});
