import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const scannedDirectories = ["src", "tests", "e2e", "scripts", ".storybook"] as const;
const sharedHelpers = [{ name: "createDeferred", owner: "tests/helpers/deferred.ts" }] as const;

function definitionPattern(name: string): RegExp {
  return new RegExp(`^[ \\t]*(?:export[ \\t]+)?(?:async[ \\t]+)?(?:const|function)[ \\t]+${name}[ \\t]*[<(=:]`, "m");
}

function listSourceFiles(): string[] {
  return scannedDirectories.flatMap((directory) =>
    readdirSync(join(repoRoot, directory), { recursive: true, encoding: "utf8" })
      .filter((relativePath) => /\.tsx?$/.test(relativePath))
      .map((relativePath) => `${directory}/${relativePath.replaceAll("\\", "/")}`),
  );
}

function stripBlockComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function findDefinitions(name: string, files: string[]): string[] {
  const pattern = definitionPattern(name);

  return files.filter((file) => pattern.test(stripBlockComments(readFileSync(join(repoRoot, file), "utf8"))));
}

describe("shared test helper redefinition", () => {
  const files = listSourceFiles();

  it.each(sharedHelpers)("defines $name only in $owner", ({ name, owner }) => {
    expect(findDefinitions(name, files)).toEqual([owner]);
  });

  it.each([
    "const createDeferred = () => {};",
    "  const createDeferred = <T>() => {};",
    "function createDeferred<T>() {}",
    "export function createDeferred() {}",
    "export async function createDeferred() {}",
    "const createDeferred: Factory = make();",
  ])("flags the definition %s", (source) => {
    expect(definitionPattern("createDeferred").test(source)).toBe(true);
  });

  it("ignores a definition inside a block comment", () => {
    const source = ["/*", "const createDeferred = () => {};", "*/", "export const value = 1;"].join("\n");

    expect(definitionPattern("createDeferred").test(stripBlockComments(source))).toBe(false);
  });

  it.each([
    "function createDeferredCleanup() {}",
    "const createDeferredResult = createDeferred<number>();",
    "const deferred = createDeferred();",
    "// const createDeferred = 1",
  ])("ignores %s", (source) => {
    expect(definitionPattern("createDeferred").test(source)).toBe(false);
  });
});
