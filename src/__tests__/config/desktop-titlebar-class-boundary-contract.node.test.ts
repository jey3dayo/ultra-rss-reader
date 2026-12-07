import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const srcRoot = join(process.cwd(), "src");
const OVERLAY_ROOT_OWNER = "components/app-shell.tsx";
const FORBIDDEN_CLASS_TOKENS = [
  /(?<![\w-])desktop-titlebar-offset(?![\w-])/,
  /(?<![\w-])desktop-overlay-titlebar(?![\w-])/,
] as const;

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

function filesWithForbiddenClassToken(sources: ReadonlyMap<string, string>): string[] {
  return [...sources]
    .filter(([, text]) => FORBIDDEN_CLASS_TOKENS.some((token) => token.test(text)))
    .map(([path]) => path);
}

describe("desktop titlebar class boundary contract", () => {
  it("sees the overlay titlebar class on the app shell overlay root", () => {
    expect(filesWithForbiddenClassToken(loadSources())).toContain(OVERLAY_ROOT_OWNER);
  });

  it("keeps the desktop titlebar classes off every component except the app shell overlay root", () => {
    const offenders = filesWithForbiddenClassToken(loadSources()).filter((path) => path !== OVERLAY_ROOT_OWNER);

    expect(offenders).toEqual([]);
  });

  it("flags the offset class placed on AppLayout and the overlay class placed on a pane root", () => {
    const sources = new Map([
      ["components/app-layout.tsx", '<div className="flex desktop-titlebar-offset">'],
      ["components/reader/article-pane.tsx", "cn('h-full', overlay && 'desktop-overlay-titlebar')"],
      ["components/app-shell.tsx", 'overlayTitlebar && "desktop-overlay-titlebar"'],
    ]);

    expect(filesWithForbiddenClassToken(sources)).toEqual([
      "components/app-layout.tsx",
      "components/reader/article-pane.tsx",
      "components/app-shell.tsx",
    ]);
  });

  it("does not flag the shell modifier class or the offset custom property", () => {
    const sources = new Map([
      ["components/app-shell.tsx", 'overlayTitlebar && "desktop-overlay-titlebar-shell"'],
      ["components/reader/account-pane.tsx", '"pt-[calc(var(--desktop-titlebar-offset)+0.75rem)]"'],
    ]);

    expect(filesWithForbiddenClassToken(sources)).toEqual([]);
  });
});
