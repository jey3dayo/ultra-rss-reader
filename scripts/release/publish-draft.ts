import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { draftFingerprint, resolveDraftReleaseFromResponse } from "./lib/verification-helpers.ts";
import { ghJson } from "./lib/verification-io.ts";
import { releaseVersion } from "./release-artifact-contract.ts";

const updateRelease = (id: number, payload: string): void => {
  const result = spawnSync("gh", ["api", "--method", "PATCH", `repos/{owner}/{repo}/releases/${id}`, "--input", "-"], {
    input: payload,
    stdio: ["pipe", "ignore", "ignore"],
  });
  if (result.error || result.status !== 0) {
    throw new Error("Release publication failed or is uncertain; inspect the release before retrying");
  }
};

export const publishDraft = (argv: readonly string[], requestJson = ghJson, update = updateRelease): void => {
  const [tag, fingerprint] = argv;
  if (argv.length !== 2 || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    throw new Error("Usage: node scripts/release/publish-draft.ts <tag> <draft_sha256 from verify-draft-release>");
  }
  const prerelease = releaseVersion(tag).split("+")[0].includes("-");
  const draft = resolveDraftReleaseFromResponse(tag, requestJson);
  if (draft.isPrerelease !== prerelease || draftFingerprint(draft) !== fingerprint) {
    throw new Error("Draft changed since verification; review and verify the draft again");
  }
  update(draft.id, JSON.stringify({ body: draft.body, draft: false, prerelease, make_latest: String(!prerelease) }));
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    publishDraft(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Draft publication failed");
    process.exitCode = 1;
  }
}
