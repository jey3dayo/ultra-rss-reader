import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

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

function maskNonCode(source: string): string {
  const out: string[] = [];
  let index = 0;

  function mask(count: number) {
    for (let end = Math.min(index + count, source.length); index < end; index += 1) {
      out.push(source[index] === "\n" ? "\n" : " ");
    }
  }

  function maskString(quote: string) {
    let length = 1;
    while (index + length < source.length && source[index + length] !== quote && source[index + length] !== "\n") {
      length += source[index + length] === "\\" ? 2 : 1;
    }
    mask(length + 1);
  }

  function maskTemplate() {
    mask(1);
    while (index < source.length && source[index] !== "`") {
      if (source[index] === "\\") {
        mask(2);
      } else if (source[index] === "$" && source[index + 1] === "{") {
        mask(2);
        scanCode(true);
      } else {
        mask(1);
      }
    }
    mask(1);
  }

  function scanCode(untilClosingBrace: boolean) {
    let depth = 0;
    while (index < source.length) {
      const char = source[index];
      const next = source[index + 1];
      if (char === "/" && next === "/") {
        const end = source.indexOf("\n", index);
        mask((end === -1 ? source.length : end) - index);
      } else if (char === "/" && next === "*") {
        const end = source.indexOf("*/", index + 2);
        mask((end === -1 ? source.length : end + 2) - index);
      } else if (char === '"' || char === "'") {
        maskString(char);
      } else if (char === "`") {
        maskTemplate();
      } else if (untilClosingBrace && char === "}" && depth === 0) {
        mask(1);
        return;
      } else {
        if (untilClosingBrace && char === "{") {
          depth += 1;
        } else if (untilClosingBrace && char === "}") {
          depth -= 1;
        }
        out.push(char);
        index += 1;
      }
    }
  }

  scanCode(false);

  return out.join("");
}

function findDefinitions(name: string, files: string[]): string[] {
  const pattern = definitionPattern(name);

  return files.filter((file) => pattern.test(maskNonCode(readFileSync(join(repoRoot, file), "utf8"))));
}

const INTERPOLATION_OPEN = ["$", "{"].join("");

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

  it.each([
    { label: "a block comment", source: ["/*", "const createDeferred = () => {};", "*/"].join("\n") },
    { label: "a template literal", source: ["const doc = `", "const createDeferred = () => {};", "`;"].join("\n") },
    {
      label: "a template literal with an interpolation",
      source: [
        `const doc = \`${INTERPOLATION_OPEN}name}`,
        "const createDeferred = () => {};",
        `${INTERPOLATION_OPEN}other}\`;`,
      ].join("\n"),
    },
    { label: "a multi-line string", source: ['const doc = "a\\', 'const createDeferred = () => {};"'].join("\n") },
  ])("ignores a definition inside $label", ({ source }) => {
    expect(definitionPattern("createDeferred").test(maskNonCode(source))).toBe(false);
  });

  it.each([
    { label: "after a template literal", source: ["const a = `x`;", "const createDeferred = () => {};"].join("\n") },
    {
      label: "after a backtick in a string",
      source: ["const a = '`';", "const createDeferred = () => {};"].join("\n"),
    },
    {
      label: "inside an interpolation",
      source: [`const a = \`${INTERPOLATION_OPEN}(() => {`, "const createDeferred = () => {};", `})()}\`;`].join("\n"),
    },
    { label: "after a line comment", source: ["// note", "const createDeferred = () => {};"].join("\n") },
  ])("keeps a definition $label", ({ source }) => {
    expect(definitionPattern("createDeferred").test(maskNonCode(source))).toBe(true);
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
