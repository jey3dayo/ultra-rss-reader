import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectRustTestInputFiles,
  hashRustTestInputs,
  hasUncommittedRustTestInputChanges,
  isRustTestInputFile,
  isRustTestStampCurrent,
  isRustTestStampFresh,
  parseRustTestStamp,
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

afterEach(() => {
  for (const tempRoot of tempRoots.splice(0)) {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

describe("rust-test-stamp", () => {
  it("collects Rust sources, manifests, and Cargo.lock under src-tauri only", () => {
    const repoRoot = makeRepoRoot({
      "src-tauri/src/lib.rs": "pub fn lib() {}",
      "src-tauri/Cargo.toml": "[package]",
      "src-tauri/Cargo.lock": "version = 4",
      "src-tauri/target/debug/build.rs": "generated",
      "src-tauri/gen/schemas/x.rs": "generated",
      "src-tauri/icons/icon.png": "binary",
      "src/lib.rs": "outside src-tauri",
    });

    expect(collectRustTestInputFiles(repoRoot)).toEqual([
      "src-tauri/Cargo.lock",
      "src-tauri/Cargo.toml",
      "src-tauri/src/lib.rs",
    ]);
  });

  it("matches only Rust input extensions under src-tauri", () => {
    expect(isRustTestInputFile("src-tauri/src/lib.rs")).toBe(true);
    expect(isRustTestInputFile("src-tauri/Cargo.lock")).toBe(true);
    expect(isRustTestInputFile("src-tauri/rustfmt.toml")).toBe(true);
    expect(isRustTestInputFile("src-tauri/target/debug/lib.rs")).toBe(false);
    expect(isRustTestInputFile("src-tauri/gen/schemas/lib.rs")).toBe(false);
    expect(isRustTestInputFile("src-tauri/build.rs.txt")).toBe(false);
    expect(isRustTestInputFile("Cargo.lock")).toBe(false);
  });

  it("changes the input hash when a Rust file or Cargo.lock changes", () => {
    const before = makeRepoRoot({
      "src-tauri/src/lib.rs": "pub fn lib() {}",
      "src-tauri/Cargo.lock": "version = 4",
    });
    const afterSourceChange = makeRepoRoot({
      "src-tauri/src/lib.rs": "pub fn lib() { /* changed */ }",
      "src-tauri/Cargo.lock": "version = 4",
    });
    const afterLockChange = makeRepoRoot({
      "src-tauri/src/lib.rs": "pub fn lib() {}",
      "src-tauri/Cargo.lock": "version = 5",
    });

    const beforeHash = hashRustTestInputs(before, collectRustTestInputFiles(before));
    expect(hashRustTestInputs(afterSourceChange, collectRustTestInputFiles(afterSourceChange))).not.toBe(beforeHash);
    expect(hashRustTestInputs(afterLockChange, collectRustTestInputFiles(afterLockChange))).not.toBe(beforeHash);
  });

  it("accepts a stamp only when both the input hash and rustc version match", () => {
    const stamp: RustTestStamp = { version: 1, inputsHash: "abc", rustcVersion: "rustc 1.0" };
    expect(isRustTestStampCurrent(stamp, "abc", "rustc 1.0")).toBe(true);
    expect(isRustTestStampCurrent(stamp, "def", "rustc 1.0")).toBe(false);
    expect(isRustTestStampCurrent(stamp, "abc", "rustc 2.0")).toBe(false);
    expect(isRustTestStampCurrent(undefined, "abc", "rustc 1.0")).toBe(false);
  });

  it("treats an untracked Rust file as an uncommitted input change", () => {
    const repoRoot = makeRepoRoot({ "src-tauri/src/lib.rs": "pub fn lib() {}" });
    const git = (...args: string[]): void => {
      execFileSync("git", args, { cwd: repoRoot, stdio: "ignore" });
    };
    git("init", "-q");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    git("add", ".");
    git("commit", "-q", "-m", "initial");

    writeRustTestStamp(repoRoot);
    expect(isRustTestStampFresh(repoRoot)).toBe(true);

    const inputFiles = collectRustTestInputFiles(repoRoot);
    expect(hasUncommittedRustTestInputChanges(repoRoot, inputFiles)).toBe(false);

    writeFileSync(join(repoRoot, "src-tauri/src/new.rs"), "pub fn new() {}");
    expect(hasUncommittedRustTestInputChanges(repoRoot, collectRustTestInputFiles(repoRoot))).toBe(true);
    expect(isRustTestStampFresh(repoRoot)).toBe(false);

    writeFileSync(join(repoRoot, "src-tauri/src/lib.rs"), "pub fn lib() { /* edited */ }");
    rmSync(join(repoRoot, "src-tauri/src/new.rs"));
    expect(hasUncommittedRustTestInputChanges(repoRoot, collectRustTestInputFiles(repoRoot))).toBe(true);
  });

  it("rejects malformed or version-mismatched stamps", () => {
    expect(parseRustTestStamp("not json")).toBeUndefined();
    expect(
      parseRustTestStamp(JSON.stringify({ version: 2, inputsHash: "abc", rustcVersion: "rustc 1.0" })),
    ).toBeUndefined();
    expect(
      parseRustTestStamp(JSON.stringify({ version: 1, inputsHash: 1, rustcVersion: "rustc 1.0" })),
    ).toBeUndefined();
    expect(parseRustTestStamp(JSON.stringify({ version: 1, inputsHash: "abc", rustcVersion: "rustc 1.0" }))).toEqual({
      version: 1,
      inputsHash: "abc",
      rustcVersion: "rustc 1.0",
    });
  });
});
