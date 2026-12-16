import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildSimilarityCommandArgs,
  buildSimilarityCssCommandArgs,
  buildSimilarityCssSummary,
  buildSimilarityRustCommandArgs,
  buildSimilarityRustSummary,
  buildSimilaritySummary,
  cssSimilarityMinSize,
  defaultCssPath,
  defaultPath,
  defaultRustPath,
  defaultThreshold,
  evaluateSimilarityReportGate,
  findFalsePositiveMatch,
  isSimilarityCssSupported,
  isSimilarityReportEntrypoint,
  isSimilarityRustSupported,
  normalizeSimilarityTargetPath,
  parseSimilarityCssSummary,
  parseSimilarityOutput,
  parseSimilarityPairs,
  parseSimilarityRustSummary,
  parseSimilarityTypeSummary,
  readThreshold,
  shouldRunRustSimilarityScan,
  similarityFalsePositiveBaseline,
  similarityScanExcludePatterns,
  similarityThresholds,
  similarityUsage,
} from "../../../scripts/similarity-report";

const sampleReport = `
Similarity: 92.07%, Score: 56.6 points (lines 61~62, avg: 61.5)
  src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts:65-125 useBrowserWebviewBoundsSync
  src/hooks/use-updater.ts:267-328 useUpdater

Similarity: 90.39%, Score: 33.9 points (lines 14~61, avg: 37.5)
  src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts:65-125 useBrowserWebviewBoundsSync
  src/components/settings/account-detail/query-cache.ts:10-23 patchCachedAccount
`;

const sampleCssReport = `
## Summary
Total rules analyzed: 92
Exact duplicates: 1
Similar styles: 5
BEM components: 9
`;

describe("similarity-report", () => {
  it("parses function pairs from similarity-ts output", () => {
    expect(parseSimilarityPairs(sampleReport)).toEqual([
      {
        similarityPercent: 92.07,
        score: 56.6,
        averageLines: 61.5,
        firstPath: "src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts",
        firstSymbol: "useBrowserWebviewBoundsSync",
        secondPath: "src/hooks/use-updater.ts",
        secondSymbol: "useUpdater",
      },
      {
        similarityPercent: 90.39,
        score: 33.9,
        averageLines: 37.5,
        firstPath: "src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts",
        firstSymbol: "useBrowserWebviewBoundsSync",
        secondPath: "src/components/settings/account-detail/query-cache.ts",
        secondSymbol: "patchCachedAccount",
      },
    ]);
  });

  it("parses Windows paths and symbols containing colons from similarity-ts output", () => {
    const report = `
Similarity: 95.01%, Score: 42.5 points (lines 20~30, avg: 25.0)
  C:\\work\\ultra-rss-reader\\src\\alpha.ts:20-44 namespace:useAlpha
  C:\\work\\ultra-rss-reader\\src\\beta.ts:30-54 namespace:useBeta
`;

    expect(parseSimilarityPairs(report)).toEqual([
      {
        similarityPercent: 95.01,
        score: 42.5,
        averageLines: 25,
        firstPath: "C:\\work\\ultra-rss-reader\\src\\alpha.ts",
        firstSymbol: "namespace:useAlpha",
        secondPath: "C:\\work\\ultra-rss-reader\\src\\beta.ts",
        secondSymbol: "namespace:useBeta",
      },
    ]);
  });

  it("parses space paths, missing symbols, and CRLF output from similarity-ts output", () => {
    const report = [
      "Similarity: 90.00%, Score: 12.3 points (lines 4~6, avg: 5.0)",
      "  /tmp/work tree/src/alpha.ts:4-8",
      "  /tmp/work tree/src/beta.ts:9-13 useBeta",
      "",
    ].join("\r\n");

    expect(parseSimilarityPairs(report)).toEqual([
      {
        similarityPercent: 90,
        score: 12.3,
        averageLines: 5,
        firstPath: "/tmp/work tree/src/alpha.ts",
        firstSymbol: "",
        secondPath: "/tmp/work tree/src/beta.ts",
        secondSymbol: "useBeta",
      },
    ]);
  });

  it("classifies account cache updater and hook lifecycle pairs as false positives", () => {
    const pairs = parseSimilarityPairs(sampleReport);

    expect(pairs.map(findFalsePositiveMatch).map((item) => item?.classification)).toEqual([
      "hook-lifecycle-baseline",
      "cache-helper-vs-hook-lifecycle",
    ]);
  });

  it("reports absent allowlist entries against scan baselines", () => {
    const summary = buildSimilaritySummary(sampleReport);

    expect(summary).toContain("thresholds: 0.95 / 0.9 / 0.87");
    expect(summary).toContain("scan excludes: node_modules / dist / src-tauri/target");
    expect(summary).toContain("unparsed similarity blocks: 0");
    expect(summary).toMatch(/scan baseline function pairs: \d+/);
    expect(summary).toContain("allowlisted false positives present: 2");
    expect(summary).toMatch(/allowlisted false positives absent: \d+/);
    expect(summary).not.toContain("TODO baseline");
    expect(summary).toContain("absent article-auto-mark-vs-browser-webview-sync");
  });

  it("parses and summarizes similarity-css output", () => {
    expect(parseSimilarityCssSummary(sampleCssReport)).toEqual({
      totalRules: 92,
      exactDuplicates: 1,
      similarStyles: 5,
      bemVariations: 9,
    });

    const summary = buildSimilarityCssSummary(sampleCssReport);
    expect(summary).toContain("current command: mise exec -- similarity-css --threshold 0.9 --min-size 3 src/");
    expect(summary).toMatch(/scan baseline rules: \d+/);
    expect(summary).toMatch(/scan baseline similar styles: \d+/);

    expect(buildSimilarityCssSummary(sampleCssReport, 0.87, "src/lib")).toContain(
      "current command: mise exec -- similarity-css --threshold 0.87 --min-size 3 src/lib",
    );
  });

  it("parses and summarizes similarity-rs output as report-only", () => {
    const sampleRustReport = `
Analyzing Rust code similarity...
Total duplicate pairs found: 256
`;

    expect(parseSimilarityRustSummary(sampleRustReport)).toEqual({ duplicatePairs: 256 });
    expect(buildSimilarityRustSummary(sampleRustReport)).toContain(
      "current command: mise exec -- similarity-rs --threshold 0.9 src-tauri/src/",
    );
    expect(buildSimilarityRustSummary(sampleRustReport)).toContain("duplicate pairs: 256");
    expect(buildSimilarityRustSummary(sampleRustReport)).toContain("gate: disabled");
    expect(defaultRustPath).toBe("src-tauri/src/");
    expect(buildSimilarityRustCommandArgs(0.9)).toEqual(["similarity-rs", "--threshold", "0.9", "src-tauri/src/"]);
  });

  it("ignores type similarity blocks when parsing function pairs", () => {
    const report = `
=== Function Similarity ===
${sampleReport}
=== Type Similarity ===

Similarity: 95.47% (structural: 100.00%, naming: 88.67%)
  src/components/settings/shared/settings-shell-section-label.tsx:4 | L4-7 similar-type: SettingsShellSectionLabelProps (type)
  src/components/shared/section-heading.tsx:4 | L4-7 similar-type: SectionHeadingProps (type)

Similarity: 100.00% (structural: 100.00%, naming: 100.00%)
  src/__tests__/components/use-article-list-data.node.test.ts:11 | L11 type-literal: buildSourcePlan (parameter: params)
  src/__tests__/components/use-article-list-data.node.test.tsx:15 | L15 type-literal: buildSourcePlan (parameter: params)
`;

    expect(parseSimilarityOutput(report)).toEqual({
      pairs: parseSimilarityPairs(sampleReport),
      skippedSimilarityBlocks: 0,
    });
    expect(buildSimilaritySummary(report)).toContain("unparsed similarity blocks: 0");
  });

  it("reports unparsed similarity blocks so similarity-ts output drift is visible", () => {
    const driftedReport = `
Similarity: 91.00%, Score: 12.0 points (lines 4~6)
  src/alpha.ts:4-8 useAlpha
  src/beta.ts:9-13 useBeta

Similarity: 90.00%, Score: 12.3 points (lines 4~6, avg: 5.0)
  src/alpha.ts:4-8 useAlpha
`;

    expect(parseSimilarityOutput(driftedReport)).toEqual({
      pairs: [],
      skippedSimilarityBlocks: 2,
    });
    expect(buildSimilaritySummary(driftedReport)).toContain("unparsed similarity blocks: 2");
    expect(evaluateSimilarityReportGate(driftedReport)).toEqual({
      exitCode: 1,
      message: "Similarity report gate failed: unparsed similarity blocks: 2",
    });
  });

  it("reports type-pair count drift from similarity-ts output", () => {
    const report = [
      "Total similar type pairs found: 3",
      "  src/types/a.ts:1-2 A (type)",
      "  src/types/b.ts:3-4 B (type)",
    ].join("\n");

    expect(buildSimilaritySummary(report)).toContain("type pair report drift: 2");
    expect(evaluateSimilarityReportGate(report)).toEqual({
      exitCode: 1,
      message: "Similarity report gate failed: type pair report drift: 2",
    });
  });

  it("counts type-literal pairs and reconciles separate tool total lines", () => {
    const report = `
=== Type Similarity ===

Similarity: 95.47% (structural: 100.00%, naming: 88.67%)
  src/components/settings/shared/settings-shell-section-label.tsx:4 | L4-7 similar-type: SettingsShellSectionLabelProps (type)
  src/components/shared/section-heading.tsx:4 | L4-7 similar-type: SectionHeadingProps (type)

Similarity: 100.00% (structural: 100.00%, naming: 100.00%)
  src/__tests__/components/use-article-list-data.node.test.ts:11 | L11 type-literal: buildSourcePlan (parameter: params)
  src/__tests__/components/use-article-list-data.node.test.tsx:15 | L15 type-literal: buildSourcePlan (parameter: params)

Total similar type pairs found: 1
Total similar type literal pairs found: 1
`;

    expect(parseSimilarityTypeSummary(report)).toEqual({
      similarTypePairs: 1,
      mixedTypePairs: 0,
      typeLiteralPairs: 1,
      totalTypePairs: 2,
      reportedTypePairDrift: 0,
    });
    expect(evaluateSimilarityReportGate(report)).toBeNull();
  });

  it("counts mixed pairs once without borrowing their rows for the named or literal totals", () => {
    const report = [
      "=== Type Similarity ===",
      "Type literals similar to type definitions:",
      "Similarity: 93.81% (structural: 100.00%, naming: 84.52%)",
      "  src/a.ts:8 | L8 similar-type-literal: createDomRect (parameter: rect)",
      "  src/b.ts:34 | L34-39 similar-type: MockHostRect (type)",
      "",
      "Similarity: 93.45% (structural: 100.00%, naming: 83.64%)",
      "  src/c.ts:74 | L74 similar-type-literal: isRepeatNavigationAction (parameter: action)",
      "  src/d.ts:1 | L1-3 similar-type: SchemaMetadata (type)",
      "Total type literal pairs found: 2",
    ].join("\r\n");

    expect(buildSimilaritySummary(report)).toContain("type pairs: 2 (types: 0, mixed: 2, type literals: 0)");
    expect(evaluateSimilarityReportGate(report)).toBeNull();
    expect(parseSimilarityTypeSummary(report.replace("found: 2", "found: 3")).reportedTypePairDrift).toBe(1);
  });

  it("keeps the report gate green when similarity-ts output matches the parser contract", () => {
    expect(evaluateSimilarityReportGate(sampleReport)).toBeNull();
  });

  it("keeps false-positive allowlist reporting independent from TODO content", () => {
    const summary = buildSimilaritySummary(sampleReport);

    expect(summary).not.toContain("allowlisted TODO refs");
    expect(summary).not.toContain("stale TODO ref");
  });

  it("keeps baseline entries tied to review units", () => {
    expect(similarityFalsePositiveBaseline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "article-auto-mark-vs-browser-webview-sync",
          classification: "hook-lifecycle-baseline",
        }),
        expect.objectContaining({
          id: "account-cache-patcher-vs-browser-bounds-lifecycle",
          reviewUnit: "Treat cache helpers as standalone data updates; investigate only large hook lifecycle pairs.",
        }),
      ]),
    );
  });

  it("keeps threshold validation, help text, and command args in sync", () => {
    expect(similarityThresholds).toEqual([0.95, 0.9, 0.87]);
    expect(defaultThreshold).toBe(0.9);
    expect(defaultPath).toBe("src/");
    expect(isSimilarityRustSupported("darwin")).toBe(true);
    expect(isSimilarityRustSupported("win32")).toBe(false);
    expect(normalizeSimilarityTargetPath("src/")).toBe(normalizeSimilarityTargetPath("src"));
    expect(normalizeSimilarityTargetPath("./src/")).toBe(normalizeSimilarityTargetPath("src"));
    expect(normalizeSimilarityTargetPath(".\\src\\")).toBe(normalizeSimilarityTargetPath("src"));
    expect(normalizeSimilarityTargetPath("src/.")).toBe(normalizeSimilarityTargetPath("src"));
    expect(normalizeSimilarityTargetPath("src/../src")).toBe(normalizeSimilarityTargetPath("src"));
    expect(shouldRunRustSimilarityScan()).toBe(true);
    expect(shouldRunRustSimilarityScan("src")).toBe(true);
    expect(shouldRunRustSimilarityScan("src/")).toBe(true);
    expect(shouldRunRustSimilarityScan("./src/")).toBe(true);
    expect(shouldRunRustSimilarityScan("src/.")).toBe(true);
    expect(shouldRunRustSimilarityScan("src/../src")).toBe(true);
    expect(shouldRunRustSimilarityScan("src/lib")).toBe(false);
    expect(similarityUsage).toBe("Usage: node scripts/similarity-report.ts [0.95|0.9|0.87] [path]");
    expect(readThreshold(undefined)).toBe(defaultThreshold);
    expect(readThreshold("0.95")).toBe(0.95);
    expect(() => readThreshold("0.5")).toThrow("Unsupported similarity threshold: 0.5. Use 0.95, 0.9, 0.87.");
    expect(() => readThreshold("0.90")).toThrow("Unsupported similarity threshold: 0.90. Use 0.95, 0.9, 0.87.");
    expect(buildSimilarityCommandArgs(0.87, "src/lib")).toEqual([
      "exec",
      "similarity-ts",
      "--threshold",
      "0.87",
      "--exclude",
      "node_modules",
      "--exclude",
      "dist",
      "--exclude",
      "src-tauri/target",
      "--exclude",
      "tmp",
      "--exclude",
      "storybook-static",
      "--exclude",
      "test-results",
      "--exclude",
      "playwright-report",
      "--exclude",
      "src-tauri/gen/schemas",
      "src/lib",
    ]);
    expect(cssSimilarityMinSize).toBe(3);
    expect(defaultCssPath).toBe("src/");
    expect(buildSimilarityCssCommandArgs(0.9)).toEqual(["--threshold", "0.9", "--min-size", "3", "src/"]);
    expect(buildSimilarityCssCommandArgs(0.87, "src/lib")).toEqual([
      "--threshold",
      "0.87",
      "--min-size",
      "3",
      "src/lib",
    ]);
    expect(isSimilarityCssSupported("darwin")).toBe(true);
    expect(isSimilarityCssSupported("linux")).toBe(true);
    expect(isSimilarityCssSupported("win32")).toBe(false);
  });

  it("keeps generated schemas and target artifacts outside similarity scans", () => {
    expect(similarityScanExcludePatterns).toEqual(
      expect.arrayContaining(["src-tauri/target", "src-tauri/gen/schemas"]),
    );
  });

  it("uses pathToFileURL semantics for direct execution detection", () => {
    const scriptPath = "/tmp/work tree/ユニコード/scripts/similarity-report.ts";
    const scriptUrl = pathToFileURL(scriptPath).href;

    expect(isSimilarityReportEntrypoint(scriptUrl, scriptPath)).toBe(true);
    expect(isSimilarityReportEntrypoint(scriptUrl, "/tmp/work tree/ユニコード/src/importer.ts")).toBe(false);
    expect(isSimilarityReportEntrypoint(scriptUrl, undefined)).toBe(false);
  });

  it("keeps mise report task routed through the package script entrypoint", () => {
    const miseToml = ["mise.toml", "mise/format.toml", "mise/lint.toml", "mise/quality.toml", "mise/test.toml"]
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");

    expect(miseToml).toContain('["report:similarity"]');
    expect(miseToml).toContain('run = "node ./scripts/similarity-report.ts"');
    expect(miseToml).toContain('"cargo:similarity-css" = { version = "0.5.0", os = ["linux", "macos"] }');
  });

  it("evaluates the TypeScript gate before the CSS skip and forwards parsed CSS scan arguments", () => {
    const similarityReportSource = readFileSync("scripts/similarity-report.ts", "utf8");
    const gatePosition = similarityReportSource.indexOf(
      "const gateDiagnostic = evaluateSimilarityReportGate(result.stdout);",
    );
    const cssSkipPosition = similarityReportSource.indexOf("if (!isSimilarityCssSupported())");

    expect(gatePosition).toBeGreaterThanOrEqual(0);
    expect(cssSkipPosition).toBeGreaterThanOrEqual(0);
    expect(gatePosition).toBeLessThan(cssSkipPosition);
    expect(similarityReportSource).toContain("...buildSimilarityCssCommandArgs(threshold, targetPath)");
    expect(similarityReportSource).toContain("buildSimilarityCssSummary(cssResult.stdout, threshold, targetPath)");
  });
});
