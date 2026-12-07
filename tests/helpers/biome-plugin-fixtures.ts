import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const repoRoot = process.cwd();
const biomeBin = join(repoRoot, "node_modules/@biomejs/biome/bin/biome");

const FLAGGED_DIR = "src/flagged";
const ACCEPTED_DIR = "src/accepted";
export const PLUGIN_FIXTURE_SETUP_TIMEOUT_MS = 120_000;

export type PluginFixture = { name: string; source: string; flagged: boolean };

type BiomeReport = { diagnostics: Array<{ category: string; location: { path: string } }> };

export type PluginFixtureRun = {
  flaggedStatus: number | null;
  acceptedStatus: number | null;
  acceptedDiagnosticCount: number;
  flaggedPluginPaths: ReadonlySet<string>;
  cleanup: () => void;
};

export function fixturePath(fixture: PluginFixture): string {
  return `${fixture.flagged ? FLAGGED_DIR : ACCEPTED_DIR}/${fixture.name}.tsx`;
}

function lintDirectory(workDir: string, directory: string) {
  const result = spawnSync(process.execPath, [biomeBin, "lint", "--reporter=json", directory], {
    cwd: workDir,
    encoding: "utf8",
  });
  const report: BiomeReport = JSON.parse(result.stdout);
  return {
    status: result.status,
    diagnostics: report.diagnostics.map((diagnostic) => ({
      category: diagnostic.category,
      path: diagnostic.location.path.split("\\").join("/"),
    })),
  };
}

export function lintPluginFixtures(fixtures: readonly PluginFixture[]): PluginFixtureRun {
  const workDir = mkdtempSync(join(tmpdir(), "biome-plugin-fixtures-"));
  cpSync(join(repoRoot, "biome-plugins"), join(workDir, "biome-plugins"), { recursive: true });
  writeFileSync(join(workDir, "biome.json"), JSON.stringify({ extends: [join(repoRoot, "biome.jsonc")] }));
  for (const fixture of fixtures) {
    const file = join(workDir, fixturePath(fixture));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, fixture.source);
  }

  const flagged = lintDirectory(workDir, FLAGGED_DIR);
  const accepted = lintDirectory(workDir, ACCEPTED_DIR);
  return {
    flaggedStatus: flagged.status,
    acceptedStatus: accepted.status,
    acceptedDiagnosticCount: accepted.diagnostics.length,
    flaggedPluginPaths: new Set(
      flagged.diagnostics.filter((diagnostic) => diagnostic.category === "plugin").map((diagnostic) => diagnostic.path),
    ),
    cleanup: () => rmSync(workDir, { recursive: true, force: true }),
  };
}
