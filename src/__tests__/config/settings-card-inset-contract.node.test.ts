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

  const paneBase = captureNumber(
    surface,
    /SETTINGS_PANE_INSET_CLASS = "px-(\d+(?:\.\d+)?)/,
    "pane inset px in settings-surface",
  );
  const paneSm = captureNumber(
    surface,
    /SETTINGS_PANE_INSET_CLASS = "px-\d+(?:\.\d+)? sm:px-(\d+(?:\.\d+)?)/,
    "pane inset sm:px in settings-surface",
  );
  const sectionBase = captureNumber(
    section,
    /(?<![\w:-])px-(\d+(?:\.\d+)?)(?![\w-])/,
    "flat section px in settings-section",
  );
  const sectionSm = captureNumber(section, /sm:px-(\d+(?:\.\d+)?)(?![\w-])/, "flat section sm:px in settings-section");

  const baseInset = `px-[calc(${rem(paneBase)}+1px+${rem(sectionBase)})]`;
  const smInset = `sm:px-[calc(${rem(paneSm)}+1px+${rem(sectionSm)})]`;

  it("keeps the content layout on the shared pane inset", () => {
    expect(layout).toContain("SETTINGS_PANE_INSET_CLASS");
  });

  it("matches the card content inset to pane padding + card border + flat section padding", () => {
    expect(surface).toContain(`"${baseInset} ${smInset}"`);
  });

  it("does not keep the retired compact or dense content insets", () => {
    expect(surface).not.toContain("SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS");
    expect(surface).not.toContain("SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS");
  });
});
