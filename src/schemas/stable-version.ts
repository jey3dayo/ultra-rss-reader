import * as v from "valibot";

const STABLE_SEMVER_VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export const StableVersionSchema = v.pipe(v.string(), v.trim(), v.regex(STABLE_SEMVER_VERSION_PATTERN));

export function parseLaunchVersion(raw: string | null): string | null {
  if (!raw || raw.length > 128) return null;
  const result = v.safeParse(StableVersionSchema, raw);
  return result.success ? result.output : null;
}
