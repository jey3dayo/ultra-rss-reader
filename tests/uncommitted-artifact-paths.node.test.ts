import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const uncommittedPaths = [
  "src-tauri/gen/schemas/desktop-schema.json",
  "tmp/screenshots/example.png",
  "test-results/e2e/example.png",
  "playwright-report/index.html",
  ".env.keys",
  ".env.local",
] as const;
const trackedPrefixes = ["src-tauri/gen/schemas/", "tmp/", "test-results/", "playwright-report/"] as const;
const trackedFiles = [".env.keys", ".env.local"] as const;

function git(args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync("git", args, { cwd: repoRoot, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout };
}

function listTracked(): string[] {
  return git(["ls-files", "-z"])
    .stdout.split("\0")
    .filter((path) => path !== "");
}

function findTrackedViolations(tracked: readonly string[]): string[] {
  return tracked.filter(
    (path) => trackedPrefixes.some((prefix) => path.startsWith(prefix)) || trackedFiles.some((file) => path === file),
  );
}

describe("uncommitted artifact paths", () => {
  it.each(uncommittedPaths)("ignores %s through .gitignore", (path) => {
    expect(git(["check-ignore", "--no-index", "-q", path]).status).toBe(0);
  });

  it("tracks no generated, temporary, or key file", () => {
    expect(findTrackedViolations(listTracked())).toEqual([]);
  });

  it("lists tracked files", () => {
    expect(listTracked()).toContain("package.json");
  });

  it("reports a tracked generated schema", () => {
    expect(findTrackedViolations(["package.json", "src-tauri/gen/schemas/desktop-schema.json"])).toEqual([
      "src-tauri/gen/schemas/desktop-schema.json",
    ]);
  });

  it("reports a tracked decryption key", () => {
    expect(findTrackedViolations([".env", ".env.keys"])).toEqual([".env.keys"]);
  });

  it("does not ignore a source path", () => {
    expect(git(["check-ignore", "--no-index", "-q", "src/main.tsx"]).status).toBe(1);
  });
});
