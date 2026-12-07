import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

type AstNode = { type: string } & Record<string, unknown>;
type ScriptLang = "ts" | "tsx";
type Violation = "overlay-class-outside-overlay-root" | "offset-class";

const srcRoot = join(process.cwd(), "src");
const APP_SHELL = join(srcRoot, "components", "app-shell.tsx");
const OVERLAY_ROOT_ATTRIBUTE = "data-browser-overlay-root";
const OVERLAY_CLASS = "desktop-overlay-titlebar";
const OFFSET_CLASS = "desktop-titlebar-offset";

function isAstNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

function childNodes(node: AstNode): AstNode[] {
  return Object.values(node).flatMap((value) => {
    if (Array.isArray(value)) {
      return value.filter(isAstNode);
    }
    return isAstNode(value) ? [value] : [];
  });
}

function openingAttributeNames(element: AstNode): string[] {
  const opening = element.openingElement;
  if (!isAstNode(opening) || !Array.isArray(opening.attributes)) {
    return [];
  }
  return opening.attributes.filter(isAstNode).flatMap((attribute) => {
    const name = attribute.name;
    return attribute.type === "JSXAttribute" && isAstNode(name) && typeof name.name === "string" ? [name.name] : [];
  });
}

function isOverlayRootElement(node: AstNode): boolean {
  return node.type === "JSXElement" && openingAttributeNames(node).includes(OVERLAY_ROOT_ATTRIBUTE);
}

const KNOWN_NAMED_REFERENCES: Readonly<Record<string, string>> = {
  nbsp: "\u00a0",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  hyphen: "-",
  dash: "-",
  Tab: "\t",
  NewLine: "\n",
};
const NUMERIC_REFERENCE = /&#(?:[xX]([0-9a-fA-F]+)|([0-9]+));/g;
const NAMED_REFERENCE = /&([A-Za-z][A-Za-z0-9]*);/g;

function fromCodePointOrEmpty(codePoint: number): string {
  return codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : "";
}

function decodeJsxAttributeString(raw: string): string[] {
  const numericDecoded = raw.replace(
    NUMERIC_REFERENCE,
    (_match, hex: string | undefined, decimal: string | undefined) =>
      fromCodePointOrEmpty(hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(decimal ?? "0", 10)),
  );
  const decodeNamed = (unknown: string) =>
    numericDecoded.replace(NAMED_REFERENCE, (match, name: string) => KNOWN_NAMED_REFERENCES[name] ?? unknown ?? match);
  return [decodeNamed(" "), decodeNamed("")];
}

function textsOf(node: AstNode, isJsxAttributeValue: boolean): string[] {
  if (node.type === "Literal" && typeof node.value === "string") {
    return isJsxAttributeValue ? decodeJsxAttributeString(node.value) : [node.value];
  }
  if (node.type === "TemplateElement" && isRecord(node.value) && typeof node.value.cooked === "string") {
    return [node.value.cooked];
  }
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function classTokens(text: string): string[] {
  return text.split(/[\s\u00a0]+/).filter((token) => token !== "");
}

function tokensOf(node: AstNode, isJsxAttributeValue: boolean): string[] {
  return textsOf(node, isJsxAttributeValue).flatMap(classTokens);
}

function collectViolations(node: AstNode, insideOverlayRoot: boolean, isJsxAttributeValue = false): Violation[] {
  const inside = insideOverlayRoot || isOverlayRootElement(node);
  const tokens = tokensOf(node, isJsxAttributeValue);
  const own: Violation[] = [];
  if (tokens.includes(OFFSET_CLASS)) {
    own.push("offset-class");
  }
  if (tokens.includes(OVERLAY_CLASS) && !inside) {
    own.push("overlay-class-outside-overlay-root");
  }
  const childIsAttributeValue = node.type === "JSXAttribute";
  return [...own, ...childNodes(node).flatMap((child) => collectViolations(child, inside, childIsAttributeValue))];
}

function countAllowedOverlayClass(node: AstNode, insideOverlayRoot: boolean, isJsxAttributeValue = false): number {
  const inside = insideOverlayRoot || isOverlayRootElement(node);
  const own = inside && tokensOf(node, isJsxAttributeValue).includes(OVERLAY_CLASS) ? 1 : 0;
  const childIsAttributeValue = node.type === "JSXAttribute";
  return (
    own +
    childNodes(node).reduce((sum, child) => sum + countAllowedOverlayClass(child, inside, childIsAttributeValue), 0)
  );
}

function programNodes(source: string, lang: ScriptLang): AstNode[] {
  return parseAst(source, { lang }).body.flatMap((node) => (isAstNode(node) ? [node] : []));
}

function violationsIn(source: string, lang: ScriptLang): Violation[] {
  return programNodes(source, lang).flatMap((node) => collectViolations(node, false));
}

function collectProductionSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : collectProductionSources(fullPath);
    }
    const isSource = /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name);
    return isSource ? [fullPath] : [];
  });
}

function productionViolations(): string[] {
  return collectProductionSources(srcRoot).flatMap((file) =>
    violationsIn(readFileSync(file, "utf8"), file.endsWith(".tsx") ? "tsx" : "ts").map(
      (violation) => `${relative(srcRoot, file).split("\\").join("/")}: ${violation}`,
    ),
  );
}

const OVERLAY_ROOT_SELF_CLOSING = `export const Shell = () => (
  <div className="relative">
    <div data-browser-overlay-root="" className={cn("absolute inset-0", on && "desktop-overlay-titlebar")} />
    <div className="min-h-0 flex-1"><AppLayout /></div>
  </div>
);`;

describe("desktop titlebar class boundary contract", () => {
  it("finds the overlay class inside the app shell overlay root element", () => {
    const count = programNodes(readFileSync(APP_SHELL, "utf8"), "tsx").reduce(
      (sum, node) => sum + countAllowedOverlayClass(node, false),
      0,
    );

    expect(count).toBeGreaterThan(0);
  });

  it("keeps the desktop titlebar classes off every element except the overlay root", () => {
    expect(productionViolations()).toEqual([]);
  });

  it.each([
    ["a self-closing overlay root", OVERLAY_ROOT_SELF_CLOSING],
    [
      "an overlay root with empty open and close tags",
      'export const A = () => <div data-browser-overlay-root="" className="desktop-overlay-titlebar"></div>;',
    ],
    [
      "a descendant of the overlay root",
      'export const A = () => <div data-browser-overlay-root><div className="desktop-overlay-titlebar" /></div>;',
    ],
    [
      "tokens in comments",
      'export const A = () => <div className="x">{/* desktop-overlay-titlebar desktop-titlebar-offset */}</div>; // desktop-titlebar-offset',
    ],
    [
      "the shell modifier and the custom property",
      'export const A = () => <div className={cn("desktop-overlay-titlebar-shell", "pt-[var(--desktop-titlebar-offset)]")} />;',
    ],
  ])("accepts %s", (_name, source) => {
    expect(violationsIn(source, "tsx")).toEqual([]);
  });

  it.each([
    [
      "the AppLayout wrapper next to the overlay root",
      'export const A = () => <div><div data-browser-overlay-root="" className="a" /><div className="min-h-0 desktop-overlay-titlebar"><AppLayout /></div></div>;',
      ["overlay-class-outside-overlay-root"],
    ],
    [
      "a wrapper after an overlay root closed by empty tags",
      'export const A = () => <div><div data-browser-overlay-root=""></div><div className={cn("min-h-0", on && "desktop-overlay-titlebar")}><AppLayout /></div></div>;',
      ["overlay-class-outside-overlay-root"],
    ],
    [
      "a pane root",
      'export const A = () => <section className="flex desktop-overlay-titlebar" />;',
      ["overlay-class-outside-overlay-root"],
    ],
    [
      "a template literal",
      "export const A = () => <div className={`pane desktop-overlay-titlebar`} />;",
      ["overlay-class-outside-overlay-root"],
    ],
    [
      "the offset class on a layout element",
      'export const A = () => <div className="flex desktop-titlebar-offset" />;',
      ["offset-class"],
    ],
    [
      "the offset class on the overlay root",
      'export const A = () => <div data-browser-overlay-root="" className="absolute desktop-titlebar-offset" />;',
      ["offset-class"],
    ],
    [
      "a numeric character reference for the separator",
      'export const A = () => <div className="flex-1&#32;desktop-titlebar-offset&#32;desktop-overlay-titlebar" />;',
      ["offset-class", "overlay-class-outside-overlay-root"],
    ],
    [
      "a hexadecimal character reference for the separator",
      'export const A = () => <div className="flex&#x20;desktop-titlebar-offset" />;',
      ["offset-class"],
    ],
    [
      "a character reference inside the class name",
      'export const A = () => <div className="desktop&#45;titlebar&#45;offset" />;',
      ["offset-class"],
    ],
    [
      "an unknown named reference next to the class name",
      'export const A = () => <div className="flex&unknownref;desktop-titlebar-offset" />;',
      ["offset-class"],
    ],
    ["the offset class in a constant", "export const OFFSET = 'desktop-titlebar-offset';", ["offset-class"]],
  ])("flags %s", (_name, source, expected) => {
    expect(violationsIn(source, "tsx")).toEqual(expected);
  });
});
