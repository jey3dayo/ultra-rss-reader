import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseComplexityClassificationRecordRows } from "../../../scripts/quality/react-doctor-classification.ts";
import { reactDoctorRecordAnchors } from "../../../scripts/quality/react-doctor-record-anchors.ts";

const REPO_ROOT = process.cwd();
const REFERENCE_PATTERN = /(docs\/react-doctor-[a-z0-9-]+\.md)#([A-Za-z0-9-]+)/g;
const LINE_POINTER_PATTERN = /docs\/react-doctor-[a-z0-9-]+\.md:\d+/;
const COMPLEXITY_RECORD = "docs/react-doctor-complexity-classification.md";

function collectSourceFiles(directory: string): string[] {
  return readdirSync(join(REPO_ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const relativePath = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      return collectSourceFiles(relativePath);
    }

    return /\.tsx?$/.test(entry.name) ? [relativePath] : [];
  });
}

type Reference = {
  source: string;
  record: string;
  anchor: string;
};

function collectReferences(): Reference[] {
  return collectSourceFiles("src").flatMap((source) => {
    const contents = readFileSync(join(REPO_ROOT, source), "utf8");

    return [...contents.matchAll(REFERENCE_PATTERN)].map(([, record, anchor]) => ({
      source,
      record: String(record),
      anchor: String(anchor),
    }));
  });
}

const recordTextCache = new Map<string, string>();

function readRecordText(record: string): string {
  const cached = recordTextCache.get(record);
  if (cached !== undefined) {
    return cached;
  }

  const text = readFileSync(join(REPO_ROOT, record), "utf8");
  recordTextCache.set(record, text);

  return text;
}

describe("React Doctor disable record references", () => {
  const references = collectReferences();

  it("finds the references the disable convention requires", () => {
    expect(references.length).toBeGreaterThan(0);
  });

  it("uses no record line-number pointers", () => {
    const filesWithLinePointers = collectSourceFiles("src").filter((source) =>
      LINE_POINTER_PATTERN.test(readFileSync(join(REPO_ROOT, source), "utf8")),
    );

    expect(filesWithLinePointers).toEqual([]);
  });

  it.each(references)("$source points at its entry $record#$anchor", ({ source, record, anchor }) => {
    if (record === COMPLEXITY_RECORD) {
      const rows = parseComplexityClassificationRecordRows(readRecordText(record)).filter(
        (row) => row.functionName === anchor && row.normalizedFilePath === source,
      );

      expect(rows, `${record} has no unique row for ${anchor} in ${source}`).toHaveLength(1);

      return;
    }

    const heading = reactDoctorRecordAnchors[record]?.[anchor];
    expect(heading, `${record}#${anchor} is not a registered anchor`).toBeDefined();

    const matches = readRecordText(record)
      .split("\n")
      .filter((line) => line.trimEnd() === heading);
    expect(matches, `${record} has no unique heading for #${anchor}`).toHaveLength(1);
  });

  it("registers only anchors that a source file cites", () => {
    const cited = new Set(references.map(({ record, anchor }) => `${record}#${anchor}`));
    const registered = Object.entries(reactDoctorRecordAnchors).flatMap(([record, anchors]) =>
      Object.keys(anchors).map((anchor) => `${record}#${anchor}`),
    );

    expect(registered.filter((key) => !cited.has(key))).toEqual([]);
  });
});

const INLINE_DISABLE_PATTERN = /\/\/\s*react-doctor-disable/;

function readTriageRulePaths(): string[] {
  const rule = readFileSync(join(REPO_ROOT, ".claude/rules/react-doctor-triage.md"), "utf8");
  const frontmatter = rule.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";

  return [...frontmatter.matchAll(/^\s+- "([^"]+)"$/gm)].map(([, path]) => String(path));
}

describe("React Doctor triage rule load scope", () => {
  // The rule is path-scoped, so a file whose inline record points into it must be one of its
  // paths; otherwise editing that file never loads the decision the record depends on.
  it("lists every source file that carries an inline react-doctor-disable record", () => {
    const rulePaths = new Set(readTriageRulePaths());
    const filesWithInlineRecords = collectSourceFiles("src").filter((source) =>
      INLINE_DISABLE_PATTERN.test(readFileSync(join(REPO_ROOT, source), "utf8")),
    );

    expect(filesWithInlineRecords.length).toBeGreaterThan(0);
    expect(filesWithInlineRecords.filter((source) => !rulePaths.has(source))).toEqual([]);
  });
});
