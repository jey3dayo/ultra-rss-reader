import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import {
  extractMarkdownLinks,
  extractMiseRunTasks,
  extractReservedPreviewVersion,
} from "@tests/helpers/repo-contract-parser";
import { describe, expect, it } from "vite-plus/test";
import storybookConfig from "../../../.storybook/main";
import {
  STORYBOOK_A11Y_TEST_MODE,
  STORYBOOK_A11Y_TEST_TODO_ALLOWLIST,
  STORYBOOK_PREVIEW_BACKGROUND_TOKEN,
  STORYBOOK_PREVIEW_BACKGROUND_VALUES,
  STORYBOOK_PREVIEW_BACKGROUNDS,
} from "../../../.storybook/preview";
import { uiReferenceCanvasStoryIds } from "../../../e2e/storybook/storybook-index-payload";
import packageJson from "../../../package.json";
import { qualityBaselineRepoScanIgnoredPathPrefixes } from "../../../scripts/quality-baseline";
import {
  DEPENDENCY_PROVENANCE_ASSETS_LIST,
  RELEASE_PROVENANCE_ASSETS_LIST,
  RELEASE_PROVENANCE_DIR,
} from "../../../scripts/release/lib/release-provenance.ts";
import { parseReleaseSourceInputs } from "../../../scripts/release/lib/release-source-policy.ts";
import { runArtifactWorkflow } from "../../../scripts/release/workflows/artifacts.ts";
import tauriConfig from "../../../src-tauri/tauri.conf.json";
import tauriReleaseConfig from "../../../src-tauri/tauri.release.conf.json";
import {
  addFile as addArtifactFixtureFile,
  createFakeArtifactWorkflowIO,
  expectProcessExit,
} from "../../../tests/helpers/artifact-workflow-fixture.ts";
import { SENTRY_INGEST_ORIGIN } from "../../lib/runtime/monitoring";

const repoRoot = process.cwd();
type CapabilityPermission =
  | string
  | {
      identifier: string;
      allow?: Array<{ url: string }>;
      deny?: Array<{ url: string }>;
    };
const defaultCapability: Array<{
  identifier?: string;
  webviews?: string[];
  permissions?: CapabilityPermission[];
}> = JSON.parse(readFileSync(join(repoRoot, "src-tauri/capabilities/default.json"), "utf8"));

function permissionIdentifier(permission: CapabilityPermission): string {
  return typeof permission === "string" ? permission : permission.identifier;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry): entry is string => typeof entry === "string")
  );
}

function expectPackageJsonStringRecord(fieldName: "scripts" | "devDependencies"): Record<string, string> {
  const value = packageJson[fieldName];

  if (!isStringRecord(value)) {
    throw new TypeError(`Expected package.json ${fieldName} to be a string record`);
  }

  return value;
}

function readRepoFile(path: string) {
  return readFileSync(join(repoRoot, path), "utf8");
}

function readMigrationModuleSource() {
  return ["mod.rs", "consts.rs", "repairs.rs"]
    .map((file) => readRepoFile(`src-tauri/src/infra/db/migration/${file}`))
    .join("\n");
}

function readMiseTaskCorpus() {
  return ["mise.toml", "mise/format.toml", "mise/lint.toml", "mise/quality.toml", "mise/test.toml"]
    .map(readRepoFile)
    .join("\n");
}

function extractCssCustomProperty(source: string, selector: string, property: string) {
  const selectorMatch = source.match(new RegExp(`${selector.replaceAll(".", "\\.")}\\s*\\{(?<body>[\\s\\S]*?)\\}`));
  const body = selectorMatch?.groups?.body ?? "";
  return body.match(new RegExp(`${property}:\\s*([^;]+);`))?.[1]?.trim() ?? "";
}

function toPosixPath(path: string) {
  return path.replaceAll("\\", "/");
}

function normalizeRepoPath(path: string) {
  return toPosixPath(normalize(path));
}

function extractMiseTaskNames(source: string) {
  const taskNames = new Set<string>();

  for (const match of source.matchAll(/^(?:\[tasks(?:\."([^"]+)"|\.([^\]\s]+))\]|\["([^"\]\n]+)"\])/gm)) {
    taskNames.add(match[1] ?? match[2] ?? match[3]);
  }

  return taskNames;
}

function extractWorkflowJobIds(source: string) {
  const jobsSection = source.match(/^jobs:\n([\s\S]*)$/m)?.[1] ?? "";
  return [...jobsSection.matchAll(/^ {2}([A-Za-z0-9_-]+):$/gm)].map((match) => match[1]);
}

function workflowFilesUnderGithub() {
  return readdirSync(join(repoRoot, ".github/workflows"))
    .filter((entry) => entry.endsWith(".yml"))
    .map((entry) => `.github/workflows/${entry}`)
    .toSorted();
}

function extractTopLevelWorkflowPermissions(source: string) {
  const permissionsSection = source.match(/^permissions:\n((?: {2}[A-Za-z-]+:\s+\S+\n?)+)/m)?.[1] ?? "";
  const permissions = Object.fromEntries(
    [...permissionsSection.matchAll(/^ {2}([A-Za-z-]+):\s+(\S+)$/gm)]
      .map((match) => [match[1] ?? "", match[2] ?? ""])
      .toSorted(([leftPermission], [rightPermission]) => leftPermission.localeCompare(rightPermission)),
  );

  return permissions;
}

function extractWorkflowCheckJobIds(source: string) {
  return extractWorkflowJobIds(source).filter((jobId) => {
    const jobSection = source.match(new RegExp(`^  ${jobId}:\\n([\\s\\S]*?)(?=^  [A-Za-z0-9_-]+:|$)`, "m"))?.[1] ?? "";
    return /^\s+name:\s+"Check:/.test(jobSection);
  });
}

function extractQualityGateNeeds(source: string) {
  const needsLine = source.match(/^ {2}quality-gate:\n[\s\S]*?^\s+needs:\s+\[([^\]]+)\]/m)?.[1] ?? "";
  return needsLine
    .split(",")
    .flatMap((value) => {
      const trimmedValue = value.trim();
      return trimmedValue ? [trimmedValue] : [];
    })
    .toSorted();
}

function extractMiseTaskSection(source: string, taskName: string) {
  const escapedTaskName = taskName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    source.match(
      new RegExp(
        `^(?:\\[tasks(?:\\."${escapedTaskName}"|\\.${escapedTaskName})\\]|\\["${escapedTaskName}"\\])\\n([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`,
        "m",
      ),
    )?.[1] ?? ""
  );
}

function extractMiseTaskCommand(source: string, taskName: string, commandName: "run" | "run_windows" = "run") {
  return (
    extractMiseTaskSection(source, taskName).match(new RegExp(`^${commandName}\\s*=\\s*"([^"]+)"`, "m"))?.[1] ?? null
  );
}

function extractViteServerPort(source: string) {
  return Number(source.match(/\bserver:\s*{[^}]*\bport:\s*(\d+)/s)?.[1] ?? Number.NaN);
}

function extractUrlPort(url: string) {
  return Number(new URL(url).port);
}

function extractStorybookDevCommandPorts(source: string) {
  return [...source.matchAll(/\bstorybook(?:\.ps1)?\s+dev\s+-p\s+(\d+)/g)]
    .map((match) => Number(match[1]))
    .toSorted((left, right) => left - right);
}

function extractPnpmScriptName(command: string) {
  return command.match(/^pnpm\s+([A-Za-z0-9:_-]+)$/)?.[1] ?? "";
}

function extractPlaywrightOutputDir(source: string) {
  return source.match(/\boutputDir:\s*"([^"]+)"/)?.[1] ?? "";
}

function extractPlaywrightHtmlReportFolder(source: string) {
  return source.match(/\boutputFolder:\s*"([^"]+)"/)?.[1] ?? "";
}

function extractPlaywrightForbidOnlyExpression(source: string) {
  return source.match(/\bforbidOnly:\s*([^,\n]+)/)?.[1]?.trim() ?? "";
}

function extractPlaywrightReuseExistingServerExpression(source: string) {
  return source.match(/\breuseExistingServer:\s*(true|false)/)?.[1] ?? "";
}

function extractStorybookCanvasIds(source: string) {
  return [...source.matchAll(/title:\s*"([^"]+)"/g)]
    .map(
      (match) =>
        `${match[1]
          ?.toLowerCase()
          .replaceAll(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")}--default`,
    )
    .toSorted();
}

function extractConfigAliases(source: string, configPath: string) {
  const aliases = new Map<string, string>();
  const configDir = dirname(configPath);

  for (const match of source.matchAll(/"([^"]+)":\s*path\.(?:resolve|join)\(import\.meta\.dirname,\s*"([^"]+)"\)/g)) {
    const alias = match[1] ?? "";
    const target = match[2] ?? "";
    aliases.set(alias, normalizeRepoPath(join(configDir, target)));
  }

  return Object.fromEntries([...aliases.entries()].toSorted());
}

function extractCargoPackageField(source: string, field: string) {
  const packageStart = source.indexOf("[package]");
  const nextSection = source.indexOf("\n[", packageStart + "[package]".length);
  const packageSection = source.slice(packageStart, nextSection === -1 ? undefined : nextSection);
  return packageSection.match(new RegExp(`^${field}\\s*=\\s*(["'])([^"']+)\\1`, "m"))?.[2];
}

function extractCargoBinNames(source: string) {
  return [...source.matchAll(/\[\[bin\]\]\s*\n(?:[^\n[][^\n]*\n?)*?name\s*=\s*(["'])([^"']+)\1/g)].map(
    (match) => match[2],
  );
}

type TauriBundleConfig = { bundle?: { externalBin?: string[] } };

function readTauriBundleConfig(path: string): TauriBundleConfig {
  return JSON.parse(readRepoFile(path));
}

function markdownFilesUnderDirectory(path: string) {
  return readdirSync(join(repoRoot, path), { recursive: true })
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => toPosixPath(join(path, entry)))
    .filter((filePath) => statSync(join(repoRoot, filePath)).isFile() && filePath.endsWith(".md"));
}

function markdownFilesUnderDocs() {
  const topLevelDocs = ["AGENTS.md", "README.md", ".claude/rules/README.md", "docs/README.md"];
  const commandFiles = markdownFilesUnderDirectory(".claude/commands");
  const codexSkillFiles = markdownFilesUnderDirectory(".codex/skills");
  const docsFiles = markdownFilesUnderDirectory("docs");
  const ruleFiles = markdownFilesUnderDirectory(".claude/rules");

  return [...new Set([...topLevelDocs, ...commandFiles, ...codexSkillFiles, ...docsFiles, ...ruleFiles])].toSorted();
}

function storyFilesUnderSrc() {
  return readdirSync(join(repoRoot, "src"), { recursive: true })
    .filter((entry): entry is string => typeof entry === "string")
    .filter((entry) => /\.stories\.(ts|tsx)$/.test(entry))
    .map((entry) => toPosixPath(join("src", entry)))
    .toSorted();
}

function extractStoryFileNamedExports(source: string) {
  return [...source.matchAll(/^\s*export\s+(const|function|class|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map((match) => ({
    kind: match[1] ?? "",
    name: match[2] ?? "",
  }));
}

function extractStorybookHelperExportAllowlist(source: string) {
  const allowlistEntries = [...source.matchAll(/storyFilePath:\s*"([^"]+)"[\s\S]*?helperExportName:\s*"([^"]+)"/g)].map(
    (match) => ({
      storyFilePath: match[1] ?? "",
      helperExportName: match[2] ?? "",
    }),
  );

  if (allowlistEntries.length === 0) {
    throw new Error("Expected Storybook helper export allowlist entries");
  }

  return allowlistEntries;
}

function isRepositoryRelativeLink(link: string) {
  return (
    !link.startsWith("http://") && !link.startsWith("https://") && !link.startsWith("mailto:") && !link.startsWith("#")
  );
}

function stripAnchor(link: string) {
  const [path] = link.split("#");
  return decodeURIComponent(path);
}

function migrationVersionsFromFiles() {
  return readdirSync(join(repoRoot, "src-tauri/migrations"))
    .flatMap((entry) => {
      const version = entry.match(/^V(\d+)__.+\.sql$/)?.[1];
      return version ? [Number(version)] : [];
    })
    .toSorted((a, b) => a - b);
}

function extractRustLatestMigrationVersion(source: string) {
  return Number(source.match(/pub const LATEST_VERSION: i32 = (\d+);/)?.[1] ?? Number.NaN);
}
const storybookStoryHelperExportAllowlist = new Set(
  extractStorybookHelperExportAllowlist(readRepoFile("tests/helpers/storybook-story-export-registry.ts")).map(
    ({ storyFilePath, helperExportName }) => `${storyFilePath.replace(/^\/+/, "")}:${helperExportName}`,
  ),
);

describe("repository static contracts", () => {
  it("keeps markdown format and lint tasks on the same glob inventory", () => {
    const miseSource = readMiseTaskCorpus();

    for (const commandName of ["run", "run_windows"] as const) {
      const lintCommand = extractMiseTaskCommand(miseSource, "lint:md", commandName);
      const formatCommand = extractMiseTaskCommand(miseSource, "format:md", commandName);

      expect(formatCommand).toBe(`${lintCommand} --fix`);
    }
  });

  it("keeps generated schema and target artifacts outside repo scan inventories", () => {
    const gitignoreSource = readRepoFile(".gitignore");
    const ripgrepIgnoreSource = readRepoFile(".ignore");
    const miseSource = readMiseTaskCorpus();
    const ignoredArtifactPrefixes = [
      "dist/",
      "src-tauri/target/",
      "tmp/",
      "storybook-static/",
      "test-results/",
      "playwright-report/",
      "src-tauri/gen/schemas/",
    ] as const;

    for (const ignoredArtifactPrefix of ignoredArtifactPrefixes) {
      expect(gitignoreSource).toContain(ignoredArtifactPrefix);
      expect(ripgrepIgnoreSource).toContain(ignoredArtifactPrefix);
      expect(qualityBaselineRepoScanIgnoredPathPrefixes).toContain(ignoredArtifactPrefix);
    }

    expect(extractMiseTaskCommand(miseSource, "lint:md")).toContain("$MD_EXCLUDE_TARGET");
    expect(extractMiseTaskCommand(miseSource, "lint:md")).toContain("$MD_EXCLUDE_TAURI_GEN");
    expect(extractMiseTaskCommand(miseSource, "quality:markdownlint-contract")).toContain("$MD_EXCLUDE_TARGET");
    expect(extractMiseTaskCommand(miseSource, "quality:markdownlint-contract")).toContain("$MD_EXCLUDE_TAURI_GEN");
  });

  it("keeps app E2E Playwright and package dev scripts aligned with the Vite port", () => {
    const playwrightConfig = readRepoFile("playwright.config.ts");
    const viteConfig = readRepoFile("vite.config.ts");
    const vitePort = extractViteServerPort(viteConfig);
    const packageScripts = expectPackageJsonStringRecord("scripts");
    const playwrightBaseUrl = playwrightConfig.match(/\bbaseURL:\s*"([^"]+)"/)?.[1] ?? "";
    const playwrightWebServerCommand = playwrightConfig.match(/\bcommand:\s*"([^"]+)"/)?.[1] ?? "";
    const playwrightWebServerUrl = playwrightConfig.match(/\bwebServer:\s*{[^}]*\burl:\s*"([^"]+)"/s)?.[1] ?? "";

    expect(playwrightWebServerCommand).toBe("pnpm dev:tauri:vite");
    expect(packageScripts[extractPnpmScriptName(playwrightWebServerCommand)]).toBe(packageScripts["dev:tauri:vite"]);
    expect(readRepoFile("scripts/tauri-dev-vite-manager.ts")).toContain("classifyPortOwnerCommandLine");
    expect(extractPlaywrightReuseExistingServerExpression(playwrightConfig)).toBe("false");
    expect(viteConfig).toContain("strictPort: true");
    expect(extractUrlPort(playwrightBaseUrl)).toBe(vitePort);
    expect(playwrightWebServerUrl).toBe(playwrightBaseUrl);
  });

  it("keeps app and Storybook Playwright artifacts separated", () => {
    const playwrightConfig = readRepoFile("playwright.config.ts");
    const storybookPlaywrightConfig = readRepoFile("playwright.storybook.config.ts");
    const appOutputDir = extractPlaywrightOutputDir(playwrightConfig);
    const storybookOutputDir = extractPlaywrightOutputDir(storybookPlaywrightConfig);
    const appReportFolder = extractPlaywrightHtmlReportFolder(playwrightConfig);
    const storybookReportFolder = extractPlaywrightHtmlReportFolder(storybookPlaywrightConfig);

    expect(appOutputDir).not.toBe(storybookOutputDir);
    expect(appReportFolder).not.toBe(storybookReportFolder);
  });

  it("isolates the static accessibility suite from dev-server Playwright runs", () => {
    const auditConfig = readRepoFile("playwright.storybook-a11y.config.ts");
    expect(extractPlaywrightForbidOnlyExpression(auditConfig)).toBe("Boolean(process.env.CI)");
    expect(auditConfig).toContain("reuseExistingServer: false");
    for (const config of ["playwright.config.ts", "playwright.storybook.config.ts"])
      expect(readRepoFile(config)).toMatch(/testIgnore: "[^" ]*accessibility\.spec\.ts"/);
  });

  it("keeps app and Storybook Playwright focused tests forbidden in CI", () => {
    const playwrightConfig = readRepoFile("playwright.config.ts");
    const storybookPlaywrightConfig = readRepoFile("playwright.storybook.config.ts");

    expect(extractPlaywrightForbidOnlyExpression(playwrightConfig)).toBe("Boolean(process.env.CI)");
    expect(extractPlaywrightForbidOnlyExpression(storybookPlaywrightConfig)).toBe("Boolean(process.env.CI)");
  });

  it("keeps CI mise tasks resolvable", () => {
    const miseTasks = extractMiseTaskNames(readMiseTaskCorpus());
    const ciTasks = extractMiseRunTasks(readRepoFile(".github/workflows/ci.yml"));

    expect(ciTasks.filter((task) => !miseTasks.has(task))).toEqual([]);
  });

  it("keeps CI quality gate waiting on every check job", () => {
    const ciWorkflow = readRepoFile(".github/workflows/ci.yml");

    expect(extractWorkflowJobIds(ciWorkflow)).toContain("change-plan");
    expect(extractQualityGateNeeds(ciWorkflow)).toEqual(
      ["change-plan", ...extractWorkflowCheckJobIds(ciWorkflow)].toSorted(),
    );
  });

  it("keeps Storybook addons and framework backed by dev dependencies", () => {
    const devDependencies = expectPackageJsonStringRecord("devDependencies");
    const addons = storybookConfig.addons ?? [];
    const addonNames = addons.map((addon) => (typeof addon === "string" ? addon : addon.name));
    const framework =
      typeof storybookConfig.framework === "string" ? storybookConfig.framework : storybookConfig.framework?.name;

    expect(
      [...addonNames, framework].filter((name): name is string => Boolean(name) && !(name in devDependencies)),
    ).toEqual([]);
  });

  it("keeps Storybook a11y addon violations gated with an explicit allowlist", () => {
    const storySourcesWithA11yTodo = storyFilesUnderSrc().filter((filePath) => {
      const source = readRepoFile(filePath);
      return /a11y\s*:\s*\{[^}]*test\s*:\s*["'](?:todo|off)["']/s.test(source);
    });

    expect(STORYBOOK_A11Y_TEST_MODE).toBe("error");
    expect(storybookConfig.addons).toContain("@storybook/addon-a11y");
    expect(storySourcesWithA11yTodo).toEqual([...STORYBOOK_A11Y_TEST_TODO_ALLOWLIST]);
  });

  it("keeps Storybook preview backgrounds aligned with CSS theme canvas tokens", () => {
    const globalCss = readRepoFile("src/styles/global.css");
    const previewBackgroundsByName = new Map(
      STORYBOOK_PREVIEW_BACKGROUNDS.map(({ name, value }) => [name, value] as const),
    );

    expect(STORYBOOK_PREVIEW_BACKGROUND_VALUES).toEqual({
      dark: extractCssCustomProperty(globalCss, ":root.dark", STORYBOOK_PREVIEW_BACKGROUND_TOKEN),
      light: extractCssCustomProperty(globalCss, ":root", STORYBOOK_PREVIEW_BACKGROUND_TOKEN),
    });
    expect(previewBackgroundsByName).toEqual(
      new Map([
        ["dark", STORYBOOK_PREVIEW_BACKGROUND_VALUES.dark],
        ["light", STORYBOOK_PREVIEW_BACKGROUND_VALUES.light],
      ]),
    );
  });

  it("keeps Storybook and Vite aliases aligned", () => {
    const expectedAliases = {
      "@": "src",
      "@tests": "tests",
    };

    expect(extractConfigAliases(readRepoFile(".storybook/main.ts"), ".storybook/main.ts")).toEqual(expectedAliases);
    expect(extractConfigAliases(readRepoFile("vite.config.ts"), "vite.config.ts")).toEqual(expectedAliases);
  });

  it("keeps Storybook story named exports limited to stories or allowlisted helpers", () => {
    const storyExportNamePattern = /^[A-Z][A-Za-z0-9]*$/;
    const invalidExports = storyFilesUnderSrc().flatMap((filePath) =>
      extractStoryFileNamedExports(readRepoFile(filePath)).flatMap(({ kind, name }) => {
        const exportKey = `${filePath}:${name}`;
        const isStoryExport = kind === "const" && storyExportNamePattern.test(name);
        const isAllowlistedHelper = storybookStoryHelperExportAllowlist.has(exportKey);

        return isStoryExport || isAllowlistedHelper ? [] : [exportKey];
      }),
    );

    expect(invalidExports).toEqual([]);
  });

  it("keeps Storybook E2E port and UI reference iframe registry aligned", () => {
    const storybookPlaywrightConfig = readRepoFile("playwright.storybook.config.ts");
    const packageScripts = expectPackageJsonStringRecord("scripts");
    const storybookBaseUrl = storybookPlaywrightConfig.match(/\bbaseURL:\s*"([^"]+)"/)?.[1] ?? "";
    const storybookWebServerCommand =
      storybookPlaywrightConfig.match(/\bconst storybookCommand =[\s\S]*?:\s*"([^"]+)";/)?.[1] ?? "";
    const storybookWebServerUrl =
      storybookPlaywrightConfig.match(/\bwebServer:\s*{[^}]*\burl:\s*"([^"]+)"/s)?.[1] ?? "";
    const storybookReuseExistingServer =
      storybookPlaywrightConfig.match(/\breuseExistingServer:\s*(true|false)/)?.[1] ?? "";
    const storybookPort = extractUrlPort(storybookBaseUrl);
    const storySources = readdirSync(join(repoRoot, "src/components/storybook"))
      .filter((entry) => /^ui-reference-.+\.stories\.tsx$/.test(entry))
      .map((entry) => readRepoFile(join("src/components/storybook", entry)));

    expect(storybookPlaywrightConfig).toContain("const storybookCommand = isWindows");
    expect(storybookPlaywrightConfig).toContain(': "pnpm storybook"');
    expect(extractStorybookDevCommandPorts([storybookPlaywrightConfig, packageScripts.storybook].join("\n"))).toEqual([
      storybookPort,
      storybookPort,
    ]);
    expect(packageScripts[extractPnpmScriptName(storybookWebServerCommand)]).toBe(packageScripts.storybook);
    expect(storybookWebServerUrl).toBe(storybookBaseUrl);
    expect(extractUrlPort(storybookWebServerUrl)).toBe(storybookPort);
    expect(storybookReuseExistingServer).toBe("false");
    expect([...uiReferenceCanvasStoryIds].toSorted()).toEqual(
      storySources.flatMap(extractStorybookCanvasIds).toSorted(),
    );
  });

  it("keeps repository-relative documentation links pointing at existing files", () => {
    const ruleMarkdownFiles = readdirSync(join(repoRoot, ".claude/rules"))
      .filter((entry) => entry.endsWith(".md"))
      .map((entry) => normalizeRepoPath(join(".claude/rules", entry)))
      .toSorted();

    expect(markdownFilesUnderDocs()).toEqual(expect.arrayContaining(ruleMarkdownFiles));
    expect(markdownFilesUnderDocs()).toEqual(
      expect.arrayContaining([".claude/commands/release.md", ".codex/skills/release/SKILL.md"]),
    );

    const brokenLinks = markdownFilesUnderDocs().flatMap((filePath) => {
      const source = readRepoFile(filePath);
      return extractMarkdownLinks(source)
        .filter(isRepositoryRelativeLink)
        .map(stripAnchor)
        .filter((link) => link.length > 0)
        .flatMap((link) => {
          const target = normalize(resolve(repoRoot, dirname(filePath), link));
          return target.startsWith(repoRoot) && existsSync(target) ? [] : [`${filePath} -> ${link}`];
        });
    });

    expect(brokenLinks).toEqual([]);
  });

  it("keeps agent-facing docs independent from machine-local external skill paths", () => {
    const localSkillPathReferences = markdownFilesUnderDocs().flatMap((filePath) => {
      const source = readRepoFile(filePath);
      return source.includes(".agents/skills") ? [filePath] : [];
    });

    expect(localSkillPathReferences).toEqual([]);
  });

  it("declares Cargo default-run for the app binary because more than one [[bin]] exists", () => {
    const cargoToml = readRepoFile("src-tauri/Cargo.toml");
    const binNames = extractCargoBinNames(cargoToml);

    expect(binNames.length).toBeGreaterThan(1);
    expect(extractCargoPackageField(cargoToml, "default-run")).toBe(extractCargoPackageField(cargoToml, "name"));
  });

  it("keeps no Tauri config externalBin entry duplicating a Cargo [[bin]] name", () => {
    const cargoToml = readRepoFile("src-tauri/Cargo.toml");
    const binNames = extractCargoBinNames(cargoToml);
    const configPaths = [
      "src-tauri/tauri.conf.json",
      "src-tauri/tauri.dev.conf.json",
      "src-tauri/tauri.release.conf.json",
      "src-tauri/tauri.linux.release.conf.json",
    ].filter((configPath) => existsSync(join(repoRoot, configPath)));

    for (const configPath of configPaths) {
      const config = readTauriBundleConfig(configPath);
      for (const externalBin of config.bundle?.externalBin ?? []) {
        expect(binNames).not.toContain(externalBin.split("/").pop());
      }
    }
  });

  it("keeps release provenance uploads recoverable after partial asset failures", () => {
    const tag = "v0.66.0";
    const provenanceAssets = [
      `${RELEASE_PROVENANCE_DIR}/pnpm-licenses-darwin-aarch64.json`,
      `${RELEASE_PROVENANCE_DIR}/cargo-licenses-darwin-aarch64.json`,
      `${RELEASE_PROVENANCE_DIR}/release-provenance-darwin-aarch64.json`,
    ];
    const assetNames = provenanceAssets.map((asset) => asset.split("/").at(-1) ?? asset);
    const releaseView = (names: readonly string[]) =>
      JSON.stringify({
        assets: names.map((name) => ({ name })),
        isDraft: true,
        isPrerelease: false,
        tagName: tag,
        url: `https://github.com/fixture/ultra-rss-reader/releases/tag/${tag}`,
      });
    const fake = createFakeArtifactWorkflowIO();
    addArtifactFixtureFile(fake, DEPENDENCY_PROVENANCE_ASSETS_LIST, `${provenanceAssets.slice(0, 2).join("\n")}\n`);
    addArtifactFixtureFile(fake, RELEASE_PROVENANCE_ASSETS_LIST, `${provenanceAssets[2]}\n`);
    fake.releaseViews.push(
      { status: 0, stderr: "", stdout: releaseView([assetNames[0] ?? ""]) },
      { status: 0, stderr: "", stdout: releaseView([assetNames[0] ?? "", assetNames[1] ?? ""]) },
    );
    fake.uploadResults.push({ status: 1 });

    const exitStatus = expectProcessExit(() =>
      runArtifactWorkflow("upload-release-provenance", { RELEASE_TAG: tag }, fake.io),
    );

    expect(exitStatus).toBe(1);
    expect(fake.events).toEqual([`view:${tag}`, `upload:${tag}`, `view:${tag}`]);
    expect(fake.uploads).toEqual([{ assets: provenanceAssets, tag }]);
    expect(fake.logs[0]).toContain(`clobber_targets=${assetNames[0]} missing_assets=${assetNames[1]},${assetNames[2]}`);
    expect(fake.logs[1]).toContain("provenance upload failure recovery");
    expect(fake.logs[1]).toContain(`clobber_targets=${assetNames[0]},${assetNames[1]} missing_assets=${assetNames[2]}`);
  });

  it("allows the embedded browser child webview to invoke its native commands", () => {
    const capabilities = defaultCapability as Array<{
      identifier?: string;
      permissions?: CapabilityPermission[];
      webviews?: string[];
    }>;
    const mainCapability = capabilities.find((capability) => capability.identifier === "main");
    const browserWebviewCapability = capabilities.find((capability) => capability.identifier === "browser-webview");

    expect(mainCapability?.webviews).toEqual(["main"]);
    expect(browserWebviewCapability?.webviews).toEqual(["browser-webview"]);
    expect(mainCapability?.permissions).toEqual(
      expect.arrayContaining([
        "core:default",
        "core:window:allow-center",
        "core:window:allow-is-fullscreen",
        "core:window:allow-set-size",
      ]),
    );
    expect(mainCapability?.permissions?.map(permissionIdentifier)).not.toContain("opener:allow-default-urls");
    expect(mainCapability?.permissions).toContainEqual({
      identifier: "opener:allow-open-url",
      allow: [{ url: "http://*" }, { url: "https://*" }, { url: "mailto:*" }],
    });
    expect(tauriConfig.app.security.csp).toContain(`connect-src ipc: http://ipc.localhost ${SENTRY_INGEST_ORIGIN}`);
    expect(tauriConfig.app.security.csp).toContain("base-uri 'self'");
    expect(tauriConfig.app.security.csp).toContain("form-action 'none'");
    expect(tauriConfig.app.security.csp).toContain("object-src 'none'");
  });

  it("allows Sentry event ingest from the packaged app CSP", () => {
    const tauriConfig = JSON.parse(readRepoFile("src-tauri/tauri.conf.json"));
    const connectSrcDirective = tauriConfig.app.security.csp
      .split(";")
      .map((directive: string) => directive.trim())
      .find((directive: string) => directive.startsWith("connect-src"));

    expect(connectSrcDirective).toBeDefined();
    expect(connectSrcDirective.split(/\s+/)).toContain(SENTRY_INGEST_ORIGIN);
    expect(connectSrcDirective).not.toContain("*");
  });

  it("uses the native Windows URL opener for percent-encoded article links", () => {
    const cargoToml = readRepoFile("src-tauri/Cargo.toml");

    expect(cargoToml).not.toContain('features = ["insecure"]');
  });

  it("keeps Web Preview ATS relaxation scoped to web content loads", () => {
    const infoPlist = readRepoFile("src-tauri/Info.plist");

    expect("infoPlist" in tauriReleaseConfig.bundle.macOS).toBe(false);
    expect(infoPlist).not.toContain("<key>NSAllowsArbitraryLoads</key>");
  });

  it("keeps manual release dispatch pinned to explicit version tags", () => {
    const releaseWorkflow = readRepoFile(".github/workflows/release.yml");
    const workflowDispatchReleaseNameExpression =
      "$" + "{{ github.event_name == 'workflow_dispatch' && inputs.release_tag || github.ref_name }}";

    expect(releaseWorkflow).toContain("workflow_dispatch:");
    expect(releaseWorkflow).toContain("release_tag:");
    expect(releaseWorkflow).toContain("required: true");
    expect(releaseWorkflow).toContain("github.event_name == 'workflow_dispatch'");
    expect(releaseWorkflow).toContain(["ref: $", "{{ github.ref }}"].join(""));
    expect(releaseWorkflow).not.toContain("format('refs/tags/{0}', inputs.release_tag)");
    expect(releaseWorkflow).toContain("name: Validate release source");
    expect(releaseWorkflow).toContain("uses: $/.github/actions/validate-release-source");
    expect(readRepoFile(".github/actions/validate-release-source/action.yml")).toContain(
      "node ./scripts/release/validate-source.ts",
    );
    const releaseTag = "v0.66.0-rc.2+build.4";
    const validInputs = {
      EVENT_NAME: "push",
      RELEASE_TAG: releaseTag,
      WORKFLOW_REF: `refs/tags/${releaseTag}`,
      WORKFLOW_REF_NAME: releaseTag,
    };
    expect(parseReleaseSourceInputs(validInputs)).toMatchObject({
      eventName: "push",
      releaseTag,
      reuseExistingAssets: false,
    });
    expect(() => parseReleaseSourceInputs({ ...validInputs, RELEASE_TAG: "v0.66" })).toThrow(
      "release tag must match vX.Y.Z, optionally with prerelease or build metadata",
    );
    expect(() =>
      parseReleaseSourceInputs({
        ...validInputs,
        RELEASE_TAG: "v0.66.1",
      }),
    ).toThrow(`tag push ref refs/tags/${releaseTag} does not match release tag v0.66.1`);
    expect(releaseWorkflow).toContain(`tagName: ${workflowDispatchReleaseNameExpression}`);
    expect(releaseWorkflow).toContain(`releaseName: ${workflowDispatchReleaseNameExpression}`);
    expect(releaseWorkflow).not.toContain("github.event_name == 'workflow_dispatch' && github.ref");
    expect(releaseWorkflow).not.toContain("github.event_name == 'workflow_dispatch' && github.ref_name");
  });

  it("keeps bundled app icon provenance and configured icon outputs explicit", () => {
    const bundleIcons = tauriConfig.bundle.icon;
    const liquidIconFiles = [
      "assets/app-icon-liquid-foreground.png",
      "assets/app-icon-liquid-v2.png",
      "src-tauri/icons/AppIcon.icon/icon.json",
      "src-tauri/icons/AppIcon.icon/Assets/foreground.png",
      "src-tauri/icons/Assets.car",
    ];

    for (const iconPath of bundleIcons) {
      expect(existsSync(join(repoRoot, "src-tauri", iconPath)), iconPath).toBe(true);
    }
    expect(existsSync(join(repoRoot, "assets/app-icon.png"))).toBe(true);
    expect(existsSync(join(repoRoot, "assets/app-icon-light.png"))).toBe(true);
    expect(existsSync(join(repoRoot, "assets/app-icon-tauri-source.png"))).toBe(true);
    expect(existsSync(join(repoRoot, "src-tauri/icons/icon.png"))).toBe(true);
    for (const iconPath of liquidIconFiles) {
      expect(existsSync(join(repoRoot, iconPath)), iconPath).toBe(true);
    }
  });

  it("keeps top-level workflow permissions on a least-privilege inventory", () => {
    const workflowPermissions = workflowFilesUnderGithub().map((path) => ({
      path,
      permissions: extractTopLevelWorkflowPermissions(readRepoFile(path)),
    }));
    const writePermissions = workflowPermissions.flatMap(({ path, permissions }) =>
      Object.entries(permissions).flatMap(([permission, access]) =>
        access === "write" ? [`${path}:${permission}`] : [],
      ),
    );

    expect(workflowPermissions).toEqual([
      {
        path: ".github/workflows/ci.yml",
        permissions: {
          contents: "read",
        },
      },
      {
        path: ".github/workflows/deploy-site.yml",
        permissions: {
          contents: "read",
        },
      },
      {
        path: ".github/workflows/label-sync.yml",
        permissions: {
          contents: "read",
          issues: "write",
        },
      },
      {
        path: ".github/workflows/labeler.yml",
        permissions: {
          contents: "read",
          "pull-requests": "write",
        },
      },
      {
        path: ".github/workflows/linux-build-check.yml",
        permissions: {
          contents: "read",
        },
      },
      {
        path: ".github/workflows/native-smoke-macos.yml",
        permissions: { contents: "read" },
      },
      {
        path: ".github/workflows/pr-insights-labeler.yml",
        permissions: {
          contents: "read",
          issues: "write",
          "pull-requests": "write",
        },
      },
      {
        path: ".github/workflows/release-start.yml",
        permissions: {},
      },
      {
        path: ".github/workflows/release.yml",
        permissions: {
          contents: "write",
        },
      },
      {
        path: ".github/workflows/store-msix.yml",
        permissions: {
          contents: "read",
        },
      },
    ]);
    expect(writePermissions).toEqual([
      ".github/workflows/label-sync.yml:issues",
      ".github/workflows/labeler.yml:pull-requests",
      ".github/workflows/pr-insights-labeler.yml:issues",
      ".github/workflows/pr-insights-labeler.yml:pull-requests",
      ".github/workflows/release.yml:contents",
    ]);
    expect(writePermissions.filter((permission) => permission.endsWith(":contents"))).toEqual([
      ".github/workflows/release.yml:contents",
    ]);
    expect(writePermissions.filter((permission) => permission.endsWith(":issues"))).toEqual([
      ".github/workflows/label-sync.yml:issues",
      ".github/workflows/pr-insights-labeler.yml:issues",
    ]);
  });

  it("keeps store config updater disabled via empty config instead of null", () => {
    const storeConfig = JSON.parse(readRepoFile("src-tauri/tauri.store.conf.json"));

    // plugins.updater: null crashes plugin initialization at startup ("invalid type: null, expected struct Config").
    expect(storeConfig.plugins.updater).not.toBeNull();
    expect(typeof storeConfig.plugins.updater).toBe("object");
    expect(storeConfig.plugins.updater.endpoints).toEqual([]);
    expect(storeConfig.plugins.updater.pubkey).toBe("");
    expect(storeConfig.bundle.createUpdaterArtifacts).toBe(false);
  });

  it("keeps MSIX manifest Identity version in sync with package.json", () => {
    const manifestSource = readRepoFile("msix/Package.appxmanifest");
    const identityBlock = manifestSource.match(/<Identity\b[\s\S]*?\/>/)?.[0];
    const manifestVersion = identityBlock?.match(/Version="([^"]+)"/)?.[1];

    expect(manifestVersion).toBe(`${packageJson.version}.0`);
  });

  it("runs Store submission tooling from the exact workflow commit with the built MSIX", () => {
    const workflow = readRepoFile(".github/workflows/store-msix.yml");

    expect(workflow).toContain("ref: $" + "{{ github.workflow_sha }}");
    expect(workflow).toContain(
      "./store-workflow/scripts/release/submit-store.ps1 -PackagePath ./msix-out/ultra-rss-reader.msix",
    );
    expect(workflow).toContain("-AutoCommit:($env:AUTO_COMMIT -ceq 'true')");
  });

  it("keeps release dry-run version sources consistent", () => {
    const packageVersion = packageJson.version;

    expect(packageVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(extractCargoPackageField(readRepoFile("src-tauri/Cargo.toml"), "version")).toBe(packageVersion);
    expect(tauriConfig.version).toBe(packageVersion);
  });

  it("keeps migration manifest versions aligned with the Rust runner", () => {
    const migrationSource = readMigrationModuleSource();
    const fileVersions = migrationVersionsFromFiles();
    const fileVersionSet = new Set(fileVersions);
    const latestVersion = extractRustLatestMigrationVersion(migrationSource);
    const expectedVersions = Array.from({ length: latestVersion }, (_, index) => index + 1);
    const missingFileVersions = expectedVersions.filter((version) => !fileVersionSet.has(version));
    const unhandledFileVersions = fileVersions.filter((version) => {
      const hasEmbeddedSql = migrationSource.includes(`MIGRATION_V${version}`);
      const hasInlineHelper = migrationSource.includes(`apply_v${version}_`);
      return !hasEmbeddedSql && !hasInlineHelper;
    });

    expect(latestVersion).toBe(Math.max(...fileVersions));
    expect(missingFileVersions).toEqual([10, extractReservedPreviewVersion(migrationSource)]);
    expect(migrationSource).toContain("set_schema_version(&tx, 10)");
    expect(unhandledFileVersions).toEqual([]);
  });

  it("keeps dev scenario implementation behind the runtime production guard", () => {
    const scenarioRuntime = readRepoFile("src/dev/scenario-runtime.ts");
    const runtimeGuardIndex = scenarioRuntime.indexOf("if (!import.meta.env.DEV)");
    const sourceFiles = [
      ...readdirSync(join(repoRoot, "src"), { recursive: true })
        .filter((entry): entry is string => typeof entry === "string")
        .filter((entry) => /\.(ts|tsx)$/.test(entry)),
    ];
    const eagerScenarioImports = sourceFiles.flatMap((entry) => {
      const filePath = `src/${entry}`;
      const posixFilePath = toPosixPath(filePath);
      if (posixFilePath.startsWith("src/dev/") || posixFilePath.startsWith("src/__tests__/")) {
        return [];
      }
      const source = readRepoFile(filePath);
      return source.includes("@/dev/scenarios") ? [posixFilePath] : [];
    });

    expect(runtimeGuardIndex).toBeGreaterThanOrEqual(0);
    expect(scenarioRuntime).toContain("return Promise.resolve(");
    expect(scenarioRuntime).toContain('type: "unavailable"');
    expect(scenarioRuntime).toContain(
      'import { DEV_SCENARIO_MODULE_IMPORTERS } from "@/dev/scenarios/import-registry"',
    );
    expect(readRepoFile("src/dev/scenarios/import-registry.ts")).toContain(
      "} as const satisfies Record<DevScenarioId, () => Promise<unknown>>;",
    );
    expect(eagerScenarioImports).toEqual([]);
  });
});
