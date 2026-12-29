import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const RUST_TEST_STAMP_RELATIVE_PATH = "tmp/.rust-test-stamp.json";
export const RUST_TEST_STAMP_PENDING_RELATIVE_PATH = "tmp/.rust-test-stamp.pending.json";

export type RustTestFingerprint = {
  inputsHash: string;
  rustcVersion: string;
  headSha: string;
};

export type RustTestStamp = RustTestFingerprint & { version: 1 };

// Roots whose contents Rust tests may read: src-tauri sources, manifests, SQL
// migrations, capabilities, config JSON, include_str! fixtures, and docs embedded
// by tests. App icons are inputs too: generate_context! embeds them when the lib
// compiles. `target/` and `gen/` are build artifacts, not test inputs.
const INPUT_ROOTS = ["src-tauri", "tests/fixtures", "docs"] as const;
const EXCLUDED_DIRECTORY_NAMES = new Set(["target", "gen"]);

export function isRustTestInputFile(relativePath: string): boolean {
  const normalizedPath = relativePath.split(sep).join("/");
  const root = INPUT_ROOTS.find((candidate) => normalizedPath.startsWith(`${candidate}/`));
  if (root === undefined) {
    return false;
  }
  return !normalizedPath
    .slice(root.length + 1)
    .split("/")
    .some((segment) => EXCLUDED_DIRECTORY_NAMES.has(segment));
}

export function collectRustTestInputFiles(repoRoot: string): string[] {
  const collected: string[] = [];

  const walk = (absoluteDirectory: string): void => {
    for (const entry of readdirSync(absoluteDirectory, { withFileTypes: true })) {
      const absolutePath = join(absoluteDirectory, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRECTORY_NAMES.has(entry.name)) {
          walk(absolutePath);
        }
      } else if (entry.isFile()) {
        const relativePath = relative(repoRoot, absolutePath);
        if (isRustTestInputFile(relativePath)) {
          collected.push(relativePath.split(sep).join("/"));
        }
      }
    }
  };

  for (const root of INPUT_ROOTS) {
    const absoluteRoot = join(repoRoot, root);
    if (existsSync(absoluteRoot)) {
      walk(absoluteRoot);
    }
  }

  return collected.toSorted();
}

export function hashRustTestInputs(repoRoot: string, inputFiles: readonly string[]): string {
  const hash = createHash("sha256");
  for (const inputFile of inputFiles) {
    hash.update(inputFile);
    hash.update("\0");
    hash.update(readFileSync(join(repoRoot, inputFile)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function readRustcVersion(): string {
  return execFileSync("rustc", ["-vV"], { encoding: "utf8" }).trim();
}

export function readHeadSha(repoRoot: string): string {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
}

export function computeRustTestFingerprint(repoRoot: string): RustTestFingerprint {
  const inputFiles = collectRustTestInputFiles(repoRoot);
  return {
    inputsHash: hashRustTestInputs(repoRoot, inputFiles),
    rustcVersion: readRustcVersion(),
    headSha: readHeadSha(repoRoot),
  };
}

export function parseRustTestFingerprint(raw: string): RustTestFingerprint | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return undefined;
    }
    const candidate = parsed as Partial<RustTestFingerprint>;
    if (
      typeof candidate.inputsHash === "string" &&
      typeof candidate.rustcVersion === "string" &&
      typeof candidate.headSha === "string"
    ) {
      return { inputsHash: candidate.inputsHash, rustcVersion: candidate.rustcVersion, headSha: candidate.headSha };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function parseRustTestStamp(raw: string): RustTestStamp | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || (parsed as Partial<RustTestStamp>).version !== 1) {
      return undefined;
    }
    const fingerprint = parseRustTestFingerprint(raw);
    return fingerprint === undefined ? undefined : { version: 1, ...fingerprint };
  } catch {
    return undefined;
  }
}

export function isRustTestStampCurrent(stamp: RustTestFingerprint | undefined, current: RustTestFingerprint): boolean {
  return stamp !== undefined && stamp.inputsHash === current.inputsHash && stamp.rustcVersion === current.rustcVersion;
}

export function hasUncommittedRustTestInputChanges(repoRoot: string, inputFiles: readonly string[]): boolean {
  if (inputFiles.length === 0) {
    return false;
  }
  // git diff alone misses untracked files; --porcelain covers staged, unstaged, and untracked inputs.
  const output = execFileSync("git", ["status", "--porcelain", "--untracked-files=all", "--", ...inputFiles], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return output.trim().length > 0;
}

export function beginRustTestStamp(repoRoot: string): void {
  const pendingPath = join(repoRoot, RUST_TEST_STAMP_PENDING_RELATIVE_PATH);
  mkdirSync(dirname(pendingPath), { recursive: true });
  writeFileSync(pendingPath, `${JSON.stringify(computeRustTestFingerprint(repoRoot), null, 2)}\n`);
}

export function writeRustTestStamp(repoRoot: string): void {
  const pendingPath = join(repoRoot, RUST_TEST_STAMP_PENDING_RELATIVE_PATH);
  if (!existsSync(pendingPath)) {
    console.error("rust-test-stamp: no pending fingerprint; run `begin` before the test run");
    return;
  }
  const pending = parseRustTestFingerprint(readFileSync(pendingPath, "utf8"));
  const current = computeRustTestFingerprint(repoRoot);
  rmSync(pendingPath, { force: true });
  if (pending === undefined || !isRustTestStampCurrent(pending, current)) {
    // Inputs changed during the test run; the tests did not cover the current tree.
    console.error("rust-test-stamp: inputs changed during the test run; not stamping");
    return;
  }
  const stampPath = join(repoRoot, RUST_TEST_STAMP_RELATIVE_PATH);
  mkdirSync(dirname(stampPath), { recursive: true });
  writeFileSync(stampPath, `${JSON.stringify({ version: 1, ...current }, null, 2)}\n`);
}

export function isRustTestStampFresh(repoRoot: string): boolean {
  const stampPath = join(repoRoot, RUST_TEST_STAMP_RELATIVE_PATH);
  if (!existsSync(stampPath)) {
    return false;
  }
  const stamp = parseRustTestStamp(readFileSync(stampPath, "utf8"));
  if (stamp === undefined) {
    return false;
  }
  if (!isRustTestStampCurrent(stamp, computeRustTestFingerprint(repoRoot))) {
    return false;
  }
  return !hasUncommittedRustTestInputChanges(repoRoot, collectRustTestInputFiles(repoRoot));
}

function resolveRepoRoot(): string {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

function runRustTestStamp(command: string | undefined): void {
  const repoRoot = resolveRepoRoot();
  if (command === "begin") {
    beginRustTestStamp(repoRoot);
    return;
  }
  if (command === "write") {
    writeRustTestStamp(repoRoot);
    return;
  }
  if (command === "check") {
    process.exit(isRustTestStampFresh(repoRoot) ? 0 : 1);
  }
  console.error("Usage: node scripts/rust-test-stamp.ts begin|write|check");
  process.exit(2);
}

const isMainModule = typeof process.argv[1] === "string" && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  runRustTestStamp(process.argv[2]);
}
