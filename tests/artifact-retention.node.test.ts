import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { parse } from "yaml";

const repoRoot = process.cwd();
const UPLOAD_ARTIFACT_ACTION = /^actions\/upload-artifact@/;
const EXPRESSION = /^\$\{\{.*\}\}$/s;
const MATRIX_REFERENCE = /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/;

type UploadStep = { name: string; retentionDays: unknown; matrix: Record<string, unknown> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWholeDays(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isInteger(value) && value > 0;
  }

  return typeof value === "string" && /^[1-9]\d*$/.test(value.trim());
}

function hasExplicitRetention({ retentionDays, matrix }: Pick<UploadStep, "retentionDays" | "matrix">): boolean {
  if (typeof retentionDays !== "string" || !EXPRESSION.test(retentionDays.trim())) {
    return isWholeDays(retentionDays);
  }
  const key = MATRIX_REFERENCE.exec(retentionDays.trim())?.[1];
  const values = key === undefined ? undefined : matrix[key];

  return Array.isArray(values) ? values.every(isWholeDays) : true;
}

function collectStepGroups(document: unknown): { steps: unknown[]; matrix: Record<string, unknown> }[] {
  if (!isRecord(document)) {
    return [];
  }
  const jobGroups = isRecord(document.jobs)
    ? Object.values(document.jobs).flatMap((job) => {
        if (!isRecord(job) || !Array.isArray(job.steps)) {
          return [];
        }
        const matrix = isRecord(job.strategy) && isRecord(job.strategy.matrix) ? job.strategy.matrix : {};

        return [{ steps: job.steps, matrix }];
      })
    : [];
  const compositeGroups =
    isRecord(document.runs) && Array.isArray(document.runs.steps) ? [{ steps: document.runs.steps, matrix: {} }] : [];

  return [...jobGroups, ...compositeGroups];
}

function findUploadSteps(source: string): UploadStep[] {
  return collectStepGroups(parse(source, { merge: true })).flatMap(({ steps, matrix }) =>
    steps.flatMap((step) => {
      if (!isRecord(step) || typeof step.uses !== "string" || !UPLOAD_ARTIFACT_ACTION.test(step.uses)) {
        return [];
      }
      const withInputs = isRecord(step.with) ? step.with : {};

      return [
        {
          name: String(withInputs.name ?? step.name ?? step.uses),
          retentionDays: withInputs["retention-days"],
          matrix,
        },
      ];
    }),
  );
}

function listWorkflowFiles(): string[] {
  return [".github/workflows", ".github/actions"].flatMap((directory) =>
    readdirSync(join(repoRoot, directory), { recursive: true, encoding: "utf8" })
      .filter((relativePath) => /\.ya?ml$/.test(relativePath))
      .map((relativePath) => `${directory}/${relativePath}`),
  );
}

function githubExpression(body: string): string {
  return ["$", `{{ ${body} }}`].join("");
}

function uploadWorkflow(inputs: string[], jobExtras: string[] = []): string {
  return [
    "jobs:",
    "  a:",
    ...jobExtras.map((line) => `    ${line}`),
    "    steps:",
    "      - uses: actions/upload-artifact@v7.0.2",
    "        with:",
    "          name: logs",
    ...inputs.map((line) => `          ${line}`),
  ].join("\n");
}

function retentionIsExplicit(source: string): boolean[] {
  return findUploadSteps(source).map(hasExplicitRetention);
}

describe("CI artifact retention", () => {
  const uploads = listWorkflowFiles().flatMap((file) =>
    findUploadSteps(readFileSync(join(repoRoot, file), "utf8")).map((step) => ({ file, ...step })),
  );

  it("finds the artifact uploads the retention rule covers", () => {
    expect(uploads.length).toBeGreaterThan(0);
  });

  it.each(uploads)("sets an explicit retention on $name in $file", (upload) => {
    expect(hasExplicitRetention(upload)).toBe(true);
  });

  it.each([
    { label: "an integer", inputs: ["retention-days: 7"] },
    { label: "a quoted integer", inputs: ["retention-days: '7'"] },
    { label: "an expression", inputs: [`retention-days: ${githubExpression("inputs.days")}`] },
  ])("accepts $label", ({ inputs }) => {
    expect(retentionIsExplicit(uploadWorkflow(inputs))).toEqual([true]);
  });

  it.each([
    { label: "no retention", inputs: [] },
    { label: "zero", inputs: ["retention-days: 0"] },
    { label: "a fraction that parses to zero", inputs: ["retention-days: 0.5"] },
    { label: "a negative number", inputs: ["retention-days: -3"] },
    { label: "a non-numeric string", inputs: ["retention-days: soon"] },
  ])("rejects $label", ({ inputs }) => {
    expect(retentionIsExplicit(uploadWorkflow(inputs))).toEqual([false]);
  });

  it("checks the values of a fixed matrix reference", () => {
    const reference = `retention-days: ${githubExpression("matrix.days")}`;
    const valid = uploadWorkflow([reference], ["strategy:", "  matrix:", "    days: [3, '7']"]);
    const invalid = uploadWorkflow([reference], ["strategy:", "  matrix:", "    days: [3, 0]"]);

    expect(retentionIsExplicit(valid)).toEqual([true]);
    expect(retentionIsExplicit(invalid)).toEqual([false]);
  });

  it("follows YAML aliases and merge keys", () => {
    const aliased = [
      "defaults:",
      "  inputs: &inputs",
      "    name: logs",
      "    retention-days: 0",
      "jobs:",
      "  a:",
      "    steps:",
      "      - uses: actions/upload-artifact@v7.0.2",
      "        with: *inputs",
      "      - uses: actions/upload-artifact@v7.0.2",
      "        with:",
      "          <<: *inputs",
      "          retention-days: 7",
    ].join("\n");

    expect(retentionIsExplicit(aliased)).toEqual([false, true]);
  });
});
