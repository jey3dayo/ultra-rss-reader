import {
  isTestSourceFile,
  langOfFile,
  listSourceFiles,
  readRepoSource,
  type ScriptLang,
  walkAst,
} from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const DISABLE_MARKER = "react-doctor-disable";
const DISABLE_LINE_PATTERN = /^\s*\/\/ react-doctor-disable-next-line (\S+) -- (.+)$/;
const RECORD_REFERENCE_PATTERN =
  /(?:docs\/react-doctor-[a-z0-9-]+\.md#\S+|\.claude\/rules\/(?:react-doctor-triage|quality-policy)\.md)/;

const unreferencedDisables = [
  { source: "src/stores/preferences-store.ts", ruleId: "react-doctor/no-document-start-view-transition" },
  { source: "src/components/reader/article-list-item.tsx", ruleId: "react-doctor/prefer-tag-over-role" },
  { source: "src/components/reader/article-content-view.tsx", ruleId: "react/no-danger" },
] as const;

type DisableLine = { lineNumber: number; text: string };

function collectLiteralRanges(contents: string, lang: ScriptLang): [number, number][] {
  const ranges: [number, number][] = [];
  walkAst(parseAst(contents, { lang }), (node) => {
    const isLiteralNode = node.type === "Literal" || node.type === "TemplateLiteral" || node.type === "JSXText";
    if (isLiteralNode && typeof node.start === "number" && typeof node.end === "number") {
      ranges.push([node.start, node.end]);
    }
  });
  return ranges;
}

function findDisableLines(contents: string, lang: ScriptLang): DisableLine[] {
  const ranges = collectLiteralRanges(contents, lang);
  const lines = new Map<number, string>();
  for (
    let offset = contents.indexOf(DISABLE_MARKER);
    offset !== -1;
    offset = contents.indexOf(DISABLE_MARKER, offset + 1)
  ) {
    if (ranges.some(([start, end]) => offset >= start && offset < end)) {
      continue;
    }
    const lineStart = contents.lastIndexOf("\n", offset) + 1;
    const lineEnd = contents.indexOf("\n", offset);
    const text = contents.slice(lineStart, lineEnd === -1 ? contents.length : lineEnd).replace(/\r$/, "");
    const lineNumber = contents.slice(0, lineStart).split("\n").length;
    lines.set(lineNumber, text);
  }
  return [...lines].map(([lineNumber, text]) => ({ lineNumber, text }));
}

function findLineProblem(source: string, line: string): string | null {
  const match = DISABLE_LINE_PATTERN.exec(line);
  if (match === null) {
    return "is not a `// react-doctor-disable-next-line <rule id> -- <reason>` comment";
  }
  const ruleId = match[1] ?? "";
  const reason = match[2] ?? "";
  if (unreferencedDisables.some((known) => known.source === source && known.ruleId === ruleId)) {
    return null;
  }
  if (!RECORD_REFERENCE_PATTERN.test(reason)) {
    return "reason must reference a classification record";
  }
  return null;
}

function collectProblems(source: string, contents: string, lang: ScriptLang = "ts"): string[] {
  return findDisableLines(contents, lang).flatMap(({ lineNumber, text }) => {
    const problem = findLineProblem(source, text);
    return problem === null ? [] : [`${source}:${lineNumber} ${problem}`];
  });
}

describe("React Doctor inline disable format", () => {
  const sources = listSourceFiles(repoRoot, ["src"], [".ts", ".tsx"]).filter((path) => !isTestSourceFile(path));
  const disableLinesBySource = new Map(
    sources.map((source) => [source, findDisableLines(readRepoSource(repoRoot, source), langOfFile(source))]),
  );

  it("finds the inline disables the convention governs", () => {
    expect([...disableLinesBySource.values()].flat().length).toBeGreaterThan(0);
  });

  it("writes every inline disable in the documented format", () => {
    expect(
      sources.flatMap((source) => collectProblems(source, readRepoSource(repoRoot, source), langOfFile(source))),
    ).toEqual([]);
  });

  it("keeps the unreferenced exceptions on comments that still exist", () => {
    const stale = unreferencedDisables.filter(
      ({ source, ruleId }) =>
        !(disableLinesBySource.get(source) ?? []).some(({ text }) => DISABLE_LINE_PATTERN.exec(text)?.[1] === ruleId),
    );

    expect(stale).toEqual([]);
  });

  it("rejects a disable-line form that is not next-line", () => {
    expect(
      collectProblems(
        "src/a.ts",
        "// react-doctor-disable-line react/no-danger -- accepted risk (x), docs/react-doctor-a.md#b",
      ),
    ).toHaveLength(1);
  });

  it("rejects a block comment disable", () => {
    expect(
      collectProblems(
        "src/a.ts",
        "/* react-doctor-disable-next-line react/no-danger -- accepted risk (x), docs/react-doctor-a.md#b */",
      ),
    ).toHaveLength(1);
  });

  it("rejects a disable without a record reference", () => {
    expect(
      collectProblems("src/a.ts", "// react-doctor-disable-next-line react/no-danger -- accepted risk (x), because"),
    ).toHaveLength(1);
  });

  it("rejects a disable that trails code on the same line", () => {
    expect(
      collectProblems(
        "src/a.ts",
        "run(); // react-doctor-disable-next-line react/no-danger -- accepted risk (x), docs/react-doctor-a.md#b",
      ),
    ).toHaveLength(1);
  });

  it("accepts a referenced accepted-risk disable", () => {
    expect(
      collectProblems(
        "src/a.ts",
        '// react-doctor-disable-next-line react/no-danger -- accepted risk (x), .claude/rules/react-doctor-triage.md "Section"',
      ),
    ).toEqual([]);
  });

  it("accepts a referenced disable in a file with CRLF line endings", () => {
    const comment = "// react-doctor-disable-next-line react/no-danger -- accepted risk (x), docs/react-doctor-a.md#b";

    expect(collectProblems("src/a.ts", `const a = 1;\r\n${comment}\r\nconst b = 2;\r\n`)).toEqual([]);
  });

  it("reports the line number of a bad disable in a CRLF file", () => {
    const comment = "// react-doctor-disable-next-line react/no-danger -- accepted risk (x), because";

    expect(collectProblems("src/a.ts", `const a = 1;\r\n${comment}\r\n`)).toEqual([
      "src/a.ts:2 reason must reference a classification record",
    ]);
  });

  it("ignores the marker inside a string literal", () => {
    expect(collectProblems("src/a.ts", 'const marker = "react-doctor-disable-next-line";')).toEqual([]);
  });

  it("ignores the marker inside a template literal", () => {
    expect(collectProblems("src/a.tsx", "const marker = `// react-doctor-disable-next-line rule`;", "tsx")).toEqual([]);
  });

  it("ignores the marker inside JSX text", () => {
    expect(collectProblems("src/a.tsx", "const view = <p>react-doctor-disable-next-line</p>;", "tsx")).toEqual([]);
  });
});
