import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DbUpdatePlatform } from "./db-update-policy.ts";
import {
  buildDbUpdatePolicy,
  DB_SCHEMA_SOURCE_PATH,
  dbSchemaFromSource,
  dbUpdatePolicyName,
  sourceRequiresDbUpdatePolicy,
} from "./db-update-policy.ts";
import { bundleRoots, currentAssetContract } from "./lib/artifact-contract.ts";
import { releaseVersion } from "./release-artifact-contract.ts";

const run = (env: Readonly<Record<string, string | undefined>>): void => {
  const contract = currentAssetContract(env);
  const platform = contract.platformKey as DbUpdatePlatform;
  const version = releaseVersion(env.RELEASE_TAG ?? "");
  const packageSource = readFileSync("package.json", "utf8");
  if (!sourceRequiresDbUpdatePolicy(packageSource)) {
    throw new Error("Checked-out source does not define an updater database policy");
  }
  const knownNames = new Map<string, string>();
  for (const root of bundleRoots(contract)) {
    if (!existsSync(root)) continue;
    const entries = readdirSync(root, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const name = entry.name.replaceAll(" ", ".");
      if (!/\.(?:app\.tar\.gz|exe|msi)(?:\.sig)?$/.test(name)) continue;
      if (knownNames.has(name)) throw new Error(`Ambiguous source bundle: ${name}`);
      knownNames.set(name, path.join(entry.parentPath, entry.name));
    }
  }
  const macReleasePackage = `Ultra.RSS.Reader_${version}_aarch64.app.tar.gz`;
  const macLocalPackage = "Ultra.RSS.Reader.app.tar.gz";
  const readAsset = (name: string) => {
    const localName = platform === "darwin-aarch64" ? name.replace(macReleasePackage, macLocalPackage) : name;
    const file = knownNames.get(localName);
    if (!file) throw new Error(`Missing source bundle: ${name}`);
    return readFileSync(file);
  };
  const dbSchema = dbSchemaFromSource(readFileSync(DB_SCHEMA_SOURCE_PATH, "utf8"));
  const policy = buildDbUpdatePolicy(version, platform, dbSchema, readAsset);
  writeFileSync(dbUpdatePolicyName(platform), Buffer.from(`${JSON.stringify(policy)}\n`), { flag: "wx" });
};

run(process.env);
