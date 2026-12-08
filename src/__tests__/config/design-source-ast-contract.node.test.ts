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
const classed = (value: string) => tsx(`const view = <div className={${JSON.stringify(value)}} />;`);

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

const CLASS_BUILDER_CALLEES = new Set(["cva", "cn", "clsx", "twMerge", "twJoin", "tv", "classNames"]);
const CLASS_ATTRIBUTES = new Set(["className", "class"]);
const CLASS_NAME_PATTERN = /class|styles?$/i;

function nameField(node: AstRecord | null): string {
  return node === null ? "" : (stringField(node, "name") ?? stringField(node, "value") ?? "");
}

function calleeName(call: AstRecord): string {
  const callee = recordField(call, "callee");
  if (callee === null) {
    return "";
  }
  return callee.type === "MemberExpression" ? nameField(recordField(callee, "property")) : nameField(callee);
}

function isClassContext(ancestors: AstRecord[]): boolean {
  return ancestors.some((ancestor) => {
    switch (ancestor.type) {
      case "JSXAttribute":
        return CLASS_ATTRIBUTES.has(nameField(recordField(ancestor, "name")));
      case "CallExpression":
        return CLASS_BUILDER_CALLEES.has(calleeName(ancestor));
      case "VariableDeclarator":
      case "FunctionDeclaration":
        return CLASS_NAME_PATTERN.test(nameField(recordField(ancestor, "id")));
      case "Property":
        return CLASS_NAME_PATTERN.test(nameField(recordField(ancestor, "key")));
      default:
        return false;
    }
  });
}

function classLiterals(file: SourceFile): string[] {
  const literals: string[] = [];
  walkAst(parse(file), (node, ancestors) => {
    const text =
      node.type === "Literal"
        ? stringField(node, "value")
        : node.type === "TemplateElement"
          ? stringField(recordField(node, "value") ?? {}, "cooked")
          : null;
    if (text !== null && isClassContext(ancestors)) {
      literals.push(text);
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
  return classLiterals(file)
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

const FOCUS_VARIANT =
  /^(?:(?:group|peer)-)?(?:focus(?:-visible|-within)?|has-\[:focus(?:-visible|-within)?\])(?:\/[\w-]+)?$/;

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
      variants.some((variant) => FOCUS_VARIANT.test(variant)) && PRIMARY_FOCUS_UTILITY.test(utility),
  );
}

function hasRawPaletteOrColorLiteral(file: SourceFile): boolean {
  return classTokens(file).some(
    ({ utility }) => RAW_PALETTE_UTILITY.test(utility) || COLOR_LITERAL_UTILITY.test(utility),
  );
}

const KEY_EVENT_RECEIVER_NAMES = new Set(["e", "ev", "evt", "event", "keyEvent", "keyboardEvent", "nativeEvent"]);
const TRANSPARENT_WRAPPERS = new Set([
  "TSNonNullExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "ParenthesizedExpression",
]);

function isKeyEventReceiver(node: AstRecord | null): boolean {
  if (node === null) {
    return false;
  }
  if (TRANSPARENT_WRAPPERS.has(String(node.type))) {
    return isKeyEventReceiver(recordField(node, "expression"));
  }
  if (node.type === "Identifier") {
    return KEY_EVENT_RECEIVER_NAMES.has(nameField(node));
  }
  return node.type === "MemberExpression" && nameField(recordField(node, "property")) === "nativeEvent";
}

function keyEventMemberReads(file: SourceFile, propertyName: string): number {
  let reads = 0;
  walkAst(parse(file), (node) => {
    if (node.type !== "MemberExpression") {
      return;
    }
    const property = recordField(node, "property");
    if (property === null || nameField(property) !== propertyName) {
      return;
    }
    if (isKeyEventReceiver(recordField(node, "object"))) {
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
  return keyEventMemberReads(file, "isComposing") > 0;
}

function isInertOffValue(node: AstRecord | null): boolean {
  if (node === null) {
    return false;
  }
  return (node.type === "Literal" && node.value === false) || (node.type === "Identifier" && node.name === "undefined");
}

function objectKeys(node: AstRecord | null): string[] {
  if (node === null) {
    return [];
  }
  switch (node.type) {
    case "ObjectExpression":
      return listField(node, "properties").flatMap((property) => {
        const key = recordField(property, "key");
        if (key === null || (nameField(key) === "inert" && isInertOffValue(recordField(property, "value")))) {
          return [];
        }
        return [nameField(key)];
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
      const value = recordField(attribute, "value");
      const expression = value === null ? null : recordField(value, "expression");
      if (name === "inert" && isInertOffValue(expression)) {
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
      expect(hasHandPickedTextForegroundOpacity(classed("text-foreground/60"))).toBe(true);
      expect(hasHandPickedTextForegroundOpacity(classed("p-2 hover:text-foreground/[0.6]"))).toBe(true);
      expect(
        hasHandPickedTextForegroundOpacity(tsx("const v = <div className={`p-2 dark:!text-foreground/70`} />;")),
      ).toBe(true);
      expect(hasHandPickedTextForegroundOpacity(classed("text-foreground text-foreground-soft"))).toBe(false);
      expect(hasHandPickedTextForegroundOpacity(classed("text-sidebar-foreground/54"))).toBe(false);
      expect(hasHandPickedTextForegroundOpacity(tsx("// text-foreground/60\nconst c = 1;"))).toBe(false);
    });
  });

  describe("the primary color is not a focus color", () => {
    it("has no ring, outline, or border primary utility behind a focus variant", () => {
      expect(pathsWhere(productionScripts, hasPrimaryFocusColor)).toEqual([]);
    });

    it("flags primary behind any focus variant and ignores non-focus primary", () => {
      expect(hasPrimaryFocusColor(classed("focus-visible:ring-primary"))).toBe(true);
      expect(hasPrimaryFocusColor(classed("dark:focus:border-primary/50"))).toBe(true);
      expect(hasPrimaryFocusColor(classed("has-[:focus-visible]:ring-primary"))).toBe(true);
      expect(hasPrimaryFocusColor(classed("focus-visible:outline-primary"))).toBe(true);
      expect(hasPrimaryFocusColor(classed("focus-visible:ring-focus-ring"))).toBe(false);
      expect(hasPrimaryFocusColor(classed("border-primary data-[checked]:border-primary"))).toBe(false);
      expect(hasPrimaryFocusColor(classed("focus-visible:bg-primary"))).toBe(false);
      expect(hasPrimaryFocusColor(classed("group-focus-visible:ring-primary"))).toBe(true);
      expect(hasPrimaryFocusColor(classed("focus-within:border-primary"))).toBe(true);
    });

    it("does not treat a non-focus variant that merely mentions focus as a focus variant", () => {
      expect(hasPrimaryFocusColor(classed("data-[focus-mode=compact]:border-primary"))).toBe(false);
      expect(hasPrimaryFocusColor(classed("data-[focus-visible=true]:ring-primary"))).toBe(false);
      expect(hasPrimaryFocusColor(classed("[&[data-focus]]:ring-primary"))).toBe(false);
      expect(hasPrimaryFocusColor(classed("unfocused:ring-primary"))).toBe(false);
    });
  });

  describe("class checks read only class contexts", () => {
    it("ignores display text and unrelated string literals", () => {
      const text = tsx('const a = <p>{"Class name example: bg-red-500 text-foreground/60 focus:ring-primary"}</p>;');
      const message = ts('const message = "bg-gray-600 text-foreground/60 focus-visible:ring-primary";');

      for (const file of [text, message]) {
        expect(hasRawPaletteOrColorLiteral(file)).toBe(false);
        expect(hasHandPickedTextForegroundOpacity(file)).toBe(false);
        expect(hasPrimaryFocusColor(file)).toBe(false);
      }
    });

    it("reads className and class attributes, class builder calls, and class-named bindings", () => {
      expect(hasRawPaletteOrColorLiteral(tsx('const a = <div className={cn("a", on && "bg-gray-600")} />;'))).toBe(
        true,
      );
      expect(hasRawPaletteOrColorLiteral(tsx('const a = <div class="bg-gray-600" />;'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(ts('const v = cva("bg-gray-600");'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(ts('const v = clsx(["bg-gray-600"]);'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(ts('const ROW_CLASS_NAME = "bg-gray-600";'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(ts('const o = { className: "bg-gray-600" };'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(ts('const toneClassNames = { warning: "bg-gray-600" };'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(ts('const menuStyles = { item: "bg-gray-600" };'))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(ts('function presetClass() { return "bg-gray-600"; }'))).toBe(true);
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

    it("flags palette steps and color literals in class strings", () => {
      expect(hasRawPaletteOrColorLiteral(classed("bg-gray-600 p-2"))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(classed("hover:text-red-500/60"))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(classed("bg-[#0062BE]"))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(classed("border-[rgb(20_20_20)]"))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(tsx("const v = <div className={`ring-[oklch(0.7_0.1_200)]`} />;"))).toBe(true);
      expect(hasRawPaletteOrColorLiteral(classed("bg-surface-1 text-foreground border-border"))).toBe(false);
      expect(hasRawPaletteOrColorLiteral(classed("bg-[var(--sidebar-hover-surface)]"))).toBe(false);
      expect(hasRawPaletteOrColorLiteral(classed("shadow-elevation-1 text-[length:12px]"))).toBe(false);
      expect(hasRawPaletteOrColorLiteral(classed("shadow-[inset_0_1px_0_var(--x)]"))).toBe(false);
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
      expect(readsIsComposingDirectly(ts("const c = (event as KeyboardEvent).isComposing;"))).toBe(true);
      expect(readsIsComposingDirectly(ts("const c = event!.isComposing;"))).toBe(true);
      expect(readsIsComposingDirectly(ts("const c = e.nativeEvent.isComposing;"))).toBe(true);
      expect(readsIsComposingDirectly(ts("const c = draft.isComposing;"))).toBe(false);
      expect(readsIsComposingDirectly(ts("const c = state.composition.isComposing;"))).toBe(false);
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

    it("does not treat an inert switched off by a literal as hidden content", () => {
      expect(inertAriaHiddenMismatches(tsx("const a = <div inert={false} />;"))).toEqual([]);
      expect(inertAriaHiddenMismatches(tsx("const a = <div inert={undefined} />;"))).toEqual([]);
      expect(inertAriaHiddenMismatches(tsx("const a = <div {...{ inert: false }} />;"))).toEqual([]);
      expect(inertAriaHiddenMismatches(tsx("const a = <div {...(closed ? { inert: false } : {})} />;"))).toEqual([]);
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
      expect(inertAriaHiddenMismatches(tsx("const a = <div inert />;"))).toHaveLength(1);
      expect(inertAriaHiddenMismatches(tsx("const a = <div inert={true} />;"))).toHaveLength(1);
      expect(inertAriaHiddenMismatches(tsx('const a = <svg aria-hidden="true" />;'))).toEqual([]);
      expect(inertAriaHiddenMismatches(tsx('const a = <div aria-hidden={closed ? "true" : "false"} />;'))).toEqual([]);
    });
  });
});
