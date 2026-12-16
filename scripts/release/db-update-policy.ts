import { createHash } from "node:crypto";
import * as v from "valibot";
import { verifyMinisignSignature } from "./minisign-verification.ts";

const POLICY_FORMAT = "urr-db-update-policy/v1";
const targetPlatforms = ["darwin-aarch64", "windows-x86_64"] as const;
export type DbUpdatePlatform = (typeof targetPlatforms)[number];
const hashSchema = v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/));
const artifactSchema = v.strictObject({ name: v.string(), sha256: hashSchema, signature_sha256: hashSchema });
const policySchema = v.strictObject({
  format: v.literal(POLICY_FORMAT),
  version: v.string(),
  platform: v.picklist(targetPlatforms),
  db_schema: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(2_147_483_647)),
  artifacts: v.array(artifactSchema),
});

export const DB_SCHEMA_SOURCE_PATH = "src-tauri/src/infra/db/migration/mod.rs";

export const sourceRequiresDbUpdatePolicy = (packageSource: string): boolean => {
  const parsed = v.parse(v.object({ urrReleaseDbPolicy: v.optional(v.literal(1)) }), JSON.parse(packageSource));
  return parsed.urrReleaseDbPolicy === 1;
};

export const dbSchemaFromSource = (source: string): number => {
  const result = /^pub const LATEST_VERSION: i32 = ([0-9]+);$/m.exec(source);
  return v.parse(policySchema.entries.db_schema, Number(result?.[1]));
};

export const dbUpdatePolicyName = (platform: DbUpdatePlatform): string => `db-update-policy-${platform}.json`;

export const dbUpdatePolicyAssetNames = (): string[] =>
  targetPlatforms.flatMap((platform) => {
    const name = dbUpdatePolicyName(platform);
    return [name, `${name}.sig`];
  });

export const dbUpdateInstallerNames = (version: string, platform: DbUpdatePlatform): string[] =>
  platform === "darwin-aarch64"
    ? [`Ultra.RSS.Reader_${version}_aarch64.app.tar.gz`]
    : [`Ultra.RSS.Reader_${version}_x64_en-US.msi`, `Ultra.RSS.Reader_${version}_x64-setup.exe`];

const sha256 = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

export const buildDbUpdatePolicy = (
  version: string,
  platform: DbUpdatePlatform,
  dbSchema: number,
  asset: (name: string) => Uint8Array,
): v.InferOutput<typeof policySchema> =>
  v.parse(policySchema, {
    format: POLICY_FORMAT,
    version,
    platform,
    db_schema: dbSchema,
    artifacts: dbUpdateInstallerNames(version, platform).map((name) => ({
      name,
      sha256: sha256(asset(name)),
      signature_sha256: sha256(
        Buffer.from(asset(`${name}.sig`))
          .toString("utf8")
          .trim(),
      ),
    })),
  });

export const verifyDbUpdatePolicy = (
  version: string,
  platform: DbUpdatePlatform,
  dbSchema: number,
  publicKey: string,
  asset: (name: string) => Uint8Array,
): void => {
  const policyName = dbUpdatePolicyName(platform);
  const bytes = asset(policyName);
  const signature = Buffer.from(asset(`${policyName}.sig`)).toString("utf8");
  if (bytes.byteLength > 8_192 || signature.length > 8_192) {
    throw new Error(`Oversized updater database policy: ${policyName}`);
  }
  const trustedComment = verifyMinisignSignature(bytes, signature, publicKey);
  if (!trustedComment.split("\t").includes(`version:${version}`)) {
    throw new Error(`Updater database policy signature is not bound to version ${version}: ${policyName}`);
  }
  const actual = v.parse(policySchema, JSON.parse(Buffer.from(bytes).toString("utf8")));
  const expected = buildDbUpdatePolicy(version, platform, dbSchema, asset);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Signed updater database policy does not describe verified release assets: ${policyName}`);
  }
};
