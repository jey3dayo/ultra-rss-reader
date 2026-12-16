import { appendFileSync } from "node:fs";
import { formatJobResults, parsePlan, validateGate } from "./gate.ts";
import { expectedMatrixJobs, verifyMatrixJobs } from "./matrix-jobs.ts";

let failureReason: string | undefined;
let details = "";
let matrixDetails = "";
try {
  const needs: unknown = JSON.parse(process.env.CI_NEEDS ?? "null");
  details = formatJobResults(needs);
  const plan: unknown = JSON.parse(process.env.CI_PLAN ?? "null");
  const failures = validateGate(plan, needs, process.env.GITHUB_EVENT_NAME ?? "");
  if (failures.length) failureReason = "Required CI jobs did not complete successfully.";
  else {
    const expected = expectedMatrixJobs(parsePlan(plan));
    try {
      await verifyMatrixJobs(expected, process.env);
      matrixDetails = expected.length
        ? `Matrix verification: ${expected.length} required jobs succeeded in the current run attempt.\n`
        : "Matrix verification skipped: no matrix jobs were planned.\n";
    } catch (error) {
      failureReason = error instanceof Error ? error.message : "Could not verify required matrix jobs.";
    }
  }
} catch {
  failureReason = "CI plan or job results are missing or invalid.";
}
const summary =
  `## Quality Gate Result Inputs\n${details}\n${matrixDetails}` +
  (failureReason
    ? `## Quality Gate: FAILED\n${failureReason}\n`
    : "## Quality Gate: PASSED\nRequired jobs succeeded; only planned-unneeded jobs may be skipped.\n");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(summary);
if (failureReason) process.exitCode = 1;
