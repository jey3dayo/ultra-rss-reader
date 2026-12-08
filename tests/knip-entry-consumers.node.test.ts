import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();

type EntryRow = { entry: string; consumerCell: string };

function readRepoText(relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), "utf8");
}

function parseEntryRows(markdown: string): EntryRow[] {
  const lines = markdown.split("\n");
  const header = lines.findIndex((line) => /^\|\s*Entry\s*\|\s*Consumer\s*\|$/.test(line.trim()));
  if (header === -1) {
    return [];
  }
  const rows: EntryRow[] = [];
  for (const line of lines.slice(header + 2)) {
    const match = /^\|\s*`([^`]+)`\s*\|\s*(.+?)\s*\|$/.exec(line.trim());
    if (match === null) {
      break;
    }
    rows.push({ entry: match[1] ?? "", consumerCell: match[2] ?? "" });
  }
  return rows;
}

function readKnipEntries(): string[] {
  const manifest: unknown = JSON.parse(readRepoText("package.json"));
  const knip = isRecord(manifest) ? manifest.knip : undefined;
  const entries = isRecord(knip) ? knip.entry : undefined;
  return Array.isArray(entries) ? entries.filter((entry): entry is string => typeof entry === "string") : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function consumerFile(row: EntryRow): string | null {
  const match = /`([^`]+\.(?:toml|ts|mjs|yml))`/.exec(row.consumerCell);
  return match?.[1] ?? null;
}

function normalizeRepoPath(path: string): string {
  return posix.normalize(path.replaceAll("\\", "/")).replace(/^\.\//, "");
}

function referencesEntry(text: string, entry: string): boolean {
  const normalizedEntry = normalizeRepoPath(entry);
  const globIndex = normalizedEntry.indexOf("*");
  const prefix = globIndex === -1 ? null : normalizedEntry.slice(0, globIndex);
  return (text.match(/[^\s"'`(),;=[\]{}]+/g) ?? []).some((token) => {
    const normalizedToken = normalizeRepoPath(token);
    return prefix === null ? normalizedToken === normalizedEntry : normalizedToken.startsWith(prefix);
  });
}

function findRowProblems(rows: readonly EntryRow[], knipEntries: readonly string[]): string[] {
  const problems: string[] = [];
  for (const entry of knipEntries) {
    if (!rows.some((row) => normalizeRepoPath(row.entry) === normalizeRepoPath(entry))) {
      problems.push(`${entry} is a package.json knip.entry with no consumer row in quality-policy.md`);
    }
  }
  for (const row of rows) {
    if (!knipEntries.some((entry) => normalizeRepoPath(entry) === normalizeRepoPath(row.entry))) {
      problems.push(`${row.entry} has a consumer row but is not a package.json knip.entry`);
    }
    const file = consumerFile(row);
    if (file === null) {
      continue;
    }
    if (!existsSync(join(repoRoot, file))) {
      problems.push(`${row.entry} names consumer ${file}, which does not exist`);
    } else if (!referencesEntry(readRepoText(file), row.entry)) {
      problems.push(`${file} does not reference ${row.entry}`);
    }
  }
  return problems;
}

describe("Knip entry consumers", () => {
  const rows = parseEntryRows(readRepoText(".claude/rules/quality-policy.md"));
  const knipEntries = readKnipEntries();

  it("reads the consumer table and the declared entries", () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(knipEntries.length).toBeGreaterThan(0);
  });

  it("documents every package.json knip.entry with a real consumer", () => {
    expect(findRowProblems(rows, knipEntries)).toEqual([]);
  });

  it("reports an entry that has no consumer row", () => {
    expect(findRowProblems([], ["scripts/new-mise-only-script.ts"])).toEqual([
      "scripts/new-mise-only-script.ts is a package.json knip.entry with no consumer row in quality-policy.md",
    ]);
  });

  it("reports a consumer file that does not mention its entry", () => {
    const row = { entry: "scripts/not-run-by-lint.ts", consumerCell: "`mise/lint.toml`" };

    expect(findRowProblems([row], [row.entry])).toEqual([
      "mise/lint.toml does not reference scripts/not-run-by-lint.ts",
    ]);
  });

  it("reads a consumer reference written with a dot segment or a leading ./", () => {
    expect(referencesEntry('run = "node ./scripts/./check-shell.ts"', "scripts/check-shell.ts")).toBe(true);
    expect(referencesEntry("run = 'node ./scripts/check-shell.ts'", "./scripts/check-shell.ts")).toBe(true);
  });

  it("reads a glob entry through its directory prefix", () => {
    expect(referencesEntry('resolveRepoPath("./src/dev/prod-stubs/a.ts")', "src/dev/prod-stubs/*.ts")).toBe(true);
  });

  it("does not match a different script or a longer file name", () => {
    expect(referencesEntry("node ./scripts/check-shell.ts.bak", "scripts/check-shell.ts")).toBe(false);
    expect(referencesEntry("node ./scripts/other.ts", "scripts/check-shell.ts")).toBe(false);
    expect(referencesEntry("node ./xscripts/check-shell.ts", "scripts/check-shell.ts")).toBe(false);
  });

  it("reports a consumer file that does not exist", () => {
    const row = { entry: "scripts/x.ts", consumerCell: "`mise/missing.toml`" };

    expect(findRowProblems([row], [row.entry])).toEqual([
      "scripts/x.ts names consumer mise/missing.toml, which does not exist",
    ]);
  });

  it("reports a documented entry that package.json no longer declares", () => {
    expect(findRowProblems([{ entry: "scripts/x.ts", consumerCell: "dev runner" }], [])).toEqual([
      "scripts/x.ts has a consumer row but is not a package.json knip.entry",
    ]);
  });
});
