import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = process.cwd();

type LefthookJob = { name?: string; run?: string };

function readPreCommitRuns(source: string): string[] {
  const config: unknown = parse(source);
  if (typeof config !== "object" || config === null || !("pre-commit" in config)) {
    return [];
  }
  const preCommit = config["pre-commit"];
  if (typeof preCommit !== "object" || preCommit === null || !("jobs" in preCommit) || !Array.isArray(preCommit.jobs)) {
    return [];
  }
  const jobs: LefthookJob[] = preCommit.jobs;

  return jobs.flatMap((job) => (typeof job.run === "string" ? [job.run] : []));
}

describe("lefthook pre-commit actions lock", () => {
  const runs = readPreCommitRuns(readFileSync(join(repoRoot, "lefthook.yml"), "utf8"));

  it("verifies actions.lock offline", () => {
    expect(runs).toContain("mise run actions-lock:verify");
  });

  it("does not call the online verification", () => {
    expect(runs.filter((run) => run.includes("actions-lock:verify:online"))).toEqual([]);
  });

  it("reads pre-commit runs from a job list", () => {
    expect(readPreCommitRuns("pre-commit:\n  jobs:\n    - name: a\n      run: echo a\n")).toEqual(["echo a"]);
  });

  it("reports the online task when a job switches to it", () => {
    const source = "pre-commit:\n  jobs:\n    - name: actions-lock\n      run: mise run actions-lock:verify:online\n";

    expect(readPreCommitRuns(source)).not.toContain("mise run actions-lock:verify");
    expect(readPreCommitRuns(source).filter((run) => run.includes("actions-lock:verify:online"))).toHaveLength(1);
  });
});
