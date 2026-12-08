import {
  type AstRecord,
  isTestSourceFile,
  langOfFile,
  listSourceFiles,
  readRepoSource,
  recordField,
  staticStringOf,
  stringField,
  walkAst,
} from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const STORE_HOOK_NAME = "usePreferencesStore";
const STORE_MODULE_PATTERN = /(?:^|\/)stores\/preferences-store$/;
const STORE_IMPORT = `import { ${STORE_HOOK_NAME} } from "@/stores/preferences-store";\n`;
const repoRoot = process.cwd();

const productionSourceFiles = listSourceFiles(repoRoot, ["src"], [".ts", ".tsx"]).filter(
  (relativePath) => !isTestSourceFile(relativePath),
);

function nodeOf(value: unknown): AstRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

function nodesOf(value: unknown): AstRecord[] {
  const nodes: AstRecord[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const node = nodeOf(item);
    if (node !== null) {
      nodes.push(node);
    }
  }
  return nodes;
}

function parameterName(selector: AstRecord): string | null {
  const [first] = nodesOf(selector.params);
  return first !== undefined && first.type === "Identifier" ? stringField(first, "name") : null;
}

function returnedIdentifier(selector: AstRecord): string | null {
  const body = recordField(selector, "body");
  if (body === null) {
    return null;
  }
  if (body.type === "Identifier") {
    return stringField(body, "name");
  }
  const statements = nodesOf(body.body);
  const [only] = statements;
  if (statements.length !== 1 || only === undefined || only.type !== "ReturnStatement") {
    return null;
  }
  const argument = recordField(only, "argument");
  return argument !== null && argument.type === "Identifier" ? stringField(argument, "name") : null;
}

function subscribesToWholeStore(call: AstRecord): boolean {
  const [selector] = nodesOf(call.arguments);
  if (selector === undefined) {
    return true;
  }
  if (selector.type !== "ArrowFunctionExpression" && selector.type !== "FunctionExpression") {
    return false;
  }
  const parameter = parameterName(selector);
  return parameter !== null && parameter === returnedIdentifier(selector);
}

function storeHookLocalNames(program: unknown): Set<string> {
  const names = new Set<string>();
  walkAst(program, (node) => {
    const source = node.type === "ImportDeclaration" ? staticStringOf(recordField(node, "source")) : null;
    if (source === null || !STORE_MODULE_PATTERN.test(source)) {
      return;
    }
    for (const specifier of nodesOf(node.specifiers)) {
      const imported = recordField(specifier, "imported");
      const local = recordField(specifier, "local");
      const importedName = imported === null ? null : (stringField(imported, "name") ?? staticStringOf(imported));
      if (specifier.type === "ImportSpecifier" && importedName === STORE_HOOK_NAME && local !== null) {
        const localName = stringField(local, "name");
        if (localName !== null) {
          names.add(localName);
        }
      }
    }
  });
  return names;
}

function wholeStoreSubscriptions(source: string, lang: "ts" | "tsx"): number {
  const program = parseAst(source, { lang });
  const hookNames = storeHookLocalNames(program);
  let count = 0;
  walkAst(program, (node) => {
    const callee = recordField(node, "callee");
    const calleeName = callee !== null && callee.type === "Identifier" ? stringField(callee, "name") : null;
    if (
      node.type === "CallExpression" &&
      calleeName !== null &&
      hookNames.has(calleeName) &&
      subscribesToWholeStore(node)
    ) {
      count += 1;
    }
  });
  return count;
}

describe("preferences store selector contract", () => {
  it("scans production sources and finds selector subscriptions to the preferences store", () => {
    expect(productionSourceFiles.length).toBeGreaterThan(500);
    const subscribers = productionSourceFiles.filter((relativePath) => {
      const source = readRepoSource(repoRoot, relativePath);
      return storeHookLocalNames(parseAst(source, { lang: langOfFile(relativePath) })).size > 0;
    });
    expect(subscribers.length).toBeGreaterThan(20);
  });

  it.each([
    ["a call without a selector", `${STORE_IMPORT}const { prefs, setPref } = ${STORE_HOOK_NAME}();`],
    ["an identity arrow selector", `${STORE_IMPORT}const store = ${STORE_HOOK_NAME}((s) => s);`],
    [
      "an identity function selector",
      `${STORE_IMPORT}const store = ${STORE_HOOK_NAME}(function (state) { return state; });`,
    ],
    [
      "an identity block-bodied arrow selector",
      `${STORE_IMPORT}const store = ${STORE_HOOK_NAME}((s) => { return s; });`,
    ],
    [
      "an aliased import",
      `import { ${STORE_HOOK_NAME} as usePrefs } from "../stores/preferences-store";\nconst store = usePrefs();`,
    ],
    [
      "a relative import of the store module",
      `import { ${STORE_HOOK_NAME} } from "../../stores/preferences-store";\nconst store = ${STORE_HOOK_NAME}();`,
    ],
  ])("detects %s as a subscription to the whole store", (_label, source) => {
    expect(wholeStoreSubscriptions(source, "tsx")).toBe(1);
  });

  it.each([
    ["a single value selector", `${STORE_IMPORT}const setPref = ${STORE_HOOK_NAME}((s) => s.setPref);`],
    [
      "a resolved preference selector",
      `${STORE_IMPORT}const theme = ${STORE_HOOK_NAME}((s) => resolvePreferenceValue(s.prefs, "theme"));`,
    ],
    ["a state read outside a hook", `${STORE_IMPORT}const prefs = ${STORE_HOOK_NAME}.getState().prefs;`],
    ["an unrelated hook without a selector", `${STORE_IMPORT}const value = useOtherStore();`],
    [
      "a function parameter with the same name",
      `function read(${STORE_HOOK_NAME}: () => string) {\n  return ${STORE_HOOK_NAME}();\n}`,
    ],
    [
      "a local variable with the same name",
      `const ${STORE_HOOK_NAME} = () => "value";\nconst value = ${STORE_HOOK_NAME}();`,
    ],
    [
      "an identically named import from another module",
      `import { ${STORE_HOOK_NAME} } from "./other-store";\nconst value = ${STORE_HOOK_NAME}();`,
    ],
    [
      "a same-named import of another export",
      `import { somethingElse as ${STORE_HOOK_NAME} } from "@/stores/preferences-store";\nconst value = ${STORE_HOOK_NAME}();`,
    ],
  ])("does not flag %s", (_label, source) => {
    expect(wholeStoreSubscriptions(source, "tsx")).toBe(0);
  });

  it("keeps production code from subscribing to the whole preferences store", () => {
    const offenders = productionSourceFiles.filter(
      (relativePath) => wholeStoreSubscriptions(readRepoSource(repoRoot, relativePath), langOfFile(relativePath)) > 0,
    );

    expect(offenders).toEqual([]);
  });
});
