import { isRecord } from "../lib/type-guards.ts";
import { checkJobs, type Plan, requiredJobs } from "./plan.ts";

export function parsePlan(value: unknown): Plan {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== (value.empty === true ? 8 : 7) ||
    typeof value.full !== "boolean" ||
    typeof value.frontend !== "boolean" ||
    typeof value.native !== "boolean" ||
    typeof value.credentials !== "boolean" ||
    typeof value.windows !== "boolean" ||
    typeof value.storybook !== "boolean" ||
    typeof value.local_mcp !== "boolean"
  ) {
    throw new Error("Missing or invalid CI plan");
  }
  const plan = {
    full: value.full,
    frontend: value.frontend,
    native: value.native,
    credentials: value.credentials,
    windows: value.windows,
    storybook: value.storybook,
    local_mcp: value.local_mcp,
  };
  if (value.empty === true && Object.values(plan).every((flag) => !flag)) return { ...plan, empty: true };
  if (
    Object.hasOwn(value, "empty") ||
    !plan.frontend ||
    (plan.full &&
      !(plan.frontend && plan.native && plan.credentials && plan.windows && plan.storybook && plan.local_mcp)) ||
    (plan.credentials && !plan.native) ||
    (plan.local_mcp && !plan.native) ||
    (plan.native && !plan.windows)
  ) {
    throw new Error("Inconsistent CI plan");
  }
  return plan;
}

export function validateGate(planValue: unknown, needsValue: unknown, event: string): string[] {
  const failures: string[] = [];
  const plan = parsePlan(planValue);
  if (event !== "pull_request" && !plan.full) failures.push("Non-PR events require the full suite");
  if (!isRecord(needsValue)) return ["Missing job results"];
  const planner = needsValue["change-plan"];
  if (!isRecord(planner) || planner.result !== "success") failures.push("change-plan must succeed");
  const expected = requiredJobs(plan, event);
  for (const job of checkJobs) {
    const value = needsValue[job];
    const result = isRecord(value) ? value.result : undefined;
    if (result !== "success" && !(result === "skipped" && expected[job] === false)) {
      failures.push(`${job}: ${String(result)} (${expected[job] ? "required" : "unneeded"})`);
    }
  }
  for (const job of Object.keys(needsValue)) {
    if (job !== "change-plan" && !Object.hasOwn(expected, job)) failures.push(`Unplanned job: ${job}`);
  }
  return failures;
}

export function formatJobResults(needs: unknown): string {
  const entries: [string, unknown][] =
    typeof needs === "object" && needs !== null && !Array.isArray(needs) ? Object.entries(needs) : [];
  const allowed = new Set(["success", "failure", "cancelled", "skipped", "missing", "invalid"]);
  return ["change-plan", ...checkJobs]
    .map((job) => {
      const entry = entries.find(([name]) => name === job)?.[1];
      const result = typeof entry === "object" && entry !== null && "result" in entry ? entry.result : undefined;
      const status =
        typeof result === "string" && allowed.has(result) ? result : result === undefined ? "missing" : "invalid";
      return `- ${job}: ${status}\n`;
    })
    .join("");
}
