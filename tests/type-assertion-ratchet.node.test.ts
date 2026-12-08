import {
  type AstRecord,
  isTestSourceFile,
  listSourceFiles,
  readRepoSource,
  recordField,
  walkAst,
} from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();

const allowedAssertionCounts: Readonly<Record<string, number>> = {
  "src/components/reader/add-feed-dialog-state.ts": 2,
  "src/components/reader/hooks/command-palette/use-command-search.ts": 1,
  "src/components/reader/hooks/use-reader-passive-layout.ts": 2,
  "src/components/settings/data-settings.tsx": 1,
  "src/components/settings/lib/actions-settings-view-model.ts": 1,
  "src/constants/storage.ts": 1,
  "src/dev/mock-runtime.ts": 2,
  "src/hooks/use-cancel-reader-queries-on-account-switch.ts": 1,
  "src/lib/browser/browser-webview-dev-cleanup.ts": 1,
  "src/lib/command-palette/command-history-storage.ts": 1,
  "src/lib/content/html.ts": 2,
  "src/lib/i18n-resources.ts": 4,
  "src/lib/i18n/use-stable-open-translation.ts": 2,
  "src/lib/keyboard/keyboard-shortcuts.ts": 1,
  "src/lib/runtime/match-media-listener.ts": 1,
  "src/lib/settings/preference-value-parsing.ts": 6,
  "src/schemas/parse.ts": 1,
  "src/schemas/preference-values.ts": 2,
  "src/stores/ui-store.ts": 3,
};

function isConstAssertion(node: AstRecord): boolean {
  const annotation = recordField(node, "typeAnnotation");
  const typeName = annotation === null ? null : recordField(annotation, "typeName");
  return annotation?.type === "TSTypeReference" && typeName?.name === "const";
}

function countAssertions(source: string, lang: "ts" | "tsx"): number {
  let count = 0;
  walkAst(parseAst(source, { lang }), (node) => {
    if ((node.type === "TSAsExpression" || node.type === "TSTypeAssertion") && !isConstAssertion(node)) {
      count += 1;
    }
  });
  return count;
}

function isProductionSource(path: string): boolean {
  return !isTestSourceFile(path) && !path.includes(".stories.");
}

describe("type assertion ratchet", () => {
  const counts = new Map(
    listSourceFiles(repoRoot, ["src"], [".ts", ".tsx"])
      .filter(isProductionSource)
      .map((path) => [path, countAssertions(readRepoSource(repoRoot, path), path.endsWith(".tsx") ? "tsx" : "ts")]),
  );

  it("keeps production source files within their recorded assertion count", () => {
    const overages = [...counts].flatMap(([path, count]) =>
      count > (allowedAssertionCounts[path] ?? 0) ? [`${path}: ${count} > ${allowedAssertionCounts[path] ?? 0}`] : [],
    );

    expect(overages).toEqual([]);
  });

  it("lowers the recorded count when assertions are removed", () => {
    const stale = Object.entries(allowedAssertionCounts).flatMap(([path, allowed]) =>
      (counts.get(path) ?? 0) < allowed ? [`${path}: ${counts.get(path) ?? 0} < ${allowed}`] : [],
    );

    expect(stale).toEqual([]);
  });

  it("counts a non-const assertion", () => {
    expect(countAssertions("const value = input as Output;", "ts")).toBe(1);
  });

  it("counts an angle-bracket assertion", () => {
    expect(countAssertions("const value = <Output>input;", "ts")).toBe(1);
  });

  it("counts an assertion through unknown", () => {
    expect(countAssertions("const value = JSON.parse(text) as unknown;", "ts")).toBe(1);
  });

  it("does not count as const, satisfies, or import aliases", () => {
    expect(
      countAssertions(
        'import { a as b } from "x";\nconst value = [1] as const;\nconst other = {} satisfies object;',
        "ts",
      ),
    ).toBe(0);
  });
});
