import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const COMPONENTS_ROOT = join(process.cwd(), "src/components");
const KEBAB_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IGNORED_ENTRY_SEGMENTS = new Set(["node_modules", ".DS_Store"]);

function isKebabCasePath(relativePath: string): boolean {
  const segments = relativePath.split("/");
  const fileName = segments.pop() ?? "";
  const [stem, ...suffixes] = fileName.split(".");
  return [...segments, stem, ...suffixes].every((segment) => KEBAB_SEGMENT.test(segment));
}

function listComponentPaths(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.replaceAll("\\", "/"))
    .filter((entry) => !entry.split("/").some((segment) => IGNORED_ENTRY_SEGMENTS.has(segment)));
}

const componentPaths = listComponentPaths(COMPONENTS_ROOT);

describe("component file naming contract", () => {
  it("reads the component tree it guards", () => {
    expect(componentPaths.length).toBeGreaterThan(200);
    expect(componentPaths).toEqual(expect.arrayContaining(["ui/dialog.tsx", "reader/feed-tree-row.tsx"]));
  });

  it("names every file and directory under src/components in kebab-case", () => {
    expect(componentPaths.filter((path) => !isKebabCasePath(path))).toEqual([]);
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

      const offenders = listComponentPaths(root).filter((path) => !isKebabCasePath(path));

      expect(offenders.toSorted()).toEqual([
        "reader/.HiddenWidget.tsx",
        "reader/.hidden",
        "reader/.hidden/HiddenWidget.tsx",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
