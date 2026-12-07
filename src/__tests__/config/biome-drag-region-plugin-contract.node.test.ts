import { type SpawnSyncReturns, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const biomeBin = join(repoRoot, "node_modules/@biomejs/biome/bin/biome");

type PluginCase = { name: string; markup: string; flagged: boolean };

const CASES: readonly PluginCase[] = [
  { name: "button", markup: '<button type="button" data-tauri-drag-region />', flagged: true },
  { name: "input", markup: "<input data-tauri-drag-region />", flagged: true },
  { name: "anchor", markup: '<a href="/x" data-tauri-drag-region />', flagged: true },
  { name: "component", markup: "<SearchField data-tauri-drag-region />", flagged: true },
  { name: "member-component", markup: "<Menu.Trigger data-tauri-drag-region />", flagged: true },
  { name: "role-attribute", markup: '<div data-tauri-drag-region role="button" />', flagged: true },
  { name: "click-handler", markup: "<div data-tauri-drag-region onClick={() => 1} />", flagged: true },
  { name: "content-editable-string", markup: '<div data-tauri-drag-region contentEditable="true" />', flagged: true },
  { name: "content-editable-boolean", markup: "<div data-tauri-drag-region contentEditable />", flagged: true },
  { name: "titlebar-interactive", markup: "<div data-tauri-drag-region data-titlebar-interactive />", flagged: true },
  { name: "with-children", markup: "<div data-tauri-drag-region><span>label</span></div>", flagged: true },
  { name: "with-text", markup: "<div data-tauri-drag-region>label</div>", flagged: true },
  { name: "valued-with-children", markup: "<div data-tauri-drag-region={true}><b /></div>", flagged: true },
  { name: "spread-literal-on-div", markup: '<div {...{ "data-tauri-drag-region": true }} />', flagged: true },
  {
    name: "spread-literal-on-button",
    markup: '<button type="button" {...{ "data-tauri-drag-region": true }} />',
    flagged: true,
  },
  {
    name: "passive-div",
    markup: '<div data-tauri-drag-region aria-hidden="true" className="h-full" />',
    flagged: false,
  },
  { name: "valued-passive-div", markup: '<div data-tauri-drag-region={true} className="h-full" />', flagged: false },
  { name: "empty-open-close-tags", markup: "<div data-tauri-drag-region></div>", flagged: false },
  { name: "whitespace-only-children", markup: "<div data-tauri-drag-region>\n</div>", flagged: false },
  { name: "unrelated-spread", markup: "<div {...rest} data-tauri-drag-region />", flagged: false },
  {
    name: "interactive-without-drag-region",
    markup: '<button type="button" onClick={() => 1}>x</button>',
    flagged: false,
  },
];

type BiomeReport = { diagnostics: Array<{ category: string; location: { path: string } }> };
type DirectoryRun = { status: number | null; pluginPaths: Set<string>; diagnosticCount: number };

const FLAGGED_DIR = "src/flagged";
const ACCEPTED_DIR = "src/accepted";
const SETUP_TIMEOUT_MS = 120_000;

let workDir = "";
const runs = new Map<string, DirectoryRun>();

function fixturePath(testCase: PluginCase): string {
  return `${testCase.flagged ? FLAGGED_DIR : ACCEPTED_DIR}/${testCase.name}.tsx`;
}

function lintDirectory(directory: string): DirectoryRun {
  const result: SpawnSyncReturns<string> = spawnSync(
    process.execPath,
    [biomeBin, "lint", "--reporter=json", directory],
    { cwd: workDir, encoding: "utf8" },
  );
  const report: BiomeReport = JSON.parse(result.stdout);
  return {
    status: result.status,
    pluginPaths: new Set(
      report.diagnostics
        .filter((diagnostic) => diagnostic.category === "plugin")
        .map((d) => d.location.path.split("\\").join("/")),
    ),
    diagnosticCount: report.diagnostics.length,
  };
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), "drag-region-plugin-"));
  cpSync(join(repoRoot, "biome-plugins"), join(workDir, "biome-plugins"), { recursive: true });
  writeFileSync(join(workDir, "biome.json"), JSON.stringify({ extends: [join(repoRoot, "biome.jsonc")] }));
  mkdirSync(join(workDir, FLAGGED_DIR), { recursive: true });
  mkdirSync(join(workDir, ACCEPTED_DIR), { recursive: true });

  for (const testCase of CASES) {
    writeFileSync(join(workDir, fixturePath(testCase)), `export const View = () => ${testCase.markup};\n`);
  }
  runs.set(FLAGGED_DIR, lintDirectory(FLAGGED_DIR));
  runs.set(ACCEPTED_DIR, lintDirectory(ACCEPTED_DIR));
}, SETUP_TIMEOUT_MS);

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe("biome drag-region plugin contract", () => {
  it("fails the repository lint when any violating fixture is present", () => {
    expect(runs.get(FLAGGED_DIR)?.status).not.toBe(0);
  });

  it("passes the repository lint with no diagnostics for the accepted fixtures", () => {
    expect(runs.get(ACCEPTED_DIR)?.status).toBe(0);
    expect(runs.get(ACCEPTED_DIR)?.diagnosticCount).toBe(0);
  });

  for (const testCase of CASES.filter(({ flagged }) => flagged)) {
    it(`reports a plugin diagnostic for ${testCase.name}`, () => {
      expect(runs.get(FLAGGED_DIR)?.pluginPaths.has(fixturePath(testCase))).toBe(true);
    });
  }
});
