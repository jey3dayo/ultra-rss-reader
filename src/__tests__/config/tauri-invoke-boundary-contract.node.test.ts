import {
  type AstRecord,
  collectModuleReferences,
  isTestSourceFile,
  langOfFile,
  listSourceFiles,
  type ModuleReference,
  readRepoSource,
  recordField,
  staticStringOf,
  stringField,
  walkAst,
} from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const INVOKE_OWNER_FILE = "src/api/tauri-commands/runtime.ts";
const TAURI_CORE_SPECIFIERS = ["@tauri-apps/api/core", "@tauri-apps/api"];
const RAW_INVOKE_NAMES = ["invoke", "core"];
const RAW_INVOKE_HELPERS = ["invokeWithResponseSchema", "invokeWithoutResponseSchema"];

const productionFiles = listSourceFiles(repoRoot, ["src"], [".ts", ".tsx"]).filter(
  (relativePath) => !isTestSourceFile(relativePath) && !relativePath.endsWith(".d.ts"),
);

function reachesRawInvoke(reference: ModuleReference): boolean {
  return (
    TAURI_CORE_SPECIFIERS.includes(reference.specifier) &&
    (reference.hasNonNamedBinding || reference.importedNames.some((name) => RAW_INVOKE_NAMES.includes(name)))
  );
}

function namedMember(node: AstRecord | null, name: string): boolean {
  if (node === null) {
    return false;
  }
  return node.type === "Identifier" ? node.name === name : staticStringOf(node) === name;
}

function isInternalsInvokeCall(node: AstRecord): boolean {
  const callee = recordField(node, "callee");
  if (node.type !== "CallExpression" || callee === null || callee.type !== "MemberExpression") {
    return false;
  }
  const owner = recordField(callee, "object");
  const ownerName = owner !== null && owner.type === "MemberExpression" ? recordField(owner, "property") : owner;
  return namedMember(recordField(callee, "property"), "invoke") && namedMember(ownerName, "__TAURI_INTERNALS__");
}

function rawInvokeViolations(source: string, lang: "ts" | "tsx"): string[] {
  const violations = collectModuleReferences(source, lang)
    .filter(reachesRawInvoke)
    .map((reference) => `${reference.kind} of ${reference.specifier}`);
  walkAst(parseAst(source, { lang }), (node) => {
    if (isInternalsInvokeCall(node)) {
      violations.push("__TAURI_INTERNALS__.invoke(...) call");
    }
  });
  return violations;
}

function enclosingFunctionName(ancestors: AstRecord[]): string | null {
  for (const ancestor of ancestors.toReversed()) {
    if (ancestor.type === "FunctionDeclaration") {
      return stringField(recordField(ancestor, "id") ?? {}, "name");
    }
  }
  return null;
}

function exportedNames(source: string): string[] {
  const names: string[] = [];
  walkAst(parseAst(source, { lang: "ts" }), (node) => {
    if (node.type !== "ExportNamedDeclaration") {
      return;
    }
    const declaration = recordField(node, "declaration");
    const declarationId = declaration === null ? null : recordField(declaration, "id");
    if (declarationId !== null && typeof declarationId.name === "string") {
      names.push(declarationId.name);
    }
    for (const specifier of Array.isArray(node.specifiers) ? node.specifiers : []) {
      const local = typeof specifier === "object" && specifier !== null ? recordField(specifier, "local") : null;
      if (local !== null && typeof local.name === "string") {
        names.push(local.name);
      }
    }
  });
  return names;
}

function invokeCallerFunctions(source: string): (string | null)[] {
  const callers: (string | null)[] = [];
  walkAst(parseAst(source, { lang: "ts" }), (node, ancestors) => {
    const callee = recordField(node, "callee");
    if (node.type === "CallExpression" && callee !== null && callee.type === "Identifier" && callee.name === "invoke") {
      callers.push(enclosingFunctionName(ancestors));
    }
  });
  return callers;
}

describe("Tauri invoke boundary contract", () => {
  it("scans production sources and finds the invoke import in its owner file", () => {
    expect(productionFiles.length).toBeGreaterThan(500);
    expect(productionFiles).toContain(INVOKE_OWNER_FILE);
    expect(rawInvokeViolations(readRepoSource(repoRoot, INVOKE_OWNER_FILE), "ts")).toEqual([
      "import of @tauri-apps/api/core",
    ]);
  });

  it.each([
    ["a named invoke import", `import { invoke } from "@tauri-apps/api/core";`, "import of @tauri-apps/api/core"],
    [
      "an aliased invoke import",
      `import { invoke as call } from "@tauri-apps/api/core";`,
      "import of @tauri-apps/api/core",
    ],
    ["a namespace import", `import * as core from "@tauri-apps/api/core";`, "import of @tauri-apps/api/core"],
    ["a root package import", `import { core } from "@tauri-apps/api";`, "import of @tauri-apps/api"],
    ["a re-export", `export { invoke } from "@tauri-apps/api/core";`, "export-from of @tauri-apps/api/core"],
    [
      "a dynamic import",
      `const core = await import("@tauri-apps/api/core");`,
      "dynamic-import of @tauri-apps/api/core",
    ],
    ["an internals member call", `window.__TAURI_INTERNALS__.invoke("cmd");`, "__TAURI_INTERNALS__.invoke(...) call"],
    [
      "a computed internals member call",
      `window["__TAURI_INTERNALS__"].invoke("cmd");`,
      "__TAURI_INTERNALS__.invoke(...) call",
    ],
    ["a bare internals member call", `__TAURI_INTERNALS__.invoke("cmd");`, "__TAURI_INTERNALS__.invoke(...) call"],
  ])("flags %s", (_label, source, violation) => {
    expect(rawInvokeViolations(source, "ts")).toEqual([violation]);
  });

  it.each([
    ["another export of the core module", `import { convertFileSrc } from "@tauri-apps/api/core";`],
    ["a re-export of another core export", `export { convertFileSrc } from "@tauri-apps/api/core";`],
    ["an unrelated invoke method", `callback.invoke("cmd");`],
    ["a side-effect import of the core module", `import "@tauri-apps/api/core";`],
    ["the event module", `import { listen } from "@tauri-apps/api/event";`],
    [
      "an existence check of the internals invoke",
      `const has = typeof Reflect.get(window.__TAURI_INTERNALS__, "invoke") === "function";`,
    ],
  ])("ignores %s", (_label, source) => {
    expect(rawInvokeViolations(source, "ts")).toEqual([]);
  });

  it("routes every Tauri invoke through safeInvoke in src/api/tauri-commands/runtime.ts", () => {
    const offenders = productionFiles
      .filter((relativePath) => relativePath !== INVOKE_OWNER_FILE)
      .flatMap((relativePath) =>
        rawInvokeViolations(readRepoSource(repoRoot, relativePath), langOfFile(relativePath)).map(
          (violation) => `${relativePath}: ${violation}`,
        ),
      );

    expect(offenders).toEqual([]);
  });

  it("calls invoke only from private helpers of safeInvoke inside the owner file", () => {
    const ownerSource = readRepoSource(repoRoot, INVOKE_OWNER_FILE);
    const callers = invokeCallerFunctions(ownerSource);
    const exported = exportedNames(ownerSource);

    expect(callers.length).toBeGreaterThan(0);
    expect(callers.filter((caller) => caller === null || !RAW_INVOKE_HELPERS.includes(caller))).toEqual([]);
    expect(exported).toContain("safeInvoke");
    expect(exported.filter((name) => RAW_INVOKE_HELPERS.includes(name))).toEqual([]);
  });

  it("detects an exported or unknown invoke caller in the owner source", () => {
    const leaky = `import { invoke } from "@tauri-apps/api/core";\nexport function rawInvoke(cmd: string) { return invoke(cmd); }\nasync function invokeWithoutResponseSchema(cmd: string) { return invoke(cmd); }\nexport { invokeWithoutResponseSchema };`;

    expect(invokeCallerFunctions(leaky)).toEqual(["rawInvoke", "invokeWithoutResponseSchema"]);
    expect(exportedNames(leaky)).toEqual(expect.arrayContaining(["rawInvoke", "invokeWithoutResponseSchema"]));
  });
});
