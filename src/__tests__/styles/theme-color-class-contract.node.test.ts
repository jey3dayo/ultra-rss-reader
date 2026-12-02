import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = resolve(process.cwd(), "src");
const COLOR_UTILITY_PREFIXES =
  "text|bg|border|ring|outline|fill|stroke|divide|from|via|to|decoration|caret|accent|shadow";

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : listSourceFiles(path);
    }
    return /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function readThemeColorNames(): Set<string> {
  const css = readFileSync(join(SRC_ROOT, "styles/global.css"), "utf8");
  const themeBlock = css.match(/@theme[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  return new Set([...themeBlock.matchAll(/--color-([a-z0-9-]+):/g)].map((match) => match[1]));
}

describe("theme color utility classes", () => {
  it("only name colors that @theme defines, so no class silently generates no CSS", () => {
    const colorNames = readThemeColorNames();
    const colorFamilies = new Set([...colorNames].map((name) => name.split("-")[0]));
    const utility = new RegExp(`^(?:${COLOR_UTILITY_PREFIXES})-([a-z][a-z0-9-]*)(?:/[\\w.[\\]%]+)?$`);

    const unknown: string[] = [];
    for (const file of listSourceFiles(SRC_ROOT)) {
      const source = readFileSync(file, "utf8");
      for (const literal of source.matchAll(/"([^"\n]*)"/g)) {
        for (const candidate of literal[1].split(/\s+/)) {
          const name = candidate.split(":").pop()?.match(utility)?.[1];
          if (name && colorFamilies.has(name.split("-")[0]) && !colorNames.has(name)) {
            unknown.push(`${file.slice(SRC_ROOT.length + 1)}: ${candidate}`);
          }
        }
      }
    }

    expect(unknown).toEqual([]);
  });

  it("detects an undefined color name (positive control)", () => {
    const colorNames = readThemeColorNames();
    expect(colorNames.has("foreground-soft")).toBe(true);
    expect(colorNames.has("foreground-faint")).toBe(false);
  });
});
