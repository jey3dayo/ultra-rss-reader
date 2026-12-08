import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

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
const isolatedEnvironment = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  XDG_CONFIG_HOME: "/dev/null",
} as const;
const createdDirectories: string[] = [];

function git(cwd: string, args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync("git", ["-c", "core.excludesFile=/dev/null", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...isolatedEnvironment },
  });
  return { status: result.status, stdout: result.stdout };
}

function listTracked(): string[] {
  return git(repoRoot, ["ls-files", "-z"])
    .stdout.split("\0")
    .filter((path) => path !== "");
}

function createIsolatedRepo(gitignores: Readonly<Record<string, string>>): string {
  const directory = mkdtempSync(join(tmpdir(), "gitignore-contract-"));
  createdDirectories.push(directory);
  git(directory, ["init", "--quiet", "--template="]);
  for (const [path, contents] of Object.entries(gitignores)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), contents);
  }
  return directory;
}

function readTrackedGitignores(): Record<string, string> {
  return Object.fromEntries(
    listTracked()
      .filter((path) => path === ".gitignore" || path.endsWith("/.gitignore"))
      .map((path) => [path, readFileSync(join(repoRoot, path), "utf8")]),
  );
}

function isIgnored(repository: string, path: string): boolean {
  return git(repository, ["check-ignore", "--no-index", "-q", path]).status === 0;
}

function findTrackedViolations(tracked: readonly string[]): string[] {
  return tracked.filter(
    (path) => trackedPrefixes.some((prefix) => path.startsWith(prefix)) || trackedFiles.some((file) => path === file),
  );
}

afterAll(() => {
  for (const directory of createdDirectories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("uncommitted artifact paths", () => {
  const isolatedRepo = createIsolatedRepo(readTrackedGitignores());

  it.each(uncommittedPaths)("ignores %s through the tracked .gitignore files", (path) => {
    expect(isIgnored(isolatedRepo, path)).toBe(true);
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
    expect(isIgnored(isolatedRepo, "src/main.tsx")).toBe(false);
  });

  it("reports a path the tracked .gitignore files no longer ignore", () => {
    const repository = createIsolatedRepo({ ".gitignore": "tmp/\n" });

    expect(isIgnored(repository, "src-tauri/gen/schemas/desktop-schema.json")).toBe(false);
  });

  it("is not satisfied by a global excludes file", () => {
    const globalExcludes = join(createIsolatedRepo({}), "global-excludes");
    writeFileSync(globalExcludes, "src-tauri/gen/schemas/\n");
    const globalConfig = join(dirname(globalExcludes), "global-config");
    writeFileSync(globalConfig, `[core]\n\texcludesFile = ${globalExcludes}\n`);
    const previous = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    try {
      const repository = createIsolatedRepo({ ".gitignore": "tmp/\n" });

      expect(isIgnored(repository, "src-tauri/gen/schemas/desktop-schema.json")).toBe(false);
    } finally {
      if (previous === undefined) {
        delete process.env.GIT_CONFIG_GLOBAL;
      } else {
        process.env.GIT_CONFIG_GLOBAL = previous;
      }
    }
  });
});
