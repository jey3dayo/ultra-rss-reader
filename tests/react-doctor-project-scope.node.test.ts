import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type AstRecord, staticStringOf, walkAst } from "@tests/helpers/ts-source-scan";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();

function hasProjectScope(tokens: readonly string[]): boolean {
  return tokens.some((token, index) => token === "--project" && tokens[index + 1] === ".");
}

const INFORMATIONAL_FLAGS = new Set(["--version", "-v", "-V", "--help", "-h"]);
const NON_SCAN_SUBCOMMANDS = new Set(["why", "rules"]);

function isScanInvocation(tokens: readonly string[]): boolean {
  const afterBinary = tokens.slice(tokens.indexOf("react-doctor") + 1);
  if (afterBinary.some((token) => INFORMATIONAL_FLAGS.has(token))) {
    return false;
  }
  const firstPositional = afterBinary.find((token) => !token.startsWith("-"));
  return firstPositional === undefined || !NON_SCAN_SUBCOMMANDS.has(firstPositional);
}

function isAstRecord(value: unknown): value is AstRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectReactDoctorArgumentLists(source: string): string[][] {
  const lists: string[][] = [];
  walkAst(parseAst(source, { lang: "ts" }), (node) => {
    if (node.type !== "ArrayExpression" || !Array.isArray(node.elements)) {
      return;
    }
    const tokens = node.elements.map((element) => (isAstRecord(element) ? staticStringOf(element) : null));
    if (tokens.includes("react-doctor")) {
      lists.push(tokens.filter((token): token is string => token !== null));
    }
  });
  return lists;
}

function readPinnedScanCommands(): string[] {
  const pin: unknown = JSON.parse(readFileSync(join(repoRoot, "scripts/quality/react-doctor-pin.json"), "utf8"));
  return [pin].flatMap((value) =>
    isAstRecord(value)
      ? [value.scanCommand, value.auditScanCommand].map((command) => (typeof command === "string" ? command : ""))
      : [],
  );
}

describe("React Doctor scan scope", () => {
  const argumentLists = collectReactDoctorArgumentLists(
    readFileSync(join(repoRoot, "scripts/quality/react-doctor.ts"), "utf8"),
  ).filter(isScanInvocation);

  it("finds the react-doctor invocation the task runs", () => {
    expect(argumentLists).toHaveLength(1);
  });

  it("passes --project . to the react-doctor invocation", () => {
    expect(argumentLists.filter((tokens) => !hasProjectScope(tokens))).toEqual([]);
  });

  it("pins scan commands that carry --project .", () => {
    const commands = readPinnedScanCommands();

    expect(commands).toHaveLength(2);
    expect(commands.every((command) => command.startsWith("react-doctor "))).toBe(true);
    expect(
      commands
        .filter((command) => isScanInvocation(command.split(" ")))
        .filter((command) => !hasProjectScope(command.split(" "))),
    ).toEqual([]);
  });

  it("reports an invocation without --project .", () => {
    const source = 'spawnSync("pnpm", ["exec", "react-doctor", ".", "--verbose"]);';

    expect(
      collectReactDoctorArgumentLists(source)
        .filter(isScanInvocation)
        .filter((tokens) => !hasProjectScope(tokens)),
    ).toHaveLength(1);
  });

  it("does not treat a version or help call as a scan", () => {
    expect(isScanInvocation(["exec", "react-doctor", "--version"])).toBe(false);
    expect(isScanInvocation(["exec", "react-doctor", "-v"])).toBe(false);
    expect(isScanInvocation(["exec", "react-doctor", "--help"])).toBe(false);
    expect(isScanInvocation(["exec", "react-doctor", "why", "src/a.ts:1:1"])).toBe(false);
  });

  it("does not require --project . on a version call", () => {
    const source = 'spawnSync("pnpm", ["exec", "react-doctor", "--version"]);';

    expect(collectReactDoctorArgumentLists(source).filter(isScanInvocation)).toEqual([]);
  });

  it("treats a target-carrying call as a scan", () => {
    expect(isScanInvocation(["exec", "react-doctor", ".", "--verbose"])).toBe(true);
    expect(isScanInvocation(["exec", "react-doctor", "src", "--json"])).toBe(true);
  });

  it("does not accept --project pointing elsewhere", () => {
    expect(hasProjectScope(["react-doctor", ".", "--project", "apm_modules"])).toBe(false);
  });
});
