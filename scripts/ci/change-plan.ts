import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { detectPlan, frontendMatrixOperatingSystems } from "./plan.ts";

const plan = detectPlan(process.env.GITHUB_EVENT_NAME ?? "", () => {
  const base = process.env.PR_BASE_SHA;
  const head = process.env.PR_HEAD_SHA;
  if (!base || !head || !/^[a-f0-9]{40}$/.test(base) || !/^[a-f0-9]{40}$/.test(head)) {
    throw new Error("Missing PR base/head commit SHA");
  }
  const diff = execFileSync(
    "git",
    ["diff", "--name-status", "-z", "--find-renames", "--ignore-submodules=none", `${base}...${head}`, "--"],
    {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (diff === "") {
    const mergeBases = execFileSync("git", ["merge-base", "--all", base, head], { encoding: "utf8" }).trimEnd();
    if (!/^[a-f0-9]{40}$/.test(mergeBases)) {
      console.log("Empty PR diff has no unique merge base; running the full CI suite.");
      return null;
    }
  }
  return diff;
});
const outputs = {
  plan: JSON.stringify(plan),
  frontend: String(plan.frontend),
  storybook: String(plan.storybook),
  native: String(plan.native),
  credentials: String(plan.credentials),
  local_mcp: String(plan.local_mcp),
  full: String(plan.full),
  empty: String(plan.empty === true),
  frontend_os: JSON.stringify(frontendMatrixOperatingSystems(plan)),
};
if (!process.env.GITHUB_OUTPUT) throw new Error("GITHUB_OUTPUT is required");
appendFileSync(
  process.env.GITHUB_OUTPUT,
  Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}\n`)
    .join(""),
);
console.log(JSON.stringify(outputs));
