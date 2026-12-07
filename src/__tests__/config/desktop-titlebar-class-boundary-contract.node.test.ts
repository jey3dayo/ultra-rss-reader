import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const srcRoot = join(process.cwd(), "src");
const OVERLAY_ROOT_OWNER = "components/app-shell.tsx";
const OVERLAY_ROOT_MARKER = "data-browser-overlay-root";
const OFFSET_CLASS = /(?<![\w-])desktop-titlebar-offset(?![\w-])/g;
const OVERLAY_CLASS = /(?<![\w-])desktop-overlay-titlebar(?![\w-])/g;

function collectProductionSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : collectProductionSources(fullPath);
    }
    const isSource = /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name);
    return isSource ? [fullPath] : [];
  });
}

function loadSources(): Map<string, string> {
  return new Map(
    collectProductionSources(srcRoot).map((file) => [
      relative(srcRoot, file).split("\\").join("/"),
      readFileSync(file, "utf8"),
    ]),
  );
}

function occurrenceOffsets(text: string, pattern: RegExp): number[] {
  return [...text.matchAll(pattern)].map((match) => match.index);
}

function overlayRootSpan(text: string): readonly [number, number] | null {
  const markerIndex = text.indexOf(OVERLAY_ROOT_MARKER);
  if (markerIndex === -1) {
    return null;
  }
  const start = text.lastIndexOf("<div", markerIndex);
  const end = text.indexOf("/>", markerIndex);
  return start === -1 || end === -1 ? null : [start, end];
}

function overlayClassOutsideOverlayRoot(text: string): number[] {
  const span = overlayRootSpan(text);
  return occurrenceOffsets(text, OVERLAY_CLASS).filter(
    (offset) => span === null || offset < span[0] || offset > span[1],
  );
}

function boundaryViolations(sources: ReadonlyMap<string, string>): string[] {
  return [...sources].flatMap(([path, text]) => {
    const violations: string[] = [];
    if (occurrenceOffsets(text, OFFSET_CLASS).length > 0) {
      violations.push(`${path}: desktop-titlebar-offset`);
    }
    if (path !== OVERLAY_ROOT_OWNER && occurrenceOffsets(text, OVERLAY_CLASS).length > 0) {
      violations.push(`${path}: desktop-overlay-titlebar outside the app shell`);
    }
    if (path === OVERLAY_ROOT_OWNER && overlayClassOutsideOverlayRoot(text).length > 0) {
      violations.push(`${path}: desktop-overlay-titlebar outside the overlay root element`);
    }
    return violations;
  });
}

const APP_SHELL_FIXTURE = `<div className="relative">
  <div
    data-browser-overlay-root=""
    className={cn("absolute inset-0", overlayTitlebar && "desktop-overlay-titlebar")}
  />
  <div className="min-h-0 flex-1">
    <AppLayout />
  </div>
</div>`;

describe("desktop titlebar class boundary contract", () => {
  it("sees the overlay titlebar class inside the app shell overlay root element", () => {
    const appShell = loadSources().get(OVERLAY_ROOT_OWNER) ?? "";
    const span = overlayRootSpan(appShell);

    expect(span).not.toBeNull();
    expect(occurrenceOffsets(appShell, OVERLAY_CLASS).length).toBeGreaterThan(0);
    expect(overlayClassOutsideOverlayRoot(appShell)).toEqual([]);
  });

  it("keeps the desktop titlebar classes off every element except the app shell overlay root", () => {
    expect(boundaryViolations(loadSources())).toEqual([]);
  });

  it("accepts the overlay class on the overlay root element of the app shell", () => {
    expect(boundaryViolations(new Map([[OVERLAY_ROOT_OWNER, APP_SHELL_FIXTURE]]))).toEqual([]);
  });

  it("flags the offset class placed on AppLayout and the overlay class placed on a pane root", () => {
    const sources = new Map([
      ["components/app-layout.tsx", '<div className="flex desktop-titlebar-offset">'],
      ["components/reader/article-pane.tsx", "cn('h-full', overlay && 'desktop-overlay-titlebar')"],
    ]);

    expect(boundaryViolations(sources)).toEqual([
      "components/app-layout.tsx: desktop-titlebar-offset",
      "components/reader/article-pane.tsx: desktop-overlay-titlebar outside the app shell",
    ]);
  });

  it("flags the overlay class on the AppLayout wrapper inside the app shell", () => {
    const wrapped = APP_SHELL_FIXTURE.replace(
      '<div className="min-h-0 flex-1">',
      '<div className="min-h-0 flex-1 desktop-overlay-titlebar">',
    );

    expect(boundaryViolations(new Map([[OVERLAY_ROOT_OWNER, wrapped]]))).toEqual([
      `${OVERLAY_ROOT_OWNER}: desktop-overlay-titlebar outside the overlay root element`,
    ]);
  });

  it("flags the offset class even inside the app shell overlay root", () => {
    const offsetOnRoot = APP_SHELL_FIXTURE.replace('"absolute inset-0"', '"absolute inset-0 desktop-titlebar-offset"');

    expect(boundaryViolations(new Map([[OVERLAY_ROOT_OWNER, offsetOnRoot]]))).toEqual([
      `${OVERLAY_ROOT_OWNER}: desktop-titlebar-offset`,
    ]);
  });

  it("does not flag the shell modifier class or the offset custom property", () => {
    const sources = new Map([
      ["components/app-shell.tsx", 'overlayTitlebar && "desktop-overlay-titlebar-shell"'],
      ["components/reader/account-pane.tsx", '"pt-[calc(var(--desktop-titlebar-offset)+0.75rem)]"'],
    ]);

    expect(boundaryViolations(sources)).toEqual([]);
  });
});
