import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AstRecord, langOfFile, recordField, stringField, walkAst } from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const SRC_ROOT = join(process.cwd(), "src");
const SCRIPT_FILE = /\.tsx?$/;
const NON_PRODUCTION_FILE = /(?:^|\/)__tests__\/|\.(?:test|stories)\.tsx?$/;

type SourceFile = { path: string; content: string };

const productionScripts: SourceFile[] = readdirSync(SRC_ROOT, { recursive: true, encoding: "utf8" })
  .map((entry) => entry.replaceAll("\\", "/"))
  .filter((entry) => SCRIPT_FILE.test(entry) && !NON_PRODUCTION_FILE.test(entry))
  .map((path) => ({ path, content: readFileSync(join(SRC_ROOT, path), "utf8") }));

const virtualFile = (path: string, content: string): SourceFile => ({ path, content });
const tsx = (content: string) => virtualFile("components/x.tsx", content);
const ts = (content: string) => virtualFile("lib/x.ts", content);

function pathsWhere(files: SourceFile[], predicate: (file: SourceFile) => boolean): string[] {
  return files.filter(predicate).map((file) => file.path);
}

function parse(file: SourceFile): unknown {
  return parseAst(file.content, { lang: langOfFile(file.path) });
}

function listField(node: AstRecord, key: string): AstRecord[] {
  const value = node[key];
  return Array.isArray(value)
    ? value.filter((item): item is AstRecord => typeof item === "object" && item !== null)
    : [];
}

function stringLiterals(file: SourceFile): string[] {
  const literals: string[] = [];
  walkAst(parse(file), (node) => {
    if (node.type === "Literal") {
      const value = stringField(node, "value");
      if (value !== null) {
        literals.push(value);
      }
    } else if (node.type === "TemplateElement") {
      const cooked = stringField(recordField(node, "value") ?? {}, "cooked");
      if (cooked !== null) {
        literals.push(cooked);
      }
    }
  });
  return literals;
}

type ClassToken = { variants: string[]; utility: string };

function splitVariants(token: string): ClassToken {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of token) {
    if (char === "[") {
      depth += 1;
    } else if (char === "]") {
      depth = Math.max(0, depth - 1);
    }
    if (char === ":" && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  const utility = current.startsWith("!") ? current.slice(1) : current;
  return { variants: parts, utility };
}

function classTokens(file: SourceFile): ClassToken[] {
  return stringLiterals(file)
    .flatMap((literal) => literal.split(/\s+/))
    .filter((token) => token.length > 0)
    .map(splitVariants);
}

const COLOR_UTILITY_PREFIX = "bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|caret|accent";
const TAILWIND_PALETTE =
  "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone";
const RAW_PALETTE_UTILITY = new RegExp(
  `^(?:${COLOR_UTILITY_PREFIX}|shadow)-(?:${TAILWIND_PALETTE})-\\d{2,3}(?:\\/.*)?$`,
);
const COLOR_FUNCTION = String.raw`(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(`;
const COLOR_LITERAL_UTILITY = new RegExp(
  `^(?:${COLOR_UTILITY_PREFIX})-\\[(?:#[0-9a-f]{3,8}\\]|${COLOR_FUNCTION})`,
  "i",
);
const TEXT_FOREGROUND_OPACITY_UTILITY = /^text-foreground\/(?:\d|\[)/;
const PRIMARY_FOCUS_UTILITY = /^(?:ring|outline|border|ring-offset)-primary(?:\/.*)?$/;

const COLOR_EXCEPTION_FILES = ["components/shared/exception-palettes.ts"];
const COLOR_EXCEPTION_DIRECTORIES = ["components/storybook/", "components/debug/"];

function isColorException(file: SourceFile): boolean {
  return (
    COLOR_EXCEPTION_FILES.includes(file.path) ||
    COLOR_EXCEPTION_DIRECTORIES.some((directory) => file.path.startsWith(directory))
  );
}

function hasHandPickedTextForegroundOpacity(file: SourceFile): boolean {
  return classTokens(file).some(({ utility }) => TEXT_FOREGROUND_OPACITY_UTILITY.test(utility));
}

function hasPrimaryFocusColor(file: SourceFile): boolean {
  return classTokens(file).some(
    ({ variants, utility }) =>
      variants.some((variant) => variant.includes("focus")) && PRIMARY_FOCUS_UTILITY.test(utility),
  );
}

function hasRawPaletteOrColorLiteral(file: SourceFile): boolean {
  return classTokens(file).some(
    ({ utility }) => RAW_PALETTE_UTILITY.test(utility) || COLOR_LITERAL_UTILITY.test(utility),
  );
}

function memberReads(file: SourceFile, propertyName: string): number {
  let reads = 0;
  walkAst(parse(file), (node) => {
    if (node.type !== "MemberExpression") {
      return;
    }
    const property = recordField(node, "property");
    if (property === null) {
      return;
    }
    const name = node.computed === true ? stringField(property, "value") : stringField(property, "name");
    if (name === propertyName) {
      reads += 1;
    }
  });
  return reads;
}

const IME_ENTRY_FILES = [
  "lib/keyboard/ime-key-event.ts",
  "components/reader/hooks/article-list/use-article-list-keydown-handler.ts",
  "hooks/use-keyboard.ts",
];

function readsIsComposingDirectly(file: SourceFile): boolean {
  return memberReads(file, "isComposing") > 0;
}

function objectKeys(node: AstRecord | null): string[] {
  if (node === null) {
    return [];
  }
  switch (node.type) {
    case "ObjectExpression":
      return listField(node, "properties").flatMap((property) => {
        const key = recordField(property, "key");
        return key === null ? [] : [stringField(key, "name") ?? stringField(key, "value") ?? ""];
      });
    case "ConditionalExpression":
      return [...objectKeys(recordField(node, "consequent")), ...objectKeys(recordField(node, "alternate"))];
    case "LogicalExpression":
      return objectKeys(recordField(node, "right"));
    case "ParenthesizedExpression":
      return objectKeys(recordField(node, "expression"));
    default:
      return [];
  }
}

type ElementAttributes = { tag: string; names: Set<string> };

function jsxElementAttributes(file: SourceFile): ElementAttributes[] {
  const elements: ElementAttributes[] = [];
  walkAst(parse(file), (node) => {
    if (node.type !== "JSXOpeningElement") {
      return;
    }
    const names = new Set<string>();
    for (const attribute of listField(node, "attributes")) {
      if (attribute.type === "JSXSpreadAttribute") {
        for (const key of objectKeys(recordField(attribute, "argument"))) {
          names.add(key);
        }
        continue;
      }
      const name = stringField(recordField(attribute, "name") ?? {}, "name");
      if (name === null) {
        continue;
      }
      names.add(name);
    }
    const tag = stringField(recordField(node, "name") ?? {}, "name") ?? "?";
    elements.push({ tag, names });
  });
  return elements;
}

function inertAriaHiddenMismatches(file: SourceFile): string[] {
  return jsxElementAttributes(file).flatMap(({ tag, names }) => {
    if (names.has("inert") && !names.has("aria-hidden")) {
      return [`${file.path} <${tag}> has inert without aria-hidden`];
    }
    return [];
  });
}

describe("design source AST contract", () => {
  it("reads the production script tree it guards", () => {
    const paths = productionScripts.map((file) => file.path);

    expect(paths.length).toBeGreaterThan(500);
    expect(paths).toEqual(
      expect.arrayContaining(["components/ui/dialog.tsx", "lib/keyboard/ime-key-event.ts", "hooks/use-keyboard.ts"]),
    );
    expect(paths.some((path) => NON_PRODUCTION_FILE.test(path))).toBe(false);
  });

  describe("body text uses tiers, not a hand-picked foreground opacity", () => {
    it("has no text-foreground/NN class in production source", () => {
      expect(pathsWhere(productionScripts, hasHandPickedTextForegroundOpacity)).toEqual([]);
    });

    it("sees the class tokens of a real component", () => {
      const dialog = productionScripts.find((file) => file.path === "components/ui/dialog.tsx");

      expect(dialog && classTokens(dialog).some(({ utility }) => utility === "bg-dialog-scrim")).toBe(true);
    });

    it("flags a hand-picked opacity behind variants and in template literals", () => {
      expect(hasHandPickedTextForegroundOpacity(tsx('const c = "text-foreground/60";'))).toBe(true);
      expect(hasHandPickedTextForegroundOpacity(tsx('const c = "p-2 hover:text-foreground/[0.6]";'))).toBe(true);
      expect(hasHandPickedTextForegroundOpacity(tsx("const c = `p-2 dark:!text-foreground/70`;"))).toBe(true);
      expect(hasHandPickedTextForegroundOpacity(tsx('const c = "text-foreground text-foreground-soft";'))).toBe(false);
      expect(hasHandPickedTextForegroundOpacity(tsx('const c = "text-sidebar-foreground/54";'))).toBe(false);
      expect(hasHandPickedTextForegroundOpacity(tsx("// text-foreground/60\nconst c = 1;"))).toBe(false);
    });
  });

  describe("the primary color is not a focus color", () => {
    it("has no ring, outline, or border primary utility behind a focus variant", () => {
      expect(pathsWhere(productionScripts, hasPrimaryFocusColor)).toEqual([]);
    });

    it("flags primary behind any focus variant and ignores non-focus primary", () => {
      expect(hasPrimaryFocusColor(tsx('const c = "focus-visible:ring-primary";'))).toBe(true);
      expect(hasPrimaryFocusColor(tsx('const c = "dark:focus:border-primary/50";'))).toBe(true);
      expect(hasPrimaryFocusColor(tsx('const c = "has-[:focus-visible]:ring-primary";'))).toBe(true);
      expect(hasPrimaryFocusColor(tsx('const c = "focus-visible:outline-primary";'))).toBe(true);
      expect(hasPrimaryFocusColor(tsx('const c = "focus-visible:ring-focus-ring";'))).toBe(false);
      expect(hasPrimaryFocusColor(tsx('const c = "border-primary data-[checked]:border-primary";'))).toBe(false);
      expect(hasPrimaryFocusColor(tsx('const c = "focus-visible:bg-primary";'))).toBe(false);
    });
  });

  describe("component colors come from semantic tokens", () => {
    it("has no raw Tailwind palette class or color literal outside the central palettes and dev specimens", () => {
      expect(
        pathsWhere(
          productionScripts.filter((file) => !isColorException(file)),
          hasRawPaletteOrColorLiteral,
        ),
      ).toEqual([]);
    });

    it("keeps every color exception real and still carrying a raw color", () => {
      for (const path of COLOR_EXCEPTION_FILES) {
        const file = productionScripts.find((candidate) => candidate.path === path);
        expect(file && hasRawPaletteOrColorLiteral(file), path).toBe(true);
      }
      for (const directory of COLOR_EXCEPTION_DIRECTORIES) {
        expect(
          productionScripts.some((file) => file.path.startsWith(directory)),
          directory,
        ).toBe(true);
      }
    });

    it("flags palette steps and color literals in class strings", () => {
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "bg-gray-600 p-2";'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "hover:text-red-500/60";'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "bg-[#0062BE]";'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "border-[rgb(20_20_20)]";'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(tsx("const c = `ring-[oklch(0.7_0.1_200)]`;"))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "bg-surface-1 text-foreground border-border";'))).toBe(false);
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "bg-[var(--sidebar-hover-surface)]";'))).toBe(false);
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "shadow-elevation-1 text-[length:12px]";'))).toBe(false);
      expect(hasRawPaletteOrColorLiteral(tsx('const c = "shadow-[inset_0_1px_0_var(--x)]";'))).toBe(false);
      expect(hasRawPaletteOrColorLiteral(tsx("// bg-gray-600\nconst c = 1;"))).toBe(false);
    });
  });

  describe("IME composition is read through the shared helper", () => {
    it("reads the isComposing member only in the IME entry and the native event adapters", () => {
      expect(pathsWhere(productionScripts, readsIsComposingDirectly).toSorted()).toEqual(
        [...IME_ENTRY_FILES].toSorted(),
      );
    });

    it("flags a direct member read in any spelling and ignores destructuring, comments, and strings", () => {
      expect(readsIsComposingDirectly(tsx("function f(event) { if (event.nativeEvent.isComposing) return; }"))).toBe(
        true,
      );
      expect(readsIsComposingDirectly(tsx("const c = event?.isComposing;"))).toBe(true);
      expect(readsIsComposingDirectly(tsx('const c = event["isComposing"];'))).toBe(true);
      expect(readsIsComposingDirectly(ts("const { isComposing } = event;"))).toBe(false);
      expect(readsIsComposingDirectly(ts("// event.isComposing\nconst a = 1;"))).toBe(false);
      expect(readsIsComposingDirectly(ts('const a = "event.isComposing";'))).toBe(false);
      expect(readsIsComposingDirectly(ts("const a = isImeCommitKeyEvent(event);"))).toBe(false);
    });
  });

  describe("collapsed content is hidden and inert together", () => {
    it("pairs inert with aria-hidden on every production JSX element", () => {
      expect(productionScripts.flatMap(inertAriaHiddenMismatches)).toEqual([]);
    });

    it("sees the paired elements it guards", () => {
      const view = productionScripts.find((file) => file.path === "components/reader/feed-tree-view.tsx");
      const layout = productionScripts.find((file) => file.path === "components/app-layout.tsx");

      expect(
        view && jsxElementAttributes(view).some(({ names }) => names.has("inert") && names.has("aria-hidden")),
      ).toBe(true);
      expect(
        layout && jsxElementAttributes(layout).some(({ names }) => names.has("inert") && names.has("aria-hidden")),
      ).toBe(true);
    });

    it("flags inert without aria-hidden in attribute and spread form", () => {
      expect(inertAriaHiddenMismatches(tsx("const a = <div inert={closed ? true : undefined} />;"))).toHaveLength(1);
      expect(inertAriaHiddenMismatches(tsx("const a = <div {...(closed ? { inert: true } : {})} />;"))).toHaveLength(1);
      expect(
        inertAriaHiddenMismatches(tsx("const a = <div aria-hidden={closed} {...(closed ? { inert: true } : {})} />;")),
      ).toEqual([]);
      expect(
        inertAriaHiddenMismatches(tsx('const a = <div aria-hidden="true" inert={closed ? true : undefined} />;')),
      ).toEqual([]);
      expect(inertAriaHiddenMismatches(tsx('const a = <svg aria-hidden="true" />;'))).toEqual([]);
      expect(inertAriaHiddenMismatches(tsx('const a = <div aria-hidden={closed ? "true" : "false"} />;'))).toEqual([]);
    });
  });
});
