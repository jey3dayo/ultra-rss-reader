import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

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

function isKebabCasePath(relativePath: string): boolean {
  return isKebabCaseEntry({ segments: relativePath.split("/"), isDirectory: false });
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
const componentPaths = componentEntries.map(entryPath);

describe("component file naming contract", () => {
  it("reads the component tree it guards", () => {
    expect(componentPaths.length).toBeGreaterThan(200);
    expect(componentPaths).toEqual(expect.arrayContaining(["ui/dialog.tsx", "reader/feed-tree-row.tsx"]));
  });

  it("names every file and directory under src/components in kebab-case", () => {
    expect(componentEntries.filter((entry) => !isKebabCaseEntry(entry)).map(entryPath)).toEqual([]);
  });

  it("accepts kebab-case stems with dotted role suffixes and rejects other casings", () => {
    expect(isKebabCasePath("reader/article-list.tsx")).toBe(true);
    expect(isKebabCasePath("shared/article-filter-toggle-button.styles.ts")).toBe(true);
    expect(isKebabCasePath("reader/article-list.stories.tsx")).toBe(true);
    expect(isKebabCasePath("reader/ArticleList.tsx")).toBe(false);
    expect(isKebabCasePath("reader/article_list.tsx")).toBe(false);
    expect(isKebabCasePath("reader/articleList.tsx")).toBe(false);
    expect(isKebabCasePath("Reader/article-list.tsx")).toBe(false);
  });

  it("checks hidden files and hidden directories, and skips only dependency and OS metadata entries", () => {
    const root = mkdtempSync(join(tmpdir(), "component-naming-"));
    try {
      mkdirSync(join(root, "reader", ".hidden"), { recursive: true });
      mkdirSync(join(root, "reader", "node_modules", "BadPackage"), { recursive: true });
      writeFileSync(join(root, "reader", ".HiddenWidget.tsx"), "");
      writeFileSync(join(root, "reader", ".hidden", "HiddenWidget.tsx"), "");
      writeFileSync(join(root, "reader", "node_modules", "BadPackage", "Index.tsx"), "");
      writeFileSync(join(root, "reader", ".DS_Store"), "");
      writeFileSync(join(root, "reader", "article-list.tsx"), "");

      const offenders = listComponentEntries(root)
        .filter((entry) => !isKebabCaseEntry(entry))
        .map(entryPath);

      expect(offenders.toSorted()).toEqual([
        "reader/.HiddenWidget.tsx",
        "reader/.hidden",
        "reader/.hidden/HiddenWidget.tsx",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("checks an empty directory as a directory and a file name containing a literal backslash as one segment", () => {
    const root = mkdtempSync(join(tmpdir(), "component-naming-"));
    try {
      mkdirSync(join(root, "reader", "empty.bad-dir"), { recursive: true });
      writeFileSync(join(root, "reader", "article-list.test.tsx"), "");
      if (sep === "/") {
        writeFileSync(join(root, "reader", "literal\\backslash.test.tsx"), "");
      }

      const offenders = listComponentEntries(root)
        .filter((entry) => !isKebabCaseEntry(entry))
        .map(entryPath);

      expect(offenders.toSorted()).toEqual(
        sep === "/" ? ["reader/empty.bad-dir", "reader/literal\\backslash.test.tsx"] : ["reader/empty.bad-dir"],
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
