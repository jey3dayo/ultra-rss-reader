import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseComplexityClassificationRecordRows } from "../../../scripts/quality/react-doctor-classification.ts";
import { reactDoctorRecordAnchors } from "../../../scripts/quality/react-doctor-record-anchors.ts";

const REPO_ROOT = process.cwd();
const DISABLE_LINE_PATTERN = /react-doctor-disable/;
const REFERENCE_PATTERN = /(docs\/react-doctor-[a-z0-9-]+\.md)(?:#([^\s（]*))?/g;
const ANCHOR_SHAPE = /^[A-Za-z0-9_$-]+$/;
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

function extractReferences(source: string, contents: string): Reference[] {
  return contents
    .split("\n")
    .filter((line) => DISABLE_LINE_PATTERN.test(line))
    .flatMap((line) =>
      [...line.matchAll(REFERENCE_PATTERN)].map(([, record, anchor]) => ({
        source,
        record: String(record),
        anchor: anchor ?? "",
      })),
    );
}

function collectReferences(): Reference[] {
  return collectSourceFiles("src").flatMap((source) =>
    extractReferences(source, readFileSync(join(REPO_ROOT, source), "utf8")),
  );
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

function findAnchorProblem({ source, record, anchor }: Reference): string | undefined {
  if (!ANCHOR_SHAPE.test(anchor)) {
    return `${record}#${anchor} is not a well-formed anchor token`;
  }

  if (record === COMPLEXITY_RECORD) {
    const rows = parseComplexityClassificationRecordRows(readRecordText(record)).filter(
      (row) => row.functionName === anchor && row.normalizedFilePath === source,
    );

    return rows.length === 1 ? undefined : `${record} has no unique row for ${anchor} in ${source}`;
  }

  const heading = reactDoctorRecordAnchors[record]?.[anchor];
  if (heading === undefined) {
    return `${record}#${anchor} is not a registered anchor`;
  }

  const matches = readRecordText(record)
    .split("\n")
    .filter((line) => line.trimEnd() === heading);

  return matches.length === 1 ? undefined : `${record} has no unique heading for #${anchor}`;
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

  it.each(references)("$source points at its entry $record#$anchor", (reference) => {
    expect(findAnchorProblem(reference)).toBeUndefined();
  });

  it("reads the whole anchor token, so a broken suffix is not cut off", () => {
    const [reference] = extractReferences(
      "src/components/settings/add-account/account-config-form.tsx",
      `// react-doctor-disable-next-line x -- accepted-risk, ${COMPLEXITY_RECORD}#AccountConfigForm_typo`,
    );

    expect(reference?.anchor).toBe("AccountConfigForm_typo");
  });

  it.each([
    { label: "an empty anchor", suffix: "#" },
    { label: "no anchor", suffix: "" },
  ])("extracts a reference with $label so it fails instead of dropping out", ({ suffix }) => {
    const references = extractReferences(
      "src/components/settings/add-account/account-config-form.tsx",
      `// react-doctor-disable-next-line x -- accepted-risk, ${COMPLEXITY_RECORD}${suffix}`,
    );

    expect(references.map(({ anchor }) => anchor)).toEqual([""]);
    expect(references.map(findAnchorProblem)).not.toEqual([undefined]);
  });

  it("checks only the reference on a disable line", () => {
    expect(extractReferences("src/x.ts", `const note = "${COMPLEXITY_RECORD}#Name";`)).toEqual([]);
  });

  it.each([
    {
      source: "src/components/settings/add-account/account-config-form.tsx",
      record: COMPLEXITY_RECORD,
      anchor: "AccountConfigForm_typo",
    },
    {
      source: "src/components/settings/add-account/account-config-form.tsx",
      record: COMPLEXITY_RECORD,
      anchor: "AccountConfigForm.",
    },
    {
      source: "src/components/reader/hooks/sidebar/use-sidebar-feed-drag-state.ts",
      record: "docs/react-doctor-warning-classification-300.md",
      anchor: "external-store-convergence-effect_typo",
    },
    {
      source: "src/components/reader/hooks/sidebar/use-sidebar-feed-drag-state.ts",
      record: "docs/react-doctor-warning-classification-300.md",
      anchor: "external-store-convergence-effect)",
    },
  ])("rejects the broken reference $record#$anchor", (reference) => {
    expect(findAnchorProblem(reference)).toBeDefined();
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
