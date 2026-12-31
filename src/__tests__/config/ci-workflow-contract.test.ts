import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vite-plus/test";

const repoRoot = process.cwd();

function readRepoFile(path: string) {
  return readFileSync(join(repoRoot, path), "utf8");
}

function extractCheckJobSections(source: string) {
  return [...source.matchAll(/^ {2}([A-Za-z0-9_-]+):\n([\s\S]*?)(?=^ {2}[A-Za-z0-9_-]+:\n {4}name:|(?![\s\S]))/gm)]
    .map((match) => ({
      jobId: match[1] ?? "",
      section: match[2] ?? "",
    }))
    .filter(({ section }) => /^\s+name:\s+"Check:/.test(section));
}

describe("CI workflow contract", () => {
  it("sets up Node through mise and pnpm through the pinned pnpm setup action before frozen installs", () => {
    const ciWorkflow = readRepoFile(".github/workflows/ci.yml");
    const checkJobSections = extractCheckJobSections(ciWorkflow);

    const rustOnlyJobIds = ["rust-clippy", "test-rust"];
    const installFreeJobIds = [...rustOnlyJobIds, "audit"];

    for (const { jobId, section } of checkJobSections) {
      const miseIndex = section.indexOf("uses: jdx/mise-action@");
      const setupIndex = section.indexOf("uses: $/.github/actions/setup-pnpm");
      const installIndex = section.indexOf("pnpm install --frozen-lockfile");

      expect(miseIndex, `${jobId} should install Node through mise`).toBeGreaterThanOrEqual(0);
      if (rustOnlyJobIds.includes(jobId)) {
        expect(setupIndex, `${jobId} runs no pnpm command and should not set up pnpm`).toBe(-1);
      } else {
        expect(setupIndex, `${jobId} should set up pnpm after mise`).toBeGreaterThan(miseIndex);
      }
      if (installFreeJobIds.includes(jobId)) {
        expect(installIndex, `${jobId} uses no node_modules and should not install`).toBe(-1);
      } else {
        expect(installIndex, `${jobId} should install after pnpm/setup`).toBeGreaterThan(setupIndex);
      }
    }

    expect(ciWorkflow.match(/pnpm install --frozen-lockfile/g)).toHaveLength(
      checkJobSections.length - installFreeJobIds.length,
    );
    expect(ciWorkflow).not.toContain("node_modules");
  });

  it("dry-runs every frontend lint task without passing task names to TypeScript", () => {
    const command = readRepoFile(".github/workflows/ci.yml").match(/mise run (lint:types[^\n]*)/)?.[1];
    expect(command).toBeDefined();
    const args = command?.trim().split(/\s+/) ?? [];
    const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: "1", CLICOLOR_FORCE: "1" };
    delete env.NO_COLOR;
    const dryRun = spawnSync("mise", ["run", "--dry-run", ...args], { encoding: "utf8", env });
    expect(dryRun.status, dryRun.stderr).toBe(0);
    const output = stripVTControlCharacters(dryRun.stdout + dryRun.stderr);
    for (const task of [
      "lint:types",
      "lint:biome",
      "lint:md",
      "lint:yaml",
      "lint:actions",
      "lint:actions-shell",
      "lint:workflow-pins",
      "lint:ci-shell",
    ]) {
      expect(output, task).toContain(`[${task}] $`);
    }
    expect(output).toMatch(/\[lint:types\] \$ tsc --noEmit\r?\n/);
    expect(output).toContain("node scripts/ci/check-shell.ts");
  });
});
