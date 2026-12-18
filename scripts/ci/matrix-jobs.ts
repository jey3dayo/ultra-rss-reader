import { isRecord } from "../lib/type-guards.ts";
import { frontendMatrixOperatingSystems, type Plan, requiredJobs } from "./plan.ts";

const maxAttempts = 3;
const attemptTimeoutMs = 8_000;
const pageSize = 100;
const maxPages = 10;

type Job = { name: string; status: string; conclusion: string | null };
type ReadJobs = (url: URL, init: RequestInit) => Promise<Response>;
type Wait = (milliseconds: number) => Promise<void>;

class RetryableMatrixError extends Error {}

export function expectedMatrixJobs(plan: Plan): string[] {
  const required = requiredJobs(plan);
  const frontend = frontendMatrixOperatingSystems(plan);
  return [
    ...(required.lint ? frontend.map((os) => `Check: Lint (${os})`) : []),
    ...(required["test-node"] ? frontend.map((os) => `Check: Test (Node) (${os})`) : []),
    ...(required["test-jsdom"]
      ? frontend.flatMap((os) => [1, 2].map((shard) => `Check: Test (jsdom ${os} shard ${shard})`))
      : []),
    ...(required.build ? ["Check: Build (ubuntu-latest)"] : []),
    ...(required["rust-clippy"] ? ["ubuntu-latest", "windows-latest"].map((os) => `Check: Rust Clippy (${os})`) : []),
    ...(required["macos-native"] ? ["Check: macOS native smoke"] : []),
    ...(required["test-rust"] ? ["ubuntu-latest", "windows-latest"].map((os) => `Check: Test (Rust) (${os})`) : []),
  ];
}

function attemptEndpoint(env: NodeJS.ProcessEnv): { endpoint: URL; runId: number; rerun: boolean; token: string } {
  const { CI_ACTIONS_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT } = env;
  const repositoryParts = GITHUB_REPOSITORY?.split("/");
  const runId = Number(GITHUB_RUN_ID);
  const attempt = Number(GITHUB_RUN_ATTEMPT);
  if (
    !CI_ACTIONS_TOKEN ||
    !GITHUB_API_URL ||
    repositoryParts?.length !== 2 ||
    !repositoryParts.every((part) => /^[a-z\d][a-z\d_.-]*$/i.test(part)) ||
    !Number.isSafeInteger(runId) ||
    runId < 1 ||
    !Number.isSafeInteger(attempt) ||
    attempt < 1
  ) {
    throw new Error("GitHub Actions credentials or run identifiers are missing or invalid.");
  }
  const api = URL.parse(GITHUB_API_URL);
  if (api?.protocol !== "https:" || api.username || api.password || api.search || api.hash) {
    throw new Error("GitHub Actions API URL is invalid.");
  }
  api.pathname = `${api.pathname.replace(/\/$/, "")}/repos/${repositoryParts.join("/")}/actions/runs/${runId}/attempts/${attempt}/jobs`;
  return { endpoint: api, runId, rerun: attempt > 1, token: CI_ACTIONS_TOKEN };
}

async function readPage(
  url: URL,
  token: string,
  signal: AbortSignal,
  read: ReadJobs,
): Promise<{ total: number; jobs: unknown[] }> {
  let response: Response;
  try {
    response = await read(url, {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      redirect: "error",
      signal,
    });
  } catch {
    throw new RetryableMatrixError("GitHub Actions jobs API was unreachable or timed out.");
  }
  if (!response.ok) {
    const failure = `GitHub Actions jobs API returned HTTP ${response.status}.`;
    if (
      [404, 408, 429].includes(response.status) ||
      response.status >= 500 ||
      (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")
    ) {
      throw new RetryableMatrixError(failure);
    }
    throw new Error(failure);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    if (signal.aborted) throw new RetryableMatrixError("GitHub Actions jobs API response timed out.");
    throw new Error("GitHub Actions jobs API returned invalid JSON.");
  }
  if (
    !isRecord(body) ||
    typeof body.total_count !== "number" ||
    !Number.isSafeInteger(body.total_count) ||
    body.total_count < 0 ||
    body.total_count > pageSize * maxPages ||
    !Array.isArray(body.jobs)
  ) {
    throw new Error("GitHub Actions jobs API returned an invalid job listing.");
  }
  return { total: body.total_count, jobs: body.jobs };
}

async function readAttemptJobs(
  { endpoint, runId, token }: ReturnType<typeof attemptEndpoint>,
  read: ReadJobs,
): Promise<Job[]> {
  const signal = AbortSignal.timeout(attemptTimeoutMs);
  const seen = new Set<number>();
  const jobs: Job[] = [];
  let total: number | undefined;
  for (let page = 1; page <= maxPages; page++) {
    const url = new URL(endpoint);
    url.searchParams.set("per_page", String(pageSize));
    url.searchParams.set("page", String(page));
    const result = await readPage(url, token, signal, read);
    total ??= result.total;
    if (total !== result.total || result.jobs.length !== Math.min(pageSize, total - jobs.length)) {
      throw new RetryableMatrixError("GitHub Actions jobs API returned an incomplete job listing.");
    }
    for (const job of result.jobs) {
      if (
        !isRecord(job) ||
        typeof job.id !== "number" ||
        !Number.isSafeInteger(job.id) ||
        job.id < 1 ||
        job.run_id !== runId ||
        typeof job.name !== "string" ||
        job.name === "" ||
        typeof job.status !== "string" ||
        (job.conclusion !== null && typeof job.conclusion !== "string")
      ) {
        throw new Error("GitHub Actions jobs API returned an invalid job record.");
      }
      if (seen.has(job.id)) {
        throw new RetryableMatrixError("GitHub Actions jobs API returned duplicate job records.");
      }
      seen.add(job.id);
      jobs.push({ name: job.name, status: job.status, conclusion: job.conclusion });
    }
    if (jobs.length === total) return jobs;
  }
  throw new Error("GitHub Actions jobs API returned too many job pages.");
}

function checkMatrixJobs(expected: readonly string[], jobs: readonly Job[], rerun: boolean): void {
  const incomplete: string[] = [];
  const failed: string[] = [];
  for (const name of expected) {
    const matches = jobs.filter((job) => job.name === name);
    if (matches.length > 1) throw new Error(`Matrix check has duplicate jobs: ${name}.`);
    const job = matches[0];
    if (job?.status !== "completed" || job.conclusion === null) incomplete.push(name);
    else if (job.conclusion !== "success") failed.push(name);
  }
  if (failed.length) throw new Error(`Matrix jobs did not succeed: ${failed.join(", ")}.`);
  if (incomplete.length) {
    const hint = rerun ? " Use Re-run all jobs if this was a partial rerun." : "";
    throw new RetryableMatrixError(
      `Current run attempt is missing completed matrix jobs: ${incomplete.join(", ")}.${hint}`,
    );
  }
}

export async function verifyMatrixJobs(
  expected: readonly string[],
  env: NodeJS.ProcessEnv,
  read: ReadJobs = fetch,
  wait: Wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
): Promise<void> {
  if (expected.length === 0) return;
  const attempt = attemptEndpoint(env);
  for (let retry = 0; ; retry++) {
    try {
      checkMatrixJobs(expected, await readAttemptJobs(attempt, read), attempt.rerun);
      return;
    } catch (error) {
      if (!(error instanceof RetryableMatrixError) || retry + 1 >= maxAttempts) throw error;
      await wait(1_000 * (retry + 1));
    }
  }
}
