import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const RUST_TEST_STAMP_RELATIVE_PATH = "tmp/.rust-test-stamp.json";

export type RustTestStamp = {
  version: 1;
  inputsHash: string;
  rustcVersion: string;
};

const RUST_INPUT_ROOT = "src-tauri";
const EXCLUDED_DIRECTORY_NAMES = new Set(["target", "gen"]);

export function isRustTestInputFile(relativePath: string): boolean {
  const normalizedPath = relativePath.split(sep).join("/");
  if (!normalizedPath.startsWith(`${RUST_INPUT_ROOT}/`)) {
    return false;
  }
  const segments = normalizedPath.split("/");
  if (segments.some((segment) => EXCLUDED_DIRECTORY_NAMES.has(segment))) {
    return false;
  }
  return normalizedPath.endsWith(".rs") || normalizedPath.endsWith(".toml") || normalizedPath.endsWith("Cargo.lock");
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

  const root = join(repoRoot, RUST_INPUT_ROOT);
  if (existsSync(root)) {
    walk(root);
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

export function parseRustTestStamp(raw: string): RustTestStamp | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return undefined;
    }
    const candidate = parsed as Partial<RustTestStamp>;
    if (
      candidate.version === 1 &&
      typeof candidate.inputsHash === "string" &&
      typeof candidate.rustcVersion === "string"
    ) {
      return { version: 1, inputsHash: candidate.inputsHash, rustcVersion: candidate.rustcVersion };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function isRustTestStampCurrent(
  stamp: RustTestStamp | undefined,
  currentInputsHash: string,
  currentRustcVersion: string,
): boolean {
  return stamp !== undefined && stamp.inputsHash === currentInputsHash && stamp.rustcVersion === currentRustcVersion;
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

export function buildRustTestStamp(repoRoot: string): RustTestStamp {
  const inputFiles = collectRustTestInputFiles(repoRoot);
  return {
    version: 1,
    inputsHash: hashRustTestInputs(repoRoot, inputFiles),
    rustcVersion: readRustcVersion(),
  };
}

export function writeRustTestStamp(repoRoot: string): void {
  const stampPath = join(repoRoot, RUST_TEST_STAMP_RELATIVE_PATH);
  mkdirSync(dirname(stampPath), { recursive: true });
  writeFileSync(stampPath, `${JSON.stringify(buildRustTestStamp(repoRoot), null, 2)}\n`);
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
  const inputFiles = collectRustTestInputFiles(repoRoot);
  if (!isRustTestStampCurrent(stamp, hashRustTestInputs(repoRoot, inputFiles), readRustcVersion())) {
    return false;
  }
  return !hasUncommittedRustTestInputChanges(repoRoot, inputFiles);
}

function resolveRepoRoot(): string {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

function runRustTestStamp(command: string | undefined): void {
  const repoRoot = resolveRepoRoot();
  if (command === "write") {
    writeRustTestStamp(repoRoot);
    return;
  }
  if (command === "check") {
    process.exit(isRustTestStampFresh(repoRoot) ? 0 : 1);
  }
  console.error("Usage: node scripts/rust-test-stamp.ts write|check");
  process.exit(2);
}

const isMainModule = typeof process.argv[1] === "string" && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  runRustTestStamp(process.argv[2]);
}
