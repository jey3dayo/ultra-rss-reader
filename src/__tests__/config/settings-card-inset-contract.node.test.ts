import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

// settings-surface.ts sums paddings owned by other files into literal Tailwind classes (Tailwind
// only sees literal tokens, so they cannot be derived at runtime). Reading the sources from disk
// keeps those sums from drifting away from the paddings they mirror.

function readRepoFile(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

function captureNumber(source: string, pattern: RegExp, label: string): number {
  const match = pattern.exec(source);
  if (match?.[1] === undefined) {
    throw new Error(`Could not find ${label}`);
  }
  return Number(match[1]);
}

function rem(spacingUnits: number): string {
  return `${spacingUnits * 0.25}rem`;
}

describe("settings card inset contract", () => {
  const layout = readRepoFile("src/components/settings/shared/settings-content-layout.tsx");
  const section = readRepoFile("src/components/settings/shared/settings-section.tsx");
  const surface = readRepoFile("src/components/settings/shared/settings-surface.ts");
  const pageView = readRepoFile("src/components/settings/settings-page-view.tsx");

  const bodyBase = captureNumber(
    layout,
    /"p-(\d+(?:\.\d+)?) sm:p-\d+(?:\.\d+)?"/,
    "body padding in settings-content-layout",
  );
  const bodySm = captureNumber(
    layout,
    /"p-\d+(?:\.\d+)? sm:p-(\d+(?:\.\d+)?)"/,
    "body sm padding in settings-content-layout",
  );
  const sectionBase = captureNumber(
    section,
    /(?<![\w:-])px-(\d+(?:\.\d+)?)(?![\w-])/,
    "flat section px in settings-section",
  );
  const sectionSm = captureNumber(section, /sm:px-(\d+(?:\.\d+)?)(?![\w-])/, "flat section sm:px in settings-section");

  const baseInset = `px-[calc(${rem(bodyBase)}+1px+${rem(sectionBase)})]`;
  const smInset = `sm:px-[calc(${rem(bodySm)}+1px+${rem(sectionSm)})]`;

  const compactBase = captureNumber(
    surface,
    /SETTINGS_SECTION_PADDING_CLASS = "px-(\d+(?:\.\d+)?)[^"]*sm:px-\d+(?:\.\d+)?/,
    "compact section px in settings-surface",
  );
  const compactSm = captureNumber(
    surface,
    /SETTINGS_SECTION_PADDING_CLASS = "px-\d+(?:\.\d+)?[^"]*sm:px-(\d+(?:\.\d+)?)/,
    "compact section sm:px in settings-surface",
  );

  const compactBaseInset = `px-[calc(${rem(bodyBase)}+1px+${rem(compactBase)})]`;
  const compactSmInset = `sm:px-[calc(${rem(bodySm)}+1px+${rem(compactSm)})]`;

  const denseBase = captureNumber(
    pageView,
    /compact: "px-(\d+(?:\.\d+)?) py-[^"]*sm:px-\d+(?:\.\d+)?/,
    "dense section px in settings-page-view",
  );
  const denseSm = captureNumber(
    pageView,
    /compact: "px-\d+(?:\.\d+)? py-[^"]*sm:px-(\d+(?:\.\d+)?)/,
    "dense section sm:px in settings-page-view",
  );

  const denseBaseInset = `px-[calc(${rem(bodyBase)}+1px+${rem(denseBase)})]`;
  const denseSmInset = `sm:px-[calc(${rem(bodySm)}+1px+${rem(denseSm)})]`;

  it("matches the content inset to body padding + card border + flat section padding", () => {
    expect(surface).toContain(`"${baseInset} ${smInset}"`);
  });

  it("matches the compact content inset to body padding + card border + compact flat section padding", () => {
    expect(surface).toContain(`"${compactBaseInset} ${compactSmInset}"`);
  });

  it("matches the dense content inset to body padding + card border + dense flat section padding", () => {
    expect(surface).toContain(`"${denseBaseInset} ${denseSmInset}"`);
  });
});
