import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const biomeBin = join(repoRoot, "node_modules/@biomejs/biome/bin/biome");
const pluginPath = join(repoRoot, "biome-plugins/drag-region-passive-leaf.grit");

type PluginCase = { name: string; markup: string; flagged: boolean };

const CASES: readonly PluginCase[] = [
  { name: "button", markup: "<button data-tauri-drag-region>x</button>", flagged: true },
  { name: "input", markup: "<input data-tauri-drag-region />", flagged: true },
  { name: "anchor", markup: '<a href="/x" data-tauri-drag-region />', flagged: true },
  { name: "component", markup: "<SearchField data-tauri-drag-region />", flagged: true },
  { name: "member-component", markup: "<Menu.Trigger data-tauri-drag-region />", flagged: true },
  { name: "role-attribute", markup: '<div data-tauri-drag-region role="button" />', flagged: true },
  { name: "click-handler", markup: "<div data-tauri-drag-region onClick={() => 1} />", flagged: true },
  { name: "with-children", markup: "<div data-tauri-drag-region><span>label</span></div>", flagged: true },
  { name: "valued-with-children", markup: "<div data-tauri-drag-region={true}><b /></div>", flagged: true },
  {
    name: "passive-div",
    markup: '<div data-tauri-drag-region aria-hidden="true" className="h-full" />',
    flagged: false,
  },
  { name: "valued-passive-div", markup: '<div data-tauri-drag-region={true} className="h-full" />', flagged: false },
  { name: "spread-passive-div", markup: "<div {...rest} data-tauri-drag-region />", flagged: false },
  { name: "button-without-drag-region", markup: "<button onClick={() => 1}>x</button>", flagged: false },
];

const flaggedFiles = new Set<string>();
let workDir = "";

function fileNameFor(testCase: PluginCase): string {
  return `${testCase.name}.tsx`;
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), "drag-region-plugin-"));
  writeFileSync(
    join(workDir, "biome.json"),
    JSON.stringify({ plugins: [pluginPath], linter: { rules: { preset: "none" } } }),
  );
  for (const testCase of CASES) {
    writeFileSync(join(workDir, fileNameFor(testCase)), `export const View = () => ${testCase.markup};\n`);
  }

  const run = spawnSync(process.execPath, [biomeBin, "lint", "--reporter=json", "."], {
    cwd: workDir,
    encoding: "utf8",
  });
  const report: { diagnostics: Array<{ category: string; location: { path: string } }> } = JSON.parse(run.stdout);
  for (const diagnostic of report.diagnostics) {
    if (diagnostic.category === "plugin") {
      flaggedFiles.add(diagnostic.location.path);
    }
  }
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe("biome drag-region plugin contract", () => {
  for (const testCase of CASES) {
    it(`${testCase.flagged ? "flags" : "accepts"} ${testCase.name}`, () => {
      expect(flaggedFiles.has(fileNameFor(testCase))).toBe(testCase.flagged);
    });
  }
});
