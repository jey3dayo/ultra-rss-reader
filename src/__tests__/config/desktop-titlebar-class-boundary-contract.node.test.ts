import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseAst } from "vite";
import { describe, expect, it } from "vite-plus/test";

type AstNode = { type: string } & Record<string, unknown>;
type ScriptLang = "ts" | "tsx";
type Violation = "overlay-class-outside-overlay-root" | "offset-class";

const srcRoot = join(process.cwd(), "src");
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

const NUMERIC_REFERENCE = /&#(?:[xX]([0-9a-fA-F]+)|([0-9]+));/g;

function fromCodePointOrEmpty(codePoint: number): string {
  return codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : "";
}

function decodeNumericReferences(raw: string): string {
  return raw.replace(NUMERIC_REFERENCE, (_match, hex: string | undefined, decimal: string | undefined) =>
    fromCodePointOrEmpty(hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(decimal ?? "0", 10)),
  );
}

function textsOf(node: AstNode, isJsxAttributeValue: boolean): string[] {
  if (node.type === "Literal" && typeof node.value === "string") {
    return [isJsxAttributeValue ? decodeNumericReferences(node.value) : node.value];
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
  return text.split(/[ \t\n\f\r]+/).filter((token) => token !== "");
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

describe("desktop titlebar class boundary contract", () => {
  it("keeps the desktop titlebar classes off every element except the overlay root", () => {
    expect(productionViolations()).toEqual([]);
  });
});
