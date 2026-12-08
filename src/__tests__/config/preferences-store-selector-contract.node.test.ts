import {
  type AstRecord,
  isTestSourceFile,
  langOfFile,
  listSourceFiles,
  readRepoSource,
  recordField,
  stringField,
  walkAst,
} from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const STORE_HOOK_NAME = "usePreferencesStore";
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

function wholeStoreSubscriptions(source: string, lang: "ts" | "tsx"): number {
  let count = 0;
  walkAst(parseAst(source, { lang }), (node) => {
    const callee = recordField(node, "callee");
    if (
      node.type === "CallExpression" &&
      callee !== null &&
      callee.type === "Identifier" &&
      callee.name === STORE_HOOK_NAME &&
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
    const subscribers = productionSourceFiles.filter((relativePath) =>
      readRepoSource(repoRoot, relativePath).includes(`${STORE_HOOK_NAME}((`),
    );
    expect(subscribers.length).toBeGreaterThan(20);
  });

  it.each([
    ["a call without a selector", `const { prefs, setPref } = ${STORE_HOOK_NAME}();`],
    ["an identity arrow selector", `const store = ${STORE_HOOK_NAME}((s) => s);`],
    ["an identity function selector", `const store = ${STORE_HOOK_NAME}(function (state) { return state; });`],
    ["an identity block-bodied arrow selector", `const store = ${STORE_HOOK_NAME}((s) => { return s; });`],
  ])("detects %s as a subscription to the whole store", (_label, source) => {
    expect(wholeStoreSubscriptions(source, "tsx")).toBe(1);
  });

  it.each([
    ["a single value selector", `const setPref = ${STORE_HOOK_NAME}((s) => s.setPref);`],
    [
      "a resolved preference selector",
      `const theme = ${STORE_HOOK_NAME}((s) => resolvePreferenceValue(s.prefs, "theme"));`,
    ],
    ["a state read outside a hook", `const prefs = ${STORE_HOOK_NAME}.getState().prefs;`],
    ["an unrelated hook without a selector", "const value = useOtherStore();"],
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
