import {
  type AstRecord,
  collectModuleReferences,
  listSourceFiles,
  readRepoSource,
  recordField,
  staticStringOf,
  walkAst,
} from "@tests/helpers/ts-source-scan";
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

function argumentAt(node: AstRecord, index: number): AstRecord | null {
  const argument = Array.isArray(node.arguments) ? node.arguments[index] : null;
  return typeof argument === "object" && argument !== null && !Array.isArray(argument) ? argument : null;
}

function globPatterns(node: AstRecord): string[] {
  const patternsNode = argumentAt(node, 0);
  const elements =
    patternsNode !== null && patternsNode.type === "ArrayExpression" ? patternsNode.elements : [patternsNode];
  return (Array.isArray(elements) ? elements : []).flatMap((element) => {
    const pattern = typeof element === "object" && element !== null ? staticStringOf(element) : null;
    return pattern === null ? [] : [pattern];
  });
}

function matchesCssFile(pattern: string): boolean {
  const lastSegment = pattern.slice(pattern.lastIndexOf("/") + 1);
  return /(\.css|\.\*|\.\{[^}]*\bcss\b[^}]*\})$/.test(lastSegment);
}

function optionProperty(options: AstRecord | null, name: string): AstRecord | null {
  if (options === null || options.type !== "ObjectExpression" || !Array.isArray(options.properties)) {
    return null;
  }
  for (const property of options.properties) {
    if (typeof property !== "object" || property === null || Array.isArray(property)) {
      continue;
    }
    const key = recordField(property, "key");
    const keyName = key === null ? null : key.type === "Identifier" ? key.name : staticStringOf(key);
    if (keyName === name) {
      return recordField(property, "value");
    }
  }
  return null;
}

function asksRaw(options: AstRecord | null): boolean {
  const asOption = optionProperty(options, "as");
  const queryOption = optionProperty(options, "query");
  if (asOption !== null && staticStringOf(asOption) === "raw") {
    return true;
  }
  if (queryOption === null) {
    return false;
  }
  const queryString = staticStringOf(queryOption);
  if (queryString !== null) {
    return queryString === "raw" || new URLSearchParams(queryString.replace(/^\?/, "")).has("raw");
  }
  const rawFlag = optionProperty(queryOption, "raw");
  return rawFlag !== null && rawFlag.value !== false;
}

function isCssRawGlob(node: AstRecord): boolean {
  return isImportMetaGlobCall(node) && globPatterns(node).some(matchesCssFile) && asksRaw(argumentAt(node, 1));
}

function cssRawUses(source: string, lang: "ts" | "tsx"): string[] {
  const uses = collectModuleReferences(source, lang)
    .filter((reference) => isCssRawSpecifier(reference.specifier))
    .map((reference) => reference.specifier);
  walkAst(parseAst(source, { lang }), (node) => {
    if (isCssRawGlob(node)) {
      uses.push("import.meta.glob");
    }
  });
  return uses;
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
    ["a glob with an object query", `const files = import.meta.glob("./*.css", { query: { raw: true } });`],
    ["a glob over any extension", `const files = import.meta.glob("./styles/*.*", { query: "?raw" });`],
    ["a glob over a CSS brace group", `const files = import.meta.glob("./*.{css,scss}", { query: "?raw" });`],
    ["a template literal dynamic import", "const css = await import(`./x.css?raw`);"],
    ["an import-equals declaration", `import css = require("./x.css?raw");`],
  ])("flags %s", (_label, source) => {
    expect(cssRawUses(source, "ts")).toHaveLength(1);
  });

  it.each([
    ["a ?raw import of a TypeScript source", `import source from "./x.ts?raw";`],
    ["a plain CSS import", `import "./x.css";`],
    ["a CSS inline query", `import css from "./x.css?inline";`],
    ["a glob of stories", `const files = import.meta.glob("./*.stories.tsx", { eager: true });`],
    ["a glob of sources read raw", `const files = import.meta.glob("./*.ts", { query: "?raw" });`],
    ["a glob under a css-named directory", `const files = import.meta.glob("./css-utils/*.ts", { query: "?raw" });`],
    ["a CSS glob without a raw query", `const files = import.meta.glob("./*.css", { eager: true });`],
    ["an expected value written as a string", `expect(specifier).toBe("./probe.css?raw");`],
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
