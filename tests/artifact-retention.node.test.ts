import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = process.cwd();
const UPLOAD_ARTIFACT_ACTION = /^actions\/upload-artifact@/;

type UploadStep = { name: string; retentionDays: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectSteps(document: unknown): unknown[] {
  if (!isRecord(document)) {
    return [];
  }
  const jobSteps = isRecord(document.jobs)
    ? Object.values(document.jobs).flatMap((job) => (isRecord(job) && Array.isArray(job.steps) ? job.steps : []))
    : [];
  const compositeSteps = isRecord(document.runs) && Array.isArray(document.runs.steps) ? document.runs.steps : [];

  return [...jobSteps, ...compositeSteps];
}

function findUploadSteps(source: string): UploadStep[] {
  return collectSteps(parse(source)).flatMap((step) => {
    if (!isRecord(step) || typeof step.uses !== "string" || !UPLOAD_ARTIFACT_ACTION.test(step.uses)) {
      return [];
    }
    const withInputs = isRecord(step.with) ? step.with : {};

    return [{ name: String(withInputs.name ?? step.name ?? step.uses), retentionDays: withInputs["retention-days"] }];
  });
}

function listWorkflowFiles(): string[] {
  return [".github/workflows", ".github/actions"].flatMap((directory) =>
    readdirSync(join(repoRoot, directory), { recursive: true, encoding: "utf8" })
      .filter((relativePath) => /\.ya?ml$/.test(relativePath))
      .map((relativePath) => `${directory}/${relativePath}`),
  );
}

describe("CI artifact retention", () => {
  const uploads = listWorkflowFiles().flatMap((file) =>
    findUploadSteps(readFileSync(join(repoRoot, file), "utf8")).map((step) => ({ file, ...step })),
  );

  it("finds the artifact uploads the retention rule covers", () => {
    expect(uploads.length).toBeGreaterThan(0);
  });

  it.each(uploads)("sets an explicit retention on $name in $file", ({ retentionDays }) => {
    expect(retentionDays).toEqual(expect.any(Number));
    expect(retentionDays).toBeGreaterThan(0);
  });

  it("reads the retention of an upload step", () => {
    const source = [
      "jobs:",
      "  a:",
      "    steps:",
      "      - uses: actions/upload-artifact@v7.0.2",
      "        with:",
      "          name: logs",
      "          retention-days: 7",
    ].join("\n");

    expect(findUploadSteps(source)).toEqual([{ name: "logs", retentionDays: 7 }]);
  });

  it("reports an upload step without retention", () => {
    const source = [
      "jobs:",
      "  a:",
      "    steps:",
      "      - uses: actions/upload-artifact@v7.0.2",
      "        with:",
      "          name: logs",
    ].join("\n");

    expect(findUploadSteps(source)).toEqual([{ name: "logs", retentionDays: undefined }]);
  });
});
