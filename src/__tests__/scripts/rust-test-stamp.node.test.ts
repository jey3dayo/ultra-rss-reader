import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  beginRustTestStamp,
  collectRustTestInputFiles,
  hashRustTestInputs,
  hasUncommittedRustTestInputChanges,
  isRustTestInputFile,
  isRustTestStampCurrent,
  isRustTestStampFresh,
  parseRustTestStamp,
  RUST_TEST_STAMP_RELATIVE_PATH,
  type RustTestFingerprint,
  type RustTestStamp,
  writeRustTestStamp,
} from "../../../scripts/rust-test-stamp.ts";

const tempRoots: string[] = [];

function makeRepoRoot(files: Record<string, string>): string {
  const repoRoot = mkdtempSync(join(tmpdir(), "rust-test-stamp-"));
  tempRoots.push(repoRoot);
  for (const [relativePath, contents] of Object.entries(files)) {
    const absolutePath = join(repoRoot, relativePath);
    mkdirSync(join(absolutePath, ".."), { recursive: true });
    writeFileSync(absolutePath, contents);
  }
  return repoRoot;
}

function initGitRepo(repoRoot: string): void {
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: repoRoot, stdio: "ignore" });
  };
  git("init", "-q");
  git("add", ".");
  git("-c", "user.email=test@example.com", "-c", "user.name=Test", "commit", "-q", "-m", "initial");
}

afterEach(() => {
  for (const tempRoot of tempRoots.splice(0)) {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

describe("rust-test-stamp", () => {
  it("collects sources, manifests, migrations, config, fixtures, and docs, excluding build artifacts", () => {
    const repoRoot = makeRepoRoot({
      "src-tauri/src/lib.rs": "pub fn lib() {}",
      "src-tauri/Cargo.toml": "[package]",
      "src-tauri/Cargo.lock": "version = 4",
      "src-tauri/migrations/V1__initial.sql": "select 1;",
      "src-tauri/tauri.conf.json": "{}",
      "src-tauri/capabilities/default.json": "{}",
      "src-tauri/target/debug/build.rs": "generated",
      "src-tauri/gen/schemas/x.rs": "generated",
      "src-tauri/icons/icon.png": "binary",
      "tests/fixtures/opml/sample.opml": "<opml />",
      "docs/incident-runbook.md": "# runbook",
      "src/lib.rs": "outside input roots",
    });

    expect(collectRustTestInputFiles(repoRoot)).toEqual([
      "docs/incident-runbook.md",
      "src-tauri/Cargo.lock",
      "src-tauri/Cargo.toml",
      "src-tauri/capabilities/default.json",
      "src-tauri/icons/icon.png",
      "src-tauri/migrations/V1__initial.sql",
      "src-tauri/src/lib.rs",
      "src-tauri/tauri.conf.json",
      "tests/fixtures/opml/sample.opml",
    ]);
  });

  it("matches only files under the input roots outside excluded directories", () => {
    expect(isRustTestInputFile("src-tauri/migrations/V1__initial.sql")).toBe(true);
    expect(isRustTestInputFile("src-tauri/capabilities/default.json")).toBe(true);
    expect(isRustTestInputFile("tests/fixtures/opml/sample.opml")).toBe(true);
    expect(isRustTestInputFile("docs/incident-runbook.md")).toBe(true);
    expect(isRustTestInputFile("src-tauri/target/debug/lib.rs")).toBe(false);
    expect(isRustTestInputFile("src-tauri/gen/schemas/lib.rs")).toBe(false);
    expect(isRustTestInputFile("src-tauri/icons/icon.png")).toBe(true);
    expect(isRustTestInputFile("Cargo.lock")).toBe(false);
    expect(isRustTestInputFile("src/lib.rs")).toBe(false);
  });

  it("changes the input hash when a Rust file, migration, fixture, or Cargo.lock changes", () => {
    const baseFiles = {
      "src-tauri/src/lib.rs": "pub fn lib() {}",
      "src-tauri/migrations/V1__initial.sql": "select 1;",
      "tests/fixtures/opml/sample.opml": "<opml />",
      "src-tauri/Cargo.lock": "version = 4",
    };
    const before = makeRepoRoot(baseFiles);
    const variants = [
      { "src-tauri/src/lib.rs": "pub fn lib() { /* changed */ }" },
      { "src-tauri/migrations/V1__initial.sql": "select 2;" },
      { "tests/fixtures/opml/sample.opml": "<opml changed />" },
      { "src-tauri/Cargo.lock": "version = 5" },
    ];
    const beforeHash = hashRustTestInputs(before, collectRustTestInputFiles(before));
    for (const change of variants) {
      const variant = makeRepoRoot({ ...baseFiles, ...change });
      expect(hashRustTestInputs(variant, collectRustTestInputFiles(variant))).not.toBe(beforeHash);
    }
  });

  it("accepts a stamp when input hash and rustc version match, regardless of HEAD", () => {
    const current: RustTestFingerprint = { inputsHash: "abc", rustcVersion: "rustc 1.0", headSha: "deadbeef" };
    const stamp: RustTestStamp = { version: 1, ...current };
    expect(isRustTestStampCurrent(stamp, current)).toBe(true);
    expect(isRustTestStampCurrent(stamp, { ...current, inputsHash: "def" })).toBe(false);
    expect(isRustTestStampCurrent(stamp, { ...current, rustcVersion: "rustc 2.0" })).toBe(false);
    expect(isRustTestStampCurrent(stamp, { ...current, headSha: "cafef00d" })).toBe(true);
    expect(isRustTestStampCurrent(undefined, current)).toBe(false);
  });

  it("rejects malformed or version-mismatched stamps", () => {
    expect(parseRustTestStamp("not json")).toBeUndefined();
    expect(
      parseRustTestStamp(
        JSON.stringify({ version: 2, inputsHash: "abc", rustcVersion: "rustc 1.0", headSha: "deadbeef" }),
      ),
    ).toBeUndefined();
    expect(
      parseRustTestStamp(JSON.stringify({ version: 1, inputsHash: 1, rustcVersion: "rustc 1.0", headSha: "x" })),
    ).toBeUndefined();
    expect(
      parseRustTestStamp(JSON.stringify({ version: 1, inputsHash: "abc", rustcVersion: "rustc 1.0" })),
    ).toBeUndefined();
    expect(
      parseRustTestStamp(JSON.stringify({ version: 1, inputsHash: "abc", rustcVersion: "rustc 1.0", headSha: "x" })),
    ).toEqual({ version: 1, inputsHash: "abc", rustcVersion: "rustc 1.0", headSha: "x" });
  });

  // Windows CI runners spawn git/rustc slowly, so the default 15s timeout is too tight here.
  it("writes a stamp only when begin and write see the same fingerprint", { timeout: 60_000 }, () => {
    const repoRoot = makeRepoRoot({ "src-tauri/src/lib.rs": "pub fn lib() {}" });
    initGitRepo(repoRoot);
    const stampPath = join(repoRoot, RUST_TEST_STAMP_RELATIVE_PATH);

    writeRustTestStamp(repoRoot);
    expect(existsSync(stampPath)).toBe(false);

    beginRustTestStamp(repoRoot);
    writeRustTestStamp(repoRoot);
    expect(existsSync(stampPath)).toBe(true);
    expect(isRustTestStampFresh(repoRoot)).toBe(true);

    rmSync(stampPath);
    beginRustTestStamp(repoRoot);
    writeFileSync(join(repoRoot, "src-tauri/src/lib.rs"), "pub fn lib() { /* changed mid-run */ }");
    writeRustTestStamp(repoRoot);
    expect(existsSync(stampPath)).toBe(false);
  });

  // Same subprocess cost as the stamp-writing test above.
  it("treats an untracked Rust file as an uncommitted input change", { timeout: 60_000 }, () => {
    const repoRoot = makeRepoRoot({ "src-tauri/src/lib.rs": "pub fn lib() {}" });
    initGitRepo(repoRoot);

    beginRustTestStamp(repoRoot);
    writeRustTestStamp(repoRoot);
    expect(isRustTestStampFresh(repoRoot)).toBe(true);
    expect(hasUncommittedRustTestInputChanges(repoRoot, collectRustTestInputFiles(repoRoot))).toBe(false);

    writeFileSync(join(repoRoot, "src-tauri/src/new.rs"), "pub fn new() {}");
    expect(hasUncommittedRustTestInputChanges(repoRoot, collectRustTestInputFiles(repoRoot))).toBe(true);
    expect(isRustTestStampFresh(repoRoot)).toBe(false);

    writeFileSync(join(repoRoot, "src-tauri/src/lib.rs"), "pub fn lib() { /* edited */ }");
    rmSync(join(repoRoot, "src-tauri/src/new.rs"));
    expect(hasUncommittedRustTestInputChanges(repoRoot, collectRustTestInputFiles(repoRoot))).toBe(true);
  });
});
