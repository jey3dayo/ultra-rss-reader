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

const repoRoot = process.cwd();
const HTML_SINK_COMPONENT = "src/components/reader/article-content-view.tsx";
const BRAND_MODULE = "src/lib/content/html.ts";
const SANITIZED_BRAND = "SanitizedArticleHtml";
const STRING_MINT = "fromSanitizedArticleHtml";
const SANITIZED_FIELD = "content_sanitized";
const HTML_ASSIGNMENT_PROPERTIES = new Set(["innerHTML", "outerHTML"]);
const HTML_WRITE_METHODS = new Set(["insertAdjacentHTML", "write", "writeln"]);

type Finding = { kind: string; offset: number };

function nameOf(node: AstRecord | null): string | null {
  return node === null ? null : stringField(node, "name");
}

function memberPropertyName(node: AstRecord | null): string | null {
  return node !== null && node.type === "MemberExpression" ? nameOf(recordField(node, "property")) : null;
}

function isBrandAssertion(node: AstRecord): boolean {
  const annotation = recordField(node, "typeAnnotation");
  return (
    annotation !== null &&
    annotation.type === "TSTypeReference" &&
    nameOf(recordField(annotation, "typeName")) === SANITIZED_BRAND
  );
}

function firstArgument(node: AstRecord): AstRecord | null {
  const [argument] = Array.isArray(node.arguments) ? node.arguments : [];
  return typeof argument === "object" && argument !== null && !Array.isArray(argument) ? argument : null;
}

function offsetOf(node: AstRecord): number {
  return typeof node.start === "number" ? node.start : 0;
}

function collectFindings(source: string, lang: "ts" | "tsx"): Finding[] {
  const findings: Finding[] = [];
  walkAst(parseAst(source, { lang }), (node) => {
    const record = (kind: string) => findings.push({ kind, offset: offsetOf(node) });
    if (node.type === "JSXAttribute" && nameOf(recordField(node, "name")) === "dangerouslySetInnerHTML") {
      record("dangerouslySetInnerHTML");
    } else if (
      node.type === "AssignmentExpression" &&
      HTML_ASSIGNMENT_PROPERTIES.has(memberPropertyName(recordField(node, "left")) ?? "")
    ) {
      record("html property assignment");
    } else if (
      node.type === "CallExpression" &&
      HTML_WRITE_METHODS.has(memberPropertyName(recordField(node, "callee")) ?? "")
    ) {
      record("html write call");
    } else if (node.type === "TSAsExpression" && isBrandAssertion(node)) {
      record("brand assertion");
    } else if (node.type === "CallExpression" && nameOf(recordField(node, "callee")) === STRING_MINT) {
      if (memberPropertyName(firstArgument(node)) !== SANITIZED_FIELD) {
        record("brand minted from a value other than content_sanitized");
      }
    }
  });
  return findings;
}

function allowedKindsFor(path: string): ReadonlySet<string> {
  if (path === HTML_SINK_COMPONENT) {
    return new Set(["dangerouslySetInnerHTML"]);
  }
  if (path === BRAND_MODULE) {
    return new Set(["brand assertion"]);
  }
  return new Set();
}

describe("article HTML sink", () => {
  const sources = listSourceFiles(repoRoot, ["src"], [".ts", ".tsx"]).filter(
    (path) => !isTestSourceFile(path) && !path.includes(".stories."),
  );
  const findingsByPath = new Map(
    sources.map((path) => [path, collectFindings(readRepoSource(repoRoot, path), langOfFile(path))]),
  );

  it("renders raw HTML only in the sanitized article component", () => {
    const stray = [...findingsByPath].flatMap(([path, findings]) =>
      findings.filter(({ kind }) => !allowedKindsFor(path).has(kind)).map(({ kind }) => `${path}: ${kind}`),
    );

    expect(stray).toEqual([]);
  });

  it("finds the sink and the brand assertion it relies on", () => {
    expect(findingsByPath.get(HTML_SINK_COMPONENT)?.map(({ kind }) => kind)).toContain("dangerouslySetInnerHTML");
    expect(findingsByPath.get(BRAND_MODULE)?.map(({ kind }) => kind)).toContain("brand assertion");
  });

  it("reports a raw HTML attribute", () => {
    expect(collectFindings("const a = <div dangerouslySetInnerHTML={{ __html: x }} />;", "tsx")).toHaveLength(1);
  });

  it("reports an innerHTML assignment", () => {
    expect(collectFindings("node.innerHTML = value;", "ts")).toHaveLength(1);
  });

  it("reports insertAdjacentHTML and document.write", () => {
    expect(collectFindings('node.insertAdjacentHTML("beforeend", a); document.write(a);', "ts")).toHaveLength(2);
  });

  it("reports a brand assertion", () => {
    expect(collectFindings("const html = value as SanitizedArticleHtml;", "ts")).toHaveLength(1);
  });

  it("reports minting from a value other than content_sanitized", () => {
    expect(collectFindings("fromSanitizedArticleHtml(article.summary);", "ts")).toHaveLength(1);
    expect(collectFindings("fromSanitizedArticleHtml(rawHtml);", "ts")).toHaveLength(1);
  });

  it("accepts minting from content_sanitized and innerHTML reads", () => {
    expect(
      collectFindings("fromSanitizedArticleHtml(article.content_sanitized); const html = node.innerHTML;", "ts"),
    ).toEqual([]);
  });
});
