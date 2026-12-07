import { type AstRecord, listSourceFiles, readRepoSource, recordField, walkAst } from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const scannedDirectories = ["src", "tests", "e2e", "scripts", ".storybook"];

function isCssRawSpecifier(value: string): boolean {
  const queryStart = value.indexOf("?");
  if (queryStart === -1) {
    return false;
  }
  return value.slice(0, queryStart).endsWith(".css") && new URLSearchParams(value.slice(queryStart + 1)).has("raw");
}

function isImportMetaGlobCall(node: AstRecord): boolean {
  const callee = recordField(node, "callee");
  if (node.type !== "CallExpression" || callee === null || callee.type !== "MemberExpression") {
    return false;
  }
  const property = recordField(callee, "property");
  const object = recordField(callee, "object");
  return property !== null && property.name === "glob" && object !== null && object.type === "MetaProperty";
}

function stringLiteralsWithin(node: unknown): string[] {
  const values: string[] = [];
  walkAst(node, (child) => {
    if (child.type === "Literal" && typeof child.value === "string") {
      values.push(child.value);
    }
  });
  return values;
}

function isCssRawGlob(node: AstRecord): boolean {
  if (!isImportMetaGlobCall(node)) {
    return false;
  }
  const literals = stringLiteralsWithin(node);
  const globsCss = literals.some((value) => value.includes("css") && !value.startsWith("?") && value !== "raw");
  const asksRaw = literals.some((value) => value === "raw" || new URLSearchParams(value.replace(/^\?/, "")).has("raw"));
  return globsCss && asksRaw;
}

function cssRawUses(source: string, lang: "ts" | "tsx"): string[] {
  const found: string[] = [];
  walkAst(parseAst(source, { lang }), (node) => {
    if (node.type === "Literal" && typeof node.value === "string" && isCssRawSpecifier(node.value)) {
      found.push(node.value);
    } else if (isCssRawGlob(node)) {
      found.push("import.meta.glob");
    }
  });
  return found;
}

const scriptFiles = listSourceFiles(repoRoot, scannedDirectories, [".ts", ".tsx", ".mts", ".js", ".mjs"]).filter(
  (relativePath) => !relativePath.endsWith(".d.ts"),
);

describe(".css ?raw import contract", () => {
  it("scans the repo scripts and still sees ?raw imports of non-CSS files", () => {
    const themeBootstrapTest = "src/__tests__/app/theme-bootstrap-script.node.test.ts";

    expect(scriptFiles.length).toBeGreaterThan(500);
    expect(scriptFiles).toContain(themeBootstrapTest);
    expect(readRepoSource(repoRoot, themeBootstrapTest)).toContain("index.html?raw");
    expect(cssRawUses(readRepoSource(repoRoot, themeBootstrapTest), "ts")).toEqual([]);
  });

  it.each([
    ["a static import", `import css from "./x.css?raw";`],
    ["a dynamic import", `const css = await import("./x.css?raw");`],
    ["a raw query with other flags", `import css from "./x.css?inline&raw";`],
    ["a glob with a query option", `const files = import.meta.glob("./*.css", { query: "?raw" });`],
    ["a glob with the as option", `const files = import.meta.glob(["./*.css"], { as: "raw" });`],
  ])("flags %s", (_label, source) => {
    expect(cssRawUses(source, "ts")).toHaveLength(1);
  });

  it.each([
    ["a ?raw import of a TypeScript source", `import source from "./x.ts?raw";`],
    ["a plain CSS import", `import "./x.css";`],
    ["a CSS inline query", `import css from "./x.css?inline";`],
    ["a glob of stories", `const files = import.meta.glob("./*.stories.tsx", { eager: true });`],
    ["a glob of sources read raw", `const files = import.meta.glob("./*.ts", { query: "?raw" });`],
    ["a comment mentioning the pattern", `// import css from "./x.css?raw"\nconst a = 1;`],
  ])("ignores %s", (_label, source) => {
    expect(cssRawUses(source, "ts")).toEqual([]);
  });

  it("reads stylesheets with readFileSync because Vite rewrites what ?raw yields for a .css file", () => {
    const offenders = scriptFiles.flatMap((relativePath) =>
      cssRawUses(readRepoSource(repoRoot, relativePath), relativePath.endsWith(".tsx") ? "tsx" : "ts").map(
        (use) => `${relativePath}: ${use}`,
      ),
    );

    expect(offenders).toEqual([]);
  });
});
