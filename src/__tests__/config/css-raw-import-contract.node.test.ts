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
import { describe, expect, it } from "vite-plus/test";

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
  it("reads stylesheets with readFileSync because Vite rewrites what ?raw yields for a .css file", () => {
    const offenders = scriptFiles.flatMap((relativePath) =>
      cssRawUses(readRepoSource(repoRoot, relativePath), relativePath.endsWith(".tsx") ? "tsx" : "ts").map(
        (use) => `${relativePath}: ${use}`,
      ),
    );

    expect(offenders).toEqual([]);
  });
});
