import { readFileSync } from "node:fs";

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const miseToml = readFileSync("mise.toml", "utf8");

const expectedNode = packageJson.engines?.node;
const expectedPnpm = packageJson.engines?.pnpm;
const packageManagerPnpm = packageJson.packageManager?.match(/^pnpm@(.+)$/)?.[1];
const miseNode = miseToml.match(/^node = "([^"]+)"$/m)?.[1];
const miseIdiomaticPnpm = /^idiomatic_version_file_enable_tools = \[[^\]]*"pnpm"[^\]]*\]$/m.test(miseToml);
const miseNcu = miseToml.match(/^"npm:npm-check-updates" = "([^"]+)"$/m)?.[1];
const expectedNcu = "22.2.9";

const parseVersion = (value: string): number[] | undefined => {
  const parts = value.split(".").map(Number);
  return parts.every((part) => Number.isInteger(part) && part >= 0) ? parts : undefined;
};

const compareVersions = (a: number[], b: number[]): number => {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const satisfiesRange = (version: string, range: string): boolean => {
  const parsedVersion = parseVersion(version);
  if (!parsedVersion) return false;
  return range.split(/\s+/).every((comparator) => {
    const match = comparator.match(/^(>=|<=|>|<|=)?(.+)$/);
    const parsedBound = match ? parseVersion(match[2]) : undefined;
    if (!match || !parsedBound) return false;
    const diff = compareVersions(parsedVersion, parsedBound);
    switch (match[1] ?? "=") {
      case ">=":
        return diff >= 0;
      case "<=":
        return diff <= 0;
      case ">":
        return diff > 0;
      case "<":
        return diff < 0;
      default:
        return diff === 0;
    }
  });
};

const failures: string[] = [];
if (!expectedNode || !expectedPnpm || !packageManagerPnpm) {
  failures.push("package.json must define engines.node, engines.pnpm, and packageManager pnpm@version");
}
if (!miseNode) {
  failures.push("mise.toml must pin tools.node");
} else if (expectedNode && !satisfiesRange(miseNode, expectedNode)) {
  failures.push(
    `Node version drift: mise.toml tools.node=${miseNode} does not satisfy package.json engines.node=${expectedNode}`,
  );
}
if (expectedPnpm !== packageManagerPnpm) {
  failures.push(`pnpm version drift: engines.pnpm=${expectedPnpm} packageManager=${packageManagerPnpm}`);
}
if (!miseIdiomaticPnpm) {
  failures.push(
    "mise.toml must enable idiomatic_version_file_enable_tools for pnpm so mise reads pnpm from package.json packageManager",
  );
}
if (miseNcu !== expectedNcu) {
  failures.push(`ncu version drift: expected ${expectedNcu} mise.toml=${miseNcu}`);
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(
  `toolchain contract ok: node ${miseNode} (engines ${expectedNode}), pnpm ${expectedPnpm}, ncu ${expectedNcu}`,
);
