import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const COMPONENTS_ROOT = join(process.cwd(), "src/components");
const KEBAB_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isKebabCasePath(relativePath: string): boolean {
  const segments = relativePath.split("/");
  const fileName = segments.pop() ?? "";
  const [stem, ...suffixes] = fileName.split(".");
  return [...segments, stem, ...suffixes].every((segment) => KEBAB_SEGMENT.test(segment));
}

const componentPaths = readdirSync(COMPONENTS_ROOT, { recursive: true, encoding: "utf8" })
  .map((entry) => entry.replaceAll("\\", "/"))
  .filter((entry) => !entry.split("/").some((segment) => segment.startsWith(".")));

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
});
