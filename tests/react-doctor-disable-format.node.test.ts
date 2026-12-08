import { readFileSync } from "node:fs";
import { isTestSourceFile, listSourceFiles, readRepoSource } from "@tests/helpers/ts-source-scan";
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

function collectProblems(source: string, contents: string): string[] {
  return contents.split("\n").flatMap((line, index) => {
    if (!line.includes(DISABLE_MARKER)) {
      return [];
    }
    const problem = findLineProblem(source, line);
    return problem === null ? [] : [`${source}:${index + 1} ${problem}`];
  });
}

describe("React Doctor inline disable format", () => {
  const sources = listSourceFiles(repoRoot, ["src"], [".ts", ".tsx"]).filter((path) => !isTestSourceFile(path));
  const disableCount = sources.reduce(
    (total, source) =>
      total +
      readRepoSource(repoRoot, source)
        .split("\n")
        .filter((line) => line.includes(DISABLE_MARKER)).length,
    0,
  );

  it("finds the inline disables the convention governs", () => {
    expect(disableCount).toBeGreaterThan(0);
  });

  it("writes every inline disable in the documented format", () => {
    expect(sources.flatMap((source) => collectProblems(source, readRepoSource(repoRoot, source)))).toEqual([]);
  });

  it("keeps the unreferenced exceptions on comments that still exist", () => {
    const stale = unreferencedDisables.filter(
      ({ source, ruleId }) =>
        !readFileSync(`${repoRoot}/${source}`, "utf8")
          .split("\n")
          .some((line) => DISABLE_LINE_PATTERN.exec(line)?.[1] === ruleId),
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

  it("accepts a referenced accepted-risk disable", () => {
    expect(
      collectProblems(
        "src/a.ts",
        '// react-doctor-disable-next-line react/no-danger -- accepted risk (x), .claude/rules/react-doctor-triage.md "Section"',
      ),
    ).toEqual([]);
  });
});
