import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { expectedMatrixJobs, verifyMatrixJobs } from "./matrix-jobs.ts";
import { checkJobs, fullPlan, planChanges } from "./plan.ts";

const runId = 49_735_256_598;
const env = {
  CI_ACTIONS_TOKEN: "SYNTHETIC_TOKEN_DO_NOT_LOG",
  GITHUB_API_URL: "https://api.github.com",
  GITHUB_REPOSITORY: "jey3dayo/ultra-rss-reader",
  GITHUB_RUN_ID: String(runId),
  GITHUB_RUN_ATTEMPT: "1",
};
const recordedJobs = [
  [153210793690, "Check: Lint (windows-latest)"],
  [153210793725, "Check: Lint (ubuntu-latest)"],
  [153210793784, "Check: Test (Rust) (ubuntu-latest)"],
  [153210793788, "Check: Test (Rust) (windows-latest)"],
  [153210793824, "Check: Test (Node) (ubuntu-latest)"],
  [153210793863, "Check: Test (Node) (windows-latest)"],
  [153210793892, "Check: Rust Clippy (windows-latest)"],
  [153210793924, "Check: Rust Clippy (macos-latest)"],
  [153210793995, "Check: Rust Clippy (ubuntu-latest)"],
  [153210794172, "Check: Test (jsdom windows-latest shard 2)"],
  [153210794183, "Check: Build (ubuntu-latest)"],
  [153210794212, "Check: Test (jsdom ubuntu-latest shard 1)"],
  [153210794256, "Check: Test (jsdom windows-latest shard 1)"],
  [153210794356, "Check: Test (jsdom ubuntu-latest shard 2)"],
].map(([id, name]) => ({ id, name, run_id: runId, status: "completed", conclusion: "success" }));
const full = fullPlan();
const fullNames = expectedMatrixJobs(full);
const ui = planChanges("pull_request", ["src/components/feed.tsx"]);
const empty = planChanges("pull_request", []);
const noWait = async () => {};
const list = (jobs: typeof recordedJobs, total = jobs.length) => Response.json({ total_count: total, jobs });

test("matrix expectation matches the recorded full job names and the two allowed smaller plans", () => {
  assert.deepEqual(fullNames.toSorted(), recordedJobs.map((job) => job.name).toSorted());
  assert.deepEqual(expectedMatrixJobs(ui), [
    "Check: Lint (ubuntu-latest)",
    "Check: Test (Node) (ubuntu-latest)",
    "Check: Test (jsdom ubuntu-latest shard 1)",
    "Check: Test (jsdom ubuntu-latest shard 2)",
    "Check: Build (ubuntu-latest)",
  ]);
  assert.deepEqual(expectedMatrixJobs(empty), []);
});

test("checks the current attempt and reads every page, independent of aggregate success", async () => {
  const pages: string[] = [];
  const filler = Array.from({ length: 100 }, (_, id) => ({ ...recordedJobs[0], id: id + 1, name: `other ${id}` }));
  await verifyMatrixJobs(
    fullNames,
    env,
    async (url, init) => {
      assert.equal(url.pathname, `/repos/jey3dayo/ultra-rss-reader/actions/runs/${runId}/attempts/1/jobs`);
      assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${env.CI_ACTIONS_TOKEN}`);
      assert.equal(url.searchParams.get("per_page"), "100");
      assert.equal(init.redirect, "error");
      const page = url.searchParams.get("page");
      assert.ok(page);
      pages.push(page);
      return list(page === "1" ? filler : recordedJobs, filler.length + recordedJobs.length);
    },
    noWait,
  );
  assert.deepEqual(pages, ["1", "2"]);
});

test("an API error or lag can recover, but a partial rerun never uses older successful shards", async () => {
  let reads = 0;
  await verifyMatrixJobs(
    fullNames,
    env,
    async () => {
      reads++;
      if (reads === 1) return new Response("", { status: 503 });
      return list(reads === 2 ? recordedJobs.slice(1) : recordedJobs);
    },
    noWait,
  );
  assert.equal(reads, 3);
  const paths: string[] = [];
  await assert.rejects(
    verifyMatrixJobs(
      fullNames,
      { ...env, GITHUB_RUN_ATTEMPT: "2" },
      async (url) => {
        paths.push(url.pathname);
        return list(recordedJobs.slice(1));
      },
      noWait,
    ),
    /missing completed matrix jobs: Check: Lint \(windows-latest\).*Re-run all jobs/,
  );
  assert.equal(paths.length, 3);
  assert.ok(paths.every((path) => path.endsWith("/attempts/2/jobs")));
});

test("cancellation, duplicate names, and an unrelated green check cannot account for an expected shard", async () => {
  const mac = "Check: Rust Clippy (macos-latest)";
  const controls = [
    {
      jobs: recordedJobs.map((job) => (job.name === mac ? { ...job, conclusion: "cancelled" } : job)),
      message: /did not succeed: Check: Rust Clippy \(macos-latest\)/,
    },
    {
      jobs: [...recordedJobs, { ...recordedJobs[0], id: 1 }],
      message: /duplicate jobs/,
    },
    {
      jobs: recordedJobs.map((job) => (job.name === mac ? { ...job, name: "unrelated success" } : job)),
      message: /missing completed matrix jobs: Check: Rust Clippy \(macos-latest\)/,
    },
  ];
  for (const { jobs, message } of controls) {
    await assert.rejects(
      verifyMatrixJobs(fullNames, env, async () => list(jobs), noWait),
      message,
    );
  }
});

test("invalid API data and permissions are red without echoing response contents; an empty plan needs no API", async () => {
  await verifyMatrixJobs([], {}, async () => assert.fail("must not call GitHub"), noWait);
  for (const [response, expected] of [
    [new Response(env.CI_ACTIONS_TOKEN, { status: 403 }), /HTTP 403/],
    [new Response(env.CI_ACTIONS_TOKEN), /invalid JSON/],
    [Response.json({ jobs: recordedJobs }), /invalid job listing/],
    [list([{ ...recordedJobs[0], run_id: 0 }]), /invalid job record/],
  ] as const) {
    await assert.rejects(
      verifyMatrixJobs(fullNames, env, async () => response, noWait),
      (error) => {
        assert.match(String(error), expected);
        assert.ok(!String(error).includes(env.CI_ACTIONS_TOKEN));
        return true;
      },
    );
  }
});

test("the gate entrypoint accepts API-confirmed jobs and refuses a falsely green aggregate", () => {
  const jobs = JSON.stringify({ total_count: recordedJobs.length, jobs: recordedJobs });
  const needs = Object.fromEntries(["change-plan", ...checkJobs].map((name) => [name, { result: "success" }]));
  const fixture = `data:text/javascript,${encodeURIComponent(`globalThis.fetch = async () => Response.json(${jobs});`)}`;
  const runGate = (module: string) =>
    execFileSync(process.execPath, ["--import", module, "scripts/ci/quality-gate.ts"], {
      encoding: "utf8",
      env: {
        ...env,
        GITHUB_EVENT_NAME: "pull_request",
        CI_PLAN: JSON.stringify(full),
        CI_NEEDS: JSON.stringify(needs),
      },
      stdio: "pipe",
    });
  assert.match(runGate(fixture), /Matrix verification: 14 required jobs succeeded/);
  const badJobs = JSON.stringify({
    total_count: recordedJobs.length,
    jobs: recordedJobs.map((job) => ({ ...job, conclusion: "cancelled" })),
  });
  const bad = `data:text/javascript,${encodeURIComponent(`globalThis.fetch = async () => Response.json(${badJobs});`)}`;
  assert.throws(
    () => runGate(bad),
    (error) => {
      assert.ok(error instanceof Error && "stdout" in error);
      assert.match(String(error.stdout), /Matrix jobs did not succeed/);
      return true;
    },
  );
});
