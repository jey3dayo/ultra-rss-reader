import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

// Structural regression guard for the global.css -> motion.css extraction.
// motion.css's rules must keep winning the cascade the same way they did as
// the tail of global.css: they are plain (unlayered) CSS that has to be the
// LAST unlayered CSS the app loads, so they keep beating earlier unlayered
// rules and Tailwind's layered utilities. Three ways to break that, each
// guarded below:
// - importing motion.css before global.css in an entry point (order reversal)
// - wrapping motion.css in `@layer` (layered CSS always loses to unlayered
//   CSS, so a layered motion.css would silently stop overriding utilities)
// - importing motion.css via `@import` inside global.css itself (a CSS
//   `@import` must sit at the top of the file, which would move motion rules
//   from "last" to "first" and flip who wins on equal specificity)
//
// These read from disk rather than through a `?raw` import: the Vite CSS
// pipeline rewrites what `?raw` yields for a stylesheet, and an injected
// `@layer` at-rule did not survive into the imported string, so the guard
// below passed against a genuinely layered file. Reading the bytes is what
// gives this contract any detection power.

function readRepoFile(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

/** Strips CSS comments so prose mentioning an at-rule cannot stand in for one. */
function stripCssComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

const mainTsxSource = readRepoFile("src/main.tsx");
const previewSource = readRepoFile(".storybook/preview.ts");
const globalCssSource = readRepoFile("src/styles/global.css");
const motionCssSource = readRepoFile("src/styles/motion.css");

type ScriptLang = "ts" | "tsx";

function importSpecifiers(source: string, lang: ScriptLang): string[] {
  return parseAst(source, { lang }).body.flatMap((node) =>
    node.type === "ImportDeclaration" ? [String(node.source.value)] : [],
  );
}

function assertImportOrder(source: string, label: string, lang: ScriptLang) {
  const specifiers = importSpecifiers(source, lang);
  const globalCssImportIndex = specifiers.findIndex((specifier) => specifier.endsWith("styles/global.css"));
  const motionCssImportIndex = specifiers.findIndex((specifier) => specifier.endsWith("styles/motion.css"));

  expect(globalCssImportIndex, `${label} should import global.css`).toBeGreaterThanOrEqual(0);
  expect(motionCssImportIndex, `${label} should import motion.css`).toBeGreaterThanOrEqual(0);
  expect(motionCssImportIndex, `${label} must import motion.css after global.css`).toBeGreaterThan(
    globalCssImportIndex,
  );
}

describe("motion.css cascade order contract", () => {
  it("imports motion.css after global.css in the app entry point", () => {
    assertImportOrder(mainTsxSource, "src/main.tsx", "tsx");
  });

  it("imports motion.css after global.css in the Storybook preview", () => {
    assertImportOrder(previewSource, ".storybook/preview.ts", "ts");
  });

  it("keeps motion.css unlayered so it still wins over Tailwind's layered utilities", () => {
    expect(stripCssComments(motionCssSource)).not.toMatch(/@layer\b/);
  });

  it("does not re-import motion.css from inside global.css", () => {
    expect(stripCssComments(globalCssSource)).not.toMatch(/@import\s+["']\.\/motion\.css["']/);
  });

  it.each([
    {
      label: "reversed imports",
      source: 'import "./styles/motion.css";\nimport "./styles/global.css";\n',
    },
    {
      label: "reversed imports behind a line comment naming global.css first",
      source: '// styles/global.css\nimport "./styles/motion.css";\nimport "./styles/global.css";\n',
    },
    {
      label: "reversed imports behind a block comment naming global.css first",
      source: '/* import "./styles/global.css"; */\nimport "./styles/motion.css";\nimport "./styles/global.css";\n',
    },
    {
      label: "a commented-out global.css import",
      source: '// import "./styles/global.css";\nimport "./styles/motion.css";\n',
    },
    {
      label: "a global.css import example inside a leading template literal",
      source:
        'const example = `\nimport "./styles/global.css";\n`;\nimport "./styles/motion.css";\nimport "./styles/global.css";\n',
    },
    {
      label: "a global.css import example inside a template literal expression with a regex literal",
      source: `const example = \`\${/}/}\nimport "./styles/global.css";\n\`;\nimport "./styles/motion.css";\nimport "./styles/global.css";\n`,
    },
    {
      label: "a global.css import example inside JSX text",
      source:
        'const view = <p>\nimport "./styles/global.css";\n</p>;\nimport "./styles/motion.css";\nimport "./styles/global.css";\n',
    },
    {
      label: "a dynamic global.css import instead of a static declaration",
      source: 'import "./styles/motion.css";\nconst load = () => import("./styles/global.css");\n',
    },
  ])("rejects $label", ({ source }) => {
    expect(() => assertImportOrder(source, "fixture", "tsx")).toThrow();
  });

  it.each([
    {
      label: "plain imports",
      source: 'import "../src/styles/global.css";\nimport "../src/styles/motion.css";\n',
    },
    {
      label: "a regex literal containing a block comment opener before the imports",
      source: 'const pattern = /[/*]/;\nimport "../src/styles/global.css";\nimport "../src/styles/motion.css";\n',
    },
    {
      label: "a template literal containing import text between the imports",
      source:
        'import "../src/styles/global.css";\nconst example = `\nimport "./styles/motion.css";\n`;\nimport "../src/styles/motion.css";\n',
    },
  ])("accepts motion.css imported after global.css with $label", ({ source }) => {
    expect(() => assertImportOrder(source, "fixture", "tsx")).not.toThrow();
  });
});
