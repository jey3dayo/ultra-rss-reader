import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { isMap, isSeq, parseDocument } from "yaml";
import {
  CHECKSUM_ASSETS_LIST,
  DEPENDENCY_PROVENANCE_ASSETS_LIST,
  RELEASE_PROVENANCE_ASSETS_LIST,
  RELEASE_PROVENANCE_DIR,
} from "../scripts/release/lib/release-provenance.ts";
import { expectedReleaseAssetNames } from "../scripts/release/release-artifact-contract.ts";
import { runArtifactWorkflow } from "../scripts/release/workflows/artifacts.ts";
import {
  addDirectory,
  addFile,
  createFakeArtifactWorkflowIO,
  expectProcessExit,
} from "./helpers/artifact-workflow-fixture.ts";

const SOURCE_SHA = "a".repeat(40);
const VERSION = "1.2.3";
const RELEASE_ENV = {
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: `refs/tags/v${VERSION}`,
  GITHUB_REF_NAME: `v${VERSION}`,
  GITHUB_REPOSITORY: "fixture/ultra-rss-reader",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_RUN_ID: "123456",
  GITHUB_SERVER_URL: "https://github.example.test",
  GITHUB_WORKFLOW: "Release",
  RELEASE_TAG: `v${VERSION}`,
  RUNNER_OS: "macOS",
};

const publishedCoreAssets = [
  {
    runnerOs: "macOS",
    bundleUpdater: "Ultra RSS Reader.app.tar.gz",
    tauriAssets: [
      `Ultra.RSS.Reader_${VERSION}_aarch64.dmg`,
      `Ultra.RSS.Reader_${VERSION}_aarch64.app.tar.gz`,
      `Ultra.RSS.Reader_${VERSION}_aarch64.app.tar.gz.sig`,
    ],
    helperAssets: [
      "Ultra.RSS.Reader.app.tar.gz.sha256",
      "cargo-licenses-darwin-aarch64.json",
      "pnpm-licenses-darwin-aarch64.json",
      "release-provenance-darwin-aarch64.json",
    ],
  },
  {
    runnerOs: "Windows",
    bundleUpdater: `Ultra RSS Reader_${VERSION}_x64-setup.exe`,
    tauriAssets: [
      `Ultra.RSS.Reader_${VERSION}_x64-setup.exe`,
      `Ultra.RSS.Reader_${VERSION}_x64-setup.exe.sig`,
      `Ultra.RSS.Reader_${VERSION}_x64_en-US.msi`,
      `Ultra.RSS.Reader_${VERSION}_x64_en-US.msi.sig`,
    ],
    helperAssets: [
      `Ultra.RSS.Reader_${VERSION}_x64-setup.exe.sha256`,
      "cargo-licenses-windows-x86_64.json",
      "pnpm-licenses-windows-x86_64.json",
      "release-provenance-windows-x86_64.json",
    ],
  },
];

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

describe("published release asset names", () => {
  it("expects the 16 core assets observed in v0.67.56 with the requested version", () => {
    const publishedNames = [
      "latest.json",
      ...publishedCoreAssets.flatMap(({ tauriAssets, helperAssets }) => [...tauriAssets, ...helperAssets]),
    ];

    expect(expectedReleaseAssetNames(RELEASE_ENV.RELEASE_TAG).toSorted()).toEqual(publishedNames.toSorted());
  });

  it("keeps the release bundle and upload inputs used for the published asset names", () => {
    const base = parseDocument(readFileSync("src-tauri/tauri.conf.json", "utf8"));
    const overlay = parseDocument(readFileSync("src-tauri/tauri.release.conf.json", "utf8"));
    const workflowSource = readFileSync(".github/workflows/release.yml", "utf8");
    const workflow = parseDocument(workflowSource);
    expect([...base.errors, ...overlay.errors, ...workflow.errors]).toEqual([]);

    if (overlay.has("version")) {
      const packageVersion = parseDocument(readFileSync("package.json", "utf8")).get("version");
      expect(overlay.get("version"), "tauri.release.conf.json version must match package.json").toBe(packageVersion);
    }
    expect(overlay.get("productName") ?? base.get("productName")).toBe("Ultra RSS Reader");
    expect(overlay.getIn(["bundle", "active"]) ?? base.getIn(["bundle", "active"])).toBe(true);
    expect(overlay.getIn(["bundle", "targets"]) ?? base.getIn(["bundle", "targets"])).toBe("all");
    expect(overlay.getIn(["bundle", "createUpdaterArtifacts"])).toBe(true);
    const wixLanguagePath = ["bundle", "windows", "wix", "language"];
    expect(overlay.getIn(wixLanguagePath) ?? base.getIn(wixLanguagePath) ?? "en-US").toBe("en-US");

    const releaseSteps = workflow.getIn(["jobs", "release", "steps"]);
    if (!isSeq(releaseSteps)) {
      throw new Error("Release workflow is missing its release steps");
    }
    const steps = releaseSteps.items.filter(isMap);
    const tauriBuild = steps.find((step) => step.get("id") === "tauri-build");
    if (!tauriBuild) {
      throw new Error("Release workflow is missing the tauri-build step");
    }
    expect(tauriBuild.get("uses")).toMatch(/^tauri-apps\/tauri-action@/);
    expect(tauriBuild.getIn(["with", "args"])).toBe(
      `--config src-tauri/tauri.release.conf.json \${{ matrix.args }} \${{ matrix.direct_mcp && '--features local-mcp-preview,local-mcp-direct' || '' }} --ci`,
    );
    expect(tauriBuild.getIn(["with", "releaseAssetNamePattern"])).toBeUndefined();
    expect(tauriBuild.getIn(["with", "uploadPlainBinary"]) ?? false).toBe(false);
    const updaterEnabled = `\${{ matrix.updater_enabled }}`;
    expect(tauriBuild.getIn(["with", "uploadUpdaterJson"])).toBe(updaterEnabled);
    expect(tauriBuild.getIn(["with", "uploadUpdaterSignatures"])).toBe(updaterEnabled);
    expect(
      steps
        .map((step) => step.get("run"))
        .filter((run) => typeof run === "string")
        .join("\n")
        .split("\n"),
    ).toEqual(
      expect.arrayContaining([
        "node ./scripts/release/artifacts.ts generate-updater-checksums",
        "node ./scripts/release/artifacts.ts generate-dependency-provenance",
        "node ./scripts/release/artifacts.ts generate-release-provenance",
        "node ./scripts/release/artifacts.ts upload-updater-checksums",
        "node ./scripts/release/artifacts.ts upload-release-provenance",
      ]),
    );

    const coreMatrix = /^\s*matrix='([^']+)'$/m.exec(workflowSource)?.[1];
    if (!coreMatrix) {
      throw new Error("Release workflow is missing the core build matrix");
    }
    expect(JSON.parse(`${coreMatrix}]}`)).toEqual({
      include: [
        expect.objectContaining({
          platform: "macos-latest",
          args: "--target aarch64-apple-darwin",
          updater_enabled: true,
          direct_mcp: true,
        }),
        expect.objectContaining({ platform: "windows-latest", args: "", updater_enabled: true, direct_mcp: true }),
      ],
    });
    expect(workflowSource).toMatch(/"platform":"ubuntu-24\.04"[^}]*"direct_mcp":false/u);
    const storeMsixWorkflow = readFileSync(".github/workflows/store-msix.yml", "utf8");
    expect(storeMsixWorkflow).toMatch(/pnpm tauri build[^\n]*--features local-mcp-preview,local-mcp-direct/u);
    expect(storeMsixWorkflow).toMatch(
      /cargo build[^\n]*--features local-mcp-preview,local-mcp-direct[^\n]*--bin urr-mcp/u,
    );
    expect(storeMsixWorkflow).toMatch(/Copy-Item src-tauri\\target\\release\\urr-mcp\.exe dist-msix\\/u);
    expect(storeMsixWorkflow).toMatch(/GetEntry\("urr-mcp\.exe"\)/u);
  });

  it.each(publishedCoreAssets)(
    "generates and uploads the $runnerOs checksum and provenance names",
    ({ runnerOs, bundleUpdater, helperAssets }) => {
      const fake = createFakeArtifactWorkflowIO();
      const env = { ...RELEASE_ENV, RUNNER_OS: runnerOs };
      const bundleRoot = "src-tauri/target/release/bundle";
      addDirectory(fake, bundleRoot, [{ isDirectory: false, name: bundleUpdater }]);
      addFile(fake, path.join(bundleRoot, bundleUpdater), "updater asset");
      addFile(fake, "package.json", JSON.stringify({ version: VERSION }));
      addFile(fake, "tmp/dependency-licenses/pnpm-licenses.json", "{}");
      addFile(fake, "tmp/dependency-licenses/cargo-licenses.json", "{}");
      fake.gitOutputs.set("rev-parse HEAD", SOURCE_SHA);
      fake.gitOutputs.set(`rev-parse refs/tags/${env.RELEASE_TAG}^{}`, SOURCE_SHA);
      fake.gitOutputs.set(`log -1 --format=%s ${SOURCE_SHA}`, "release fixture (#123)");

      runArtifactWorkflow("generate-updater-checksums", env, fake.io);
      runArtifactWorkflow("generate-dependency-provenance", env, fake.io);
      runArtifactWorkflow("generate-release-provenance", env, fake.io);
      expect(expectProcessExit(() => runArtifactWorkflow("upload-updater-checksums", env, fake.io))).toBe(0);
      expect(expectProcessExit(() => runArtifactWorkflow("upload-release-provenance", env, fake.io))).toBe(0);

      const uploadNames = fake.uploads.flatMap(({ assets }) =>
        assets.map((asset) => path.basename(asset).replaceAll(" ", ".")),
      );
      expect(uploadNames.toSorted()).toEqual(helperAssets.toSorted());
    },
  );
});

describe("release artifacts workflow", () => {
  it("writes the updater checksum sidecar and asset list from the bundle file", () => {
    const fake = createFakeArtifactWorkflowIO();
    const bundleRoot = "src-tauri/target/release/bundle";
    const bundleDirectory = path.join(bundleRoot, "macos");
    const assetName = "Ultra RSS Reader.app.tar.gz";
    const assetPath = path.join(bundleDirectory, assetName);
    const assetBytes = Buffer.from("isolated updater asset\n");
    addDirectory(fake, bundleRoot, [{ isDirectory: true, name: "macos" }]);
    addDirectory(fake, bundleDirectory, [{ isDirectory: false, name: assetName }]);
    fake.files.set(assetPath, assetBytes);

    runArtifactWorkflow("generate-updater-checksums", { RUNNER_OS: "macOS" }, fake.io);

    expect(fake.files.get(`${assetPath}.sha256`)?.toString()).toBe(`${sha256(assetBytes)}  ${assetName}\n`);
    expect(fake.files.get(CHECKSUM_ASSETS_LIST)?.toString()).toBe(`${assetPath}.sha256\n`);
  });

  it("writes the provenance JSON and asset list through injected Git and file IO", () => {
    const fake = createFakeArtifactWorkflowIO();
    const assetName = "Ultra RSS Reader.app.tar.gz";
    const checksumAssetPath = `src-tauri/target/${assetName}.sha256`;
    const artifactBytes = Buffer.from("isolated release artifact\n");
    addFile(fake, "package.json", '{"type":"module","version":"1.2.3"}\n');
    addFile(fake, CHECKSUM_ASSETS_LIST, `${checksumAssetPath}\n`);
    addFile(fake, checksumAssetPath, `${sha256(artifactBytes)}  ${assetName}\n`);
    addFile(
      fake,
      DEPENDENCY_PROVENANCE_ASSETS_LIST,
      `${RELEASE_PROVENANCE_DIR}/pnpm-licenses-darwin-aarch64.json\n${RELEASE_PROVENANCE_DIR}/cargo-licenses-darwin-aarch64.json\n`,
    );
    fake.gitOutputs.set("rev-parse HEAD", SOURCE_SHA);
    fake.gitOutputs.set(`rev-parse refs/tags/${RELEASE_ENV.RELEASE_TAG}^{}`, SOURCE_SHA);
    fake.gitOutputs.set(`log -1 --format=%s ${SOURCE_SHA}`, "release fixture (#123)");

    runArtifactWorkflow("generate-release-provenance", RELEASE_ENV, fake.io);

    const recordPath = `${RELEASE_PROVENANCE_DIR}/release-provenance-darwin-aarch64.json`;
    const parsed: unknown = JSON.parse(Buffer.from(fake.files.get(recordPath) ?? []).toString("utf8"));
    if (!isRecord(parsed) || !isRecord(parsed.artifact) || !isRecord(parsed.source) || !isRecord(parsed.workflow)) {
      throw new Error("release provenance record is missing expected fields");
    }
    expect(parsed.artifact.name).toBe(assetName);
    expect(parsed.artifact.sha256).toBe(sha256(artifactBytes));
    expect(parsed.source.commitSha).toBe(SOURCE_SHA);
    expect(parsed.source.tagTargetSha).toBe(SOURCE_SHA);
    expect(parsed.workflow.runUrl).toBe("https://github.example.test/fixture/ultra-rss-reader/actions/runs/123456");
    expect(fake.files.get(RELEASE_PROVENANCE_ASSETS_LIST)?.toString()).toBe(`${recordPath}\n`);
  });

  it("rejects provenance when the tag target SHA differs from the current source", () => {
    const fake = createFakeArtifactWorkflowIO();
    const tagTargetSha = "b".repeat(40);
    const assetName = "Ultra RSS Reader.app.tar.gz";
    const checksumAssetPath = `src-tauri/target/${assetName}.sha256`;
    const artifactBytes = Buffer.from("isolated release artifact\n");
    addFile(fake, "package.json", '{"type":"module","version":"1.2.3"}\n');
    addFile(fake, CHECKSUM_ASSETS_LIST, `${checksumAssetPath}\n`);
    addFile(fake, checksumAssetPath, `${sha256(artifactBytes)}  ${assetName}\n`);
    addFile(
      fake,
      DEPENDENCY_PROVENANCE_ASSETS_LIST,
      `${RELEASE_PROVENANCE_DIR}/pnpm-licenses-darwin-aarch64.json\n${RELEASE_PROVENANCE_DIR}/cargo-licenses-darwin-aarch64.json\n`,
    );
    fake.gitOutputs.set("rev-parse HEAD", SOURCE_SHA);
    fake.gitOutputs.set(`rev-parse refs/tags/${RELEASE_ENV.RELEASE_TAG}^{}`, tagTargetSha);
    fake.gitOutputs.set(`log -1 --format=%s ${SOURCE_SHA}`, "release fixture (#123)");

    expect(() => runArtifactWorkflow("generate-release-provenance", RELEASE_ENV, fake.io)).toThrow(
      `release provenance source ${SOURCE_SHA} does not match tag target ${tagTargetSha}`,
    );
  });

  it("uses the release signing commands and skips Gatekeeper without Apple notarization credentials", () => {
    const fake = createFakeArtifactWorkflowIO();
    const bundleRoot = "src-tauri/target/release/bundle";
    const appDirectory = path.join(bundleRoot, "macos", "Ultra RSS Reader.app");
    addDirectory(fake, bundleRoot, [{ isDirectory: true, name: "macos" }]);
    addDirectory(fake, path.join(bundleRoot, "macos"), [{ isDirectory: true, name: "Ultra RSS Reader.app" }]);
    addDirectory(fake, appDirectory);

    runArtifactWorkflow("validate-macos-app-signature", { RUNNER_OS: "macOS" }, fake.io);

    expect(fake.verifications).toEqual([
      {
        args: ["--verify", "--deep", "--strict", "--verbose=2", appDirectory],
        command: "codesign",
      },
    ]);
    expect(fake.logs).toContain(
      "Skipping Gatekeeper notarization assessment because Apple notarization credentials are not configured",
    );
  });

  it("runs the Gatekeeper assessment only when all Apple credential fields are configured", () => {
    const fake = createFakeArtifactWorkflowIO();
    const bundleRoot = "src-tauri/target/release/bundle";
    const appDirectory = path.join(bundleRoot, "macos", "Ultra RSS Reader.app");
    addDirectory(fake, bundleRoot, [{ isDirectory: true, name: "macos" }]);
    addDirectory(fake, path.join(bundleRoot, "macos"), [{ isDirectory: true, name: "Ultra RSS Reader.app" }]);
    addDirectory(fake, appDirectory);

    runArtifactWorkflow(
      "validate-macos-app-signature",
      {
        APPLE_ID: "dummy@example.invalid",
        APPLE_PASSWORD: "dummy-password",
        APPLE_SIGNING_IDENTITY: "dummy-signing-identity",
        APPLE_TEAM_ID: "DUMMYTEAM",
        RUNNER_OS: "macOS",
      },
      fake.io,
    );

    expect(fake.verifications).toEqual([
      {
        args: ["--verify", "--deep", "--strict", "--verbose=2", appDirectory],
        command: "codesign",
      },
      {
        args: ["--assess", "--type", "execute", "--verbose=4", appDirectory],
        command: "spctl",
      },
    ]);
  });

  it("reports missing app bundles, signature sidecars, and malformed release inventory", () => {
    const missingApp = createFakeArtifactWorkflowIO();
    const bundleRoot = "src-tauri/target/release/bundle";
    addDirectory(missingApp, bundleRoot);
    expect(() => runArtifactWorkflow("validate-macos-app-signature", { RUNNER_OS: "macOS" }, missingApp.io)).toThrow(
      "macOS release must produce exactly one .app bundle, found 0",
    );

    const missingSignature = createFakeArtifactWorkflowIO();
    const updaterDirectory = path.join(bundleRoot, "macos");
    const updaterPath = path.join(updaterDirectory, "Ultra RSS Reader.app.tar.gz");
    addDirectory(missingSignature, bundleRoot, [{ isDirectory: true, name: "macos" }]);
    addDirectory(missingSignature, updaterDirectory, [{ isDirectory: false, name: path.basename(updaterPath) }]);
    addFile(missingSignature, updaterPath, "asset");
    expect(() => runArtifactWorkflow("validate-updater-assets", { RUNNER_OS: "macOS" }, missingSignature.io)).toThrow(
      `updater platform darwin-aarch64 is missing signature sidecar ${updaterPath}.sig`,
    );

    const malformedInventory = createFakeArtifactWorkflowIO();
    malformedInventory.releaseViews.push({
      status: 0,
      stderr: "",
      stdout: JSON.stringify({
        assets: [{ name: 4 }],
        isDraft: true,
        isPrerelease: false,
        tagName: "v1.2.3",
        url: "https://github.com/fixture/ultra-rss-reader/releases/tag/v1.2.3",
      }),
    });
    expect(() => runArtifactWorkflow("validate-existing-release-assets", RELEASE_ENV, malformedInventory.io)).toThrow(
      "gh release view returned invalid JSON",
    );
  });

  it("uploads exactly three release provenance assets and rejects any other total", () => {
    const tag = "v1.2.3";
    const dependencyAssets = [
      `${RELEASE_PROVENANCE_DIR}/pnpm-licenses-darwin-aarch64.json`,
      `${RELEASE_PROVENANCE_DIR}/cargo-licenses-darwin-aarch64.json`,
    ];
    const releaseAsset = `${RELEASE_PROVENANCE_DIR}/release-provenance-darwin-aarch64.json`;
    const valid = createFakeArtifactWorkflowIO();
    addFile(valid, DEPENDENCY_PROVENANCE_ASSETS_LIST, `${dependencyAssets.join("\n")}\n`);
    addFile(valid, RELEASE_PROVENANCE_ASSETS_LIST, `${releaseAsset}\n`);

    expect(
      expectProcessExit(() => runArtifactWorkflow("upload-release-provenance", { RELEASE_TAG: tag }, valid.io)),
    ).toBe(0);
    expect(valid.uploads).toEqual([{ assets: [...dependencyAssets, releaseAsset], tag }]);

    const invalid = createFakeArtifactWorkflowIO();
    addFile(invalid, DEPENDENCY_PROVENANCE_ASSETS_LIST, `${dependencyAssets.join("\n")}\n`);
    addFile(invalid, RELEASE_PROVENANCE_ASSETS_LIST, `${releaseAsset}\n${releaseAsset}.extra\n`);
    expect(() => runArtifactWorkflow("upload-release-provenance", { RELEASE_TAG: tag }, invalid.io)).toThrow(
      "expected three release provenance assets, found 4",
    );
    expect(invalid.events).toEqual([]);
  });

  it("rechecks release inventory after a failed clobber upload before exiting", () => {
    const fake = createFakeArtifactWorkflowIO();
    const tag = "v1.2.3";
    const checksumAsset = "tmp/Ultra RSS Reader.app.tar.gz.sha256";
    addFile(fake, CHECKSUM_ASSETS_LIST, `${checksumAsset}\n`);
    const releaseView = JSON.stringify({
      assets: [{ name: path.basename(checksumAsset) }],
      isDraft: true,
      isPrerelease: false,
      tagName: tag,
      url: `https://github.com/fixture/ultra-rss-reader/releases/tag/${tag}`,
    });
    fake.releaseViews.push(
      { status: 0, stderr: "", stdout: releaseView },
      { status: 0, stderr: "", stdout: releaseView },
    );
    fake.uploadResults.push({ status: 1 });

    expect(
      expectProcessExit(() => runArtifactWorkflow("upload-updater-checksums", { RELEASE_TAG: tag }, fake.io)),
    ).toBe(1);

    expect(fake.events).toEqual([`view:${tag}`, `upload:${tag}`, `view:${tag}`]);
    expect(fake.uploads).toEqual([{ assets: [checksumAsset], tag }]);
    expect(fake.logs[0]).toContain("clobber_targets=Ultra RSS Reader.app.tar.gz.sha256");
    expect(fake.logs[1]).toContain("checksum upload failure recovery");
  });
});
