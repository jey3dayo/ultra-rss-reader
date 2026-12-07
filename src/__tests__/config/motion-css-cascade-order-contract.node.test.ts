import { readFileSync } from "node:fs";
import { join } from "node:path";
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

const IMPORT_DECLARATION_PATTERN = /^[ \t]*import\s+(?:[^;"]*?\s+from\s+)?"S(\d+)"/gm;

function scanScript(source: string): { code: string; literals: string[] } {
  const literals: string[] = [];
  let index = 0;

  function readQuoted(quote: string): string {
    let value = "";
    index += 1;
    while (index < source.length && source[index] !== quote && source[index] !== "\n") {
      if (source[index] === "\\") {
        value += source[index + 1] ?? "";
        index += 2;
        continue;
      }
      value += source[index];
      index += 1;
    }
    index += 1;

    return value;
  }

  function skipTemplate(): void {
    while (index < source.length) {
      const char = source[index];
      if (char === "\\") {
        index += 2;
      } else if (char === "`") {
        index += 1;
        return;
      } else if (char === "$" && source[index + 1] === "{") {
        index += 2;
        scanCode(true);
      } else {
        index += 1;
      }
    }
  }

  function scanCode(insideExpression: boolean): string {
    let code = "";
    let braceDepth = 0;
    while (index < source.length) {
      const char = source[index];
      const next = source[index + 1];
      if (char === "/" && next === "/") {
        while (index < source.length && source[index] !== "\n") {
          index += 1;
        }
      } else if (char === "/" && next === "*") {
        const end = source.indexOf("*/", index + 2);
        index = end === -1 ? source.length : end + 2;
        code += " ";
      } else if (char === '"' || char === "'") {
        literals.push(readQuoted(char));
        code += `"S${literals.length - 1}"`;
      } else if (char === "`") {
        index += 1;
        skipTemplate();
        code += "``";
      } else if (insideExpression && char === "}" && braceDepth === 0) {
        index += 1;
        return code;
      } else {
        if (insideExpression && char === "{") {
          braceDepth += 1;
        } else if (insideExpression && char === "}") {
          braceDepth -= 1;
        }
        code += char;
        index += 1;
      }
    }

    return code;
  }

  return { code: scanCode(false), literals };
}

function importSpecifiers(source: string): string[] {
  const { code, literals } = scanScript(source);

  return [...code.matchAll(IMPORT_DECLARATION_PATTERN)].map(([, literalIndex]) =>
    String(literals[Number(literalIndex)]),
  );
}

function assertImportOrder(source: string, label: string) {
  const specifiers = importSpecifiers(source);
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
    assertImportOrder(mainTsxSource, "src/main.tsx");
  });

  it("imports motion.css after global.css in the Storybook preview", () => {
    assertImportOrder(previewSource, ".storybook/preview.ts");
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
      label: "a global.css import example inside a template literal expression",
      source: `const example = \`\${"x"}\nimport "./styles/global.css";\n\`;\nimport "./styles/motion.css";\n`,
    },
  ])("rejects $label", ({ source }) => {
    expect(() => assertImportOrder(source, "fixture")).toThrow();
  });

  it("accepts motion.css imported after global.css", () => {
    expect(() =>
      assertImportOrder('import "../src/styles/global.css";\nimport "../src/styles/motion.css";\n', "fixture"),
    ).not.toThrow();
  });
});
