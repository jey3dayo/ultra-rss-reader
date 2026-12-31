import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vite-plus/test";

const COMPONENTS_ROOT = join(process.cwd(), "src/components");
const KEBAB_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IGNORED_ENTRY_SEGMENTS = new Set(["node_modules", ".DS_Store"]);

type ComponentEntry = { segments: string[]; isDirectory: boolean };

function isKebabCaseEntry({ segments, isDirectory }: ComponentEntry): boolean {
  if (isDirectory) {
    return segments.every((segment) => KEBAB_SEGMENT.test(segment));
  }
  const directories = segments.slice(0, -1);
  const [stem, ...suffixes] = (segments.at(-1) ?? "").split(".");
  return [...directories, stem, ...suffixes].every((segment) => KEBAB_SEGMENT.test(segment));
}

function listComponentEntries(root: string): ComponentEntry[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .map((dirent) => ({
      segments: relative(root, join(dirent.parentPath, dirent.name)).split(sep),
      isDirectory: dirent.isDirectory(),
    }))
    .filter(({ segments }) => !segments.some((segment) => IGNORED_ENTRY_SEGMENTS.has(segment)));
}

function entryPath({ segments }: ComponentEntry): string {
  return segments.join("/");
}

const componentEntries = listComponentEntries(COMPONENTS_ROOT);

describe("component file naming contract", () => {
  it("names every file and directory under src/components in kebab-case", () => {
    expect(componentEntries.filter((entry) => !isKebabCaseEntry(entry)).map(entryPath)).toEqual([]);
  });
});
