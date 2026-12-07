import {
  collectModuleReferences,
  isTestSourceFile,
  listSourceFiles,
  readRepoSource,
} from "@tests/helpers/ts-source-scan";
import { describe, expect, it } from "vitest";

const BYETHROW_SPECIFIER = "@praha/byethrow";
const repoRoot = process.cwd();

const componentSourceFiles = listSourceFiles(repoRoot, ["src"], [".tsx"]).filter(
  (relativePath) => !isTestSourceFile(relativePath),
);

function importsByethrow(source: string): boolean {
  return collectModuleReferences(source, "tsx").some((reference) => reference.specifier === BYETHROW_SPECIFIER);
}

describe(".tsx byethrow import contract", () => {
  it("scans production .tsx files and finds byethrow imports in the .ts owners", () => {
    expect(componentSourceFiles.length).toBeGreaterThan(100);
    expect(componentSourceFiles).not.toContain("src/__tests__/app.test.tsx");
    const ownerSource = readRepoSource(repoRoot, "src/hooks/create-query.ts");
    expect(collectModuleReferences(ownerSource, "ts").map((reference) => reference.specifier)).toContain(
      BYETHROW_SPECIFIER,
    );
  });

  it.each([
    ["a value import", `import { Result } from "${BYETHROW_SPECIFIER}";`],
    ["a type-only import", `import type { Result } from "${BYETHROW_SPECIFIER}";`],
    ["a namespace import", `import * as R from "${BYETHROW_SPECIFIER}";`],
    ["a side-effect import", `import "${BYETHROW_SPECIFIER}";`],
    ["a re-export", `export { Result } from "${BYETHROW_SPECIFIER}";`],
    ["a star re-export", `export * from "${BYETHROW_SPECIFIER}";`],
    ["a dynamic import", `const loaded = await import("${BYETHROW_SPECIFIER}");`],
    ["an import type", `type Loaded = import("${BYETHROW_SPECIFIER}").Result;`],
    ["a require call", `const loaded = require("${BYETHROW_SPECIFIER}");`],
    ["a template literal dynamic import", `const loaded = await import(\`${BYETHROW_SPECIFIER}\`);`],
    ["a template literal require call", `const loaded = require(\`${BYETHROW_SPECIFIER}\`);`],
    ["an import-equals declaration", `import R = require("${BYETHROW_SPECIFIER}");`],
    ["an exported import-equals declaration", `export import R = require("${BYETHROW_SPECIFIER}");`],
  ])("detects %s of byethrow", (_label, source) => {
    expect(importsByethrow(source)).toBe(true);
  });

  it.each([
    ["a local const", `const require = createLocalLoader();\nconst loaded = require("${BYETHROW_SPECIFIER}");`],
    ["a destructured binding", `const { require } = lookup;\nconst loaded = require("${BYETHROW_SPECIFIER}");`],
    ["a function parameter", `function load(require) {\n  return require("${BYETHROW_SPECIFIER}");\n}`],
    ["an arrow function parameter", `const load = (require) => require("${BYETHROW_SPECIFIER}");`],
    ["a function declaration", `function require(name) {\n  return name;\n}\nrequire("${BYETHROW_SPECIFIER}");`],
    ["an imported name", `import { require } from "./loader";\nrequire("${BYETHROW_SPECIFIER}");`],
  ])("does not treat a call to a locally bound require as a module load (%s)", (_label, source) => {
    expect(importsByethrow(source)).toBe(false);
  });

  it("still treats a global require call as a module load when only another name is bound", () => {
    expect(importsByethrow(`const loader = 1;\nconst loaded = require("${BYETHROW_SPECIFIER}");`)).toBe(true);
  });

  it("ignores unrelated imports, namespace aliases, and string mentions", () => {
    expect(importsByethrow(`import { useState } from "react";\nconst name = "${BYETHROW_SPECIFIER}";`)).toBe(false);
    expect(importsByethrow(`import Alias = Other.Thing;\nconst text = \`${BYETHROW_SPECIFIER}\`;`)).toBe(false);
  });

  it("keeps @praha/byethrow out of production .tsx components; move Result inspection into a helper, src/lib, or an adapter hook", () => {
    const offenders = componentSourceFiles.filter((relativePath) =>
      importsByethrow(readRepoSource(repoRoot, relativePath)),
    );

    expect(offenders).toEqual([]);
  });
});
