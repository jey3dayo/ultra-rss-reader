import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const similarityThresholds = [0.95, 0.9, 0.87] as const;
export const defaultThreshold = 0.9;
export const defaultPath = "src/";
export const defaultCssPath = "src/";
export const cssSimilarityMinSize = 3;
export const similarityCssSupportedPlatforms = ["darwin", "linux"] as const;
export const defaultRustPath = "src-tauri/src/";
export const similarityRustSupportedPlatforms = ["darwin", "linux"] as const;
export const similarityUsage = `Usage: node scripts/similarity-report.ts [${similarityThresholds.join("|")}] [path]`;
export const similarityScanExcludePatterns = [
  "node_modules",
  "dist",
  "src-tauri/target",
  "tmp",
  "storybook-static",
  "test-results",
  "playwright-report",
  "src-tauri/gen/schemas",
] as const;
const similarityScanBaseline = {
  functionPairs: 46,
  similarTypePairs: 21,
  typeLiteralPairs: 1,
} as const;
const similarityCssScanBaseline = {
  totalRules: 101,
  exactDuplicates: 0,
  similarStyles: 9,
  bemVariations: 9,
} as const;

type SimilarityThreshold = (typeof similarityThresholds)[number];

export type SimilarityPair = {
  similarityPercent: number;
  score: number;
  averageLines: number;
  firstPath: string;
  firstSymbol: string;
  secondPath: string;
  secondSymbol: string;
};

export type SimilarityTypeSummary = {
  similarTypePairs: number;
  mixedTypePairs: number;
  typeLiteralPairs: number;
  totalTypePairs: number;
  reportedTypePairDrift: number;
};

export type SimilarityCssSummary = {
  totalRules: number;
  exactDuplicates: number;
  similarStyles: number;
  bemVariations: number;
};

export type SimilarityRustSummary = {
  duplicatePairs: number;
};

export type SimilarityParseDiagnostics = {
  pairs: SimilarityPair[];
  skippedSimilarityBlocks: number;
};

export type SimilarityReportGateDiagnostic = {
  exitCode: number;
  message: string;
};

type SimilarityFalsePositive = {
  id: string;
  classification: "domain-boundary" | "cache-helper-vs-hook-lifecycle" | "hook-lifecycle-baseline";
  paths: readonly string[];
  symbols: readonly string[];
  decision: string;
  reviewUnit: string;
};

export const similarityFalsePositiveBaseline = [
  {
    id: "article-auto-mark-vs-browser-webview-sync",
    classification: "hook-lifecycle-baseline",
    paths: [
      "src/components/reader/hooks/article/use-article-auto-mark.ts",
      "src/components/reader/hooks/browser/use-browser-webview-sync.ts",
    ],
    symbols: ["useArticleAutoMark", "useBrowserWebviewSync"],
    decision:
      "Do not share auto-read timer/mutation rollback with embedded browser native create/resize/focus lifecycle.",
    reviewUnit: "Review future work inside article auto-marking or browser WebView sync separately.",
  },
  {
    id: "article-auto-mark-vs-browser-overlay-focus-return",
    classification: "hook-lifecycle-baseline",
    paths: [
      "src/components/reader/hooks/article/use-article-auto-mark.ts",
      "src/components/reader/hooks/browser/use-browser-overlay-focus-return.ts",
    ],
    symbols: ["useArticleAutoMark", "useBrowserOverlayFocusReturn"],
    decision: "Do not share auto-read timer/mutation lifecycle with DOM focus-return scheduling.",
    reviewUnit: "Review future work inside article auto-marking or overlay focus-return separately.",
  },
  {
    id: "article-auto-mark-vs-browser-overlay-close",
    classification: "hook-lifecycle-baseline",
    paths: [
      "src/components/reader/hooks/article/use-article-auto-mark.ts",
      "src/components/reader/hooks/article/use-article-browser-overlay-close.ts",
    ],
    symbols: ["useArticleAutoMark", "useArticleBrowserOverlayClose"],
    decision: "Do not share auto-read timer/mutation lifecycle with browser overlay close in-flight guards.",
    reviewUnit: "Review future work inside article auto-marking or browser overlay close guards separately.",
  },
  {
    id: "account-cache-patcher-vs-browser-bounds-lifecycle",
    classification: "cache-helper-vs-hook-lifecycle",
    paths: [
      "src/components/settings/account-detail/query-cache.ts",
      "src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts",
    ],
    symbols: ["patchCachedAccount", "useBrowserWebviewBoundsSync"],
    decision: "Do not share account cache array mutation with browser layout effect cancellation and native sync.",
    reviewUnit: "Treat cache helpers as standalone data updates; investigate only large hook lifecycle pairs.",
  },
  {
    id: "browser-bounds-lifecycle-vs-updater-lifecycle",
    classification: "hook-lifecycle-baseline",
    paths: ["src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts", "src/hooks/use-updater.ts"],
    symbols: ["useBrowserWebviewBoundsSync", "useUpdater"],
    decision: "Keep lifecycle hooks separate unless the duplicated unit is only cancellation/disposal plumbing.",
    reviewUnit: "Review with min-lines/min-tokens high enough to exclude tiny callback-shape matches.",
  },
  {
    id: "scroll-overflow-state-vs-subscription-review-candidates",
    classification: "domain-boundary",
    paths: [
      "src/components/settings/hooks/use-scroll-overflow-state.ts",
      "src/lib/subscriptions/subscription-review-candidates.ts",
    ],
    symbols: ["useScrollOverflowState", "buildSubscriptionReviewCandidates"],
    decision: "Do not share scroll overflow observer state with subscription review candidate scoring.",
    reviewUnit: "Review settings scroll overflow and subscription review candidate scoring separately.",
  },
  {
    id: "browser-bounds-lifecycle-vs-sidebar-account-selection",
    classification: "hook-lifecycle-baseline",
    paths: [
      "src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts",
      "src/components/reader/hooks/sidebar/use-sidebar-account-selection.ts",
    ],
    symbols: ["useBrowserWebviewBoundsSync", "useSidebarAccountSelection"],
    decision: "Do not share native browser bounds sync lifecycle with sidebar account selection side effects.",
    reviewUnit: "Review browser WebView bounds sync and sidebar account selection separately.",
  },
  {
    id: "feed-tree-drag-vs-folder-tree-drag",
    classification: "hook-lifecycle-baseline",
    paths: [
      "src/components/reader/hooks/feed-tree/use-feed-tree-pointer-drag-events.ts",
      "src/components/reader/hooks/feed-tree/use-folder-tree-pointer-drag-events.ts",
    ],
    symbols: ["useFeedTreePointerDragEvents", "useFolderTreePointerDragEvents"],
    decision:
      "Keep the pointer-drag session hooks separate: the shared unit is session plumbing, drop semantics differ (feed assignment vs folder reorder), and the shared outcome/target logic already lives in src/lib/sidebar/tree-drag-outcome and tree-drop-target.",
    reviewUnit: "Review feed-tree drag and folder-tree drag separately; revisit only if a third drag surface appears.",
  },
  {
    id: "feed-tree-drag-vs-credential-draft-commit",
    classification: "domain-boundary",
    paths: [
      "src/components/reader/hooks/feed-tree/use-feed-tree-pointer-drag-events.ts",
      "src/components/settings/hooks/account-detail/account-detail-credential-draft-commit.ts",
    ],
    symbols: ["useFeedTreePointerDragEvents", "createCredentialDraftCommitter"],
    decision:
      "Do not share pointer drag session handling with credential draft commit phases; shape-only similarity across domains.",
    reviewUnit: "Review reader drag events and settings credential draft commits separately.",
  },
  {
    id: "folder-tree-drag-vs-credential-draft-commit",
    classification: "domain-boundary",
    paths: [
      "src/components/reader/hooks/feed-tree/use-folder-tree-pointer-drag-events.ts",
      "src/components/settings/hooks/account-detail/account-detail-credential-draft-commit.ts",
    ],
    symbols: ["useFolderTreePointerDragEvents", "createCredentialDraftCommitter"],
    decision:
      "Do not share pointer drag session handling with credential draft commit phases; shape-only similarity across domains.",
    reviewUnit: "Review reader drag events and settings credential draft commits separately.",
  },
] as const satisfies readonly SimilarityFalsePositive[];

export function parseSimilarityPairs(output: string): SimilarityPair[] {
  return parseSimilarityOutput(output).pairs;
}

export function parseSimilarityOutput(output: string): SimilarityParseDiagnostics {
  const [functionSimilarityOutput] = output.split(/^=== Type Similarity ===$/m);
  const lines = (functionSimilarityOutput ?? output).split("\n");
  const pairs: SimilarityPair[] = [];
  let skippedSimilarityBlocks = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]?.trim();
    if (!line?.startsWith("Similarity:")) {
      continue;
    }

    const similarity = line.match(
      /^Similarity: ([0-9.]+)%, Score: ([0-9.]+) points \(lines \d+~\d+, avg: ([0-9.]+)\)$/,
    );
    if (!similarity) {
      skippedSimilarityBlocks += 1;
      continue;
    }

    const first = parseSimilarityPairLine(lines[index + 1]);
    const second = parseSimilarityPairLine(lines[index + 2]);
    if (!first || !second) {
      skippedSimilarityBlocks += 1;
      continue;
    }

    pairs.push({
      similarityPercent: Number(similarity[1]),
      score: Number(similarity[2]),
      averageLines: Number(similarity[3]),
      firstPath: first.path,
      firstSymbol: first.symbol,
      secondPath: second.path,
      secondSymbol: second.symbol,
    });
  }

  return {
    pairs,
    skippedSimilarityBlocks,
  };
}

function parseSimilarityPairLine(line: string | undefined): { path: string; symbol: string } | null {
  const match = line?.trim().match(/^(.+):\d+-\d+(?:\s+(.*))?$/);
  if (!match) {
    return null;
  }

  return {
    path: match[1] ?? "",
    symbol: match[2] ?? "",
  };
}

export function findFalsePositiveMatch(pair: SimilarityPair): SimilarityFalsePositive | null {
  const pairPaths = new Set([pair.firstPath, pair.secondPath]);
  const pairSymbols = new Set([pair.firstSymbol, pair.secondSymbol]);

  return (
    similarityFalsePositiveBaseline.find(
      (item) =>
        item.paths.every((path) => pairPaths.has(path)) && item.symbols.every((symbol) => pairSymbols.has(symbol)),
    ) ?? null
  );
}

export function buildSimilaritySummary(output: string): string {
  const diagnostics = parseSimilarityOutput(output);
  const pairs = diagnostics.pairs;
  const typeSummary = parseSimilarityTypeSummary(output);
  const matchedFalsePositives = pairs.map(findFalsePositiveMatch).filter((item) => item !== null);
  const matchedIds = new Set(matchedFalsePositives.map((item) => item.id));
  const unmatchedFalsePositives = similarityFalsePositiveBaseline.filter((item) => !matchedIds.has(item.id));

  return [
    "Similarity scan baseline",
    `thresholds: ${similarityThresholds.join(" / ")}`,
    `current command: similarity-ts --threshold ${defaultThreshold} ${defaultPath}`,
    `scan excludes: ${similarityScanExcludePatterns.join(" / ")}`,
    "reading rule: use 0.95 for near-copy candidates, 0.9 for TODO triage, and 0.87 for broad discovery.",
    "filtering rule: raise --min-lines/--min-tokens before extracting helpers from tiny callback-shape matches.",
    `function pairs: ${pairs.length}`,
    `unparsed similarity blocks: ${diagnostics.skippedSimilarityBlocks}`,
    `scan baseline function pairs: ${similarityScanBaseline.functionPairs}`,
    `type pairs: ${typeSummary.totalTypePairs} (types: ${typeSummary.similarTypePairs}, mixed: ${typeSummary.mixedTypePairs}, type literals: ${typeSummary.typeLiteralPairs})`,
    `type pair report drift: ${typeSummary.reportedTypePairDrift}`,
    `scan baseline type pairs: ${similarityScanBaseline.similarTypePairs + similarityScanBaseline.typeLiteralPairs} (types: ${similarityScanBaseline.similarTypePairs}, type literals: ${similarityScanBaseline.typeLiteralPairs})`,
    `allowlisted false positives present: ${matchedFalsePositives.length}`,
    `allowlisted false positives absent: ${unmatchedFalsePositives.length}`,
    ...matchedFalsePositives.map((item) => `- present ${item.id}: ${item.decision}`),
    ...unmatchedFalsePositives.map((item) => `- absent ${item.id}: ${item.reviewUnit}`),
  ].join("\n");
}

export function parseSimilarityCssSummary(output: string): SimilarityCssSummary {
  return {
    totalRules: readOptionalCount(output, /^Total rules analyzed: (\d+)$/m),
    exactDuplicates: readOptionalCount(output, /^Exact duplicates: (\d+)$/m),
    similarStyles: readOptionalCount(output, /^Similar styles: (\d+)$/m),
    bemVariations: readOptionalCount(output, /^BEM components: (\d+)$/m),
  };
}

export function buildSimilarityCssSummary(
  output: string,
  threshold: SimilarityThreshold = defaultThreshold,
  targetPath = defaultCssPath,
): string {
  const summary = parseSimilarityCssSummary(output);

  return [
    "CSS similarity scan baseline",
    `current command: mise exec -- similarity-css --threshold ${threshold} --min-size ${cssSimilarityMinSize} ${targetPath}`,
    `rules: ${summary.totalRules}`,
    `exact duplicates: ${summary.exactDuplicates}`,
    `similar styles: ${summary.similarStyles}`,
    `BEM components: ${summary.bemVariations}`,
    `scan baseline rules: ${similarityCssScanBaseline.totalRules}`,
    `scan baseline exact duplicates: ${similarityCssScanBaseline.exactDuplicates}`,
    `scan baseline similar styles: ${similarityCssScanBaseline.similarStyles}`,
    `scan baseline BEM components: ${similarityCssScanBaseline.bemVariations}`,
  ].join("\n");
}

export function parseSimilarityRustSummary(output: string): SimilarityRustSummary {
  return {
    duplicatePairs: readOptionalCount(output, /^Total duplicate pairs found: (\d+)$/m),
  };
}

export function buildSimilarityRustSummary(
  output: string,
  threshold: SimilarityThreshold = defaultThreshold,
  targetPath = defaultRustPath,
): string {
  const summary = parseSimilarityRustSummary(output);

  return [
    "Rust similarity scan (report-only)",
    `current command: mise exec -- similarity-rs --threshold ${threshold} ${targetPath}`,
    `duplicate pairs: ${summary.duplicatePairs}`,
    "gate: disabled; review candidates manually before any refactor.",
  ].join("\n");
}

export function evaluateSimilarityReportGate(output: string): SimilarityReportGateDiagnostic | null {
  const parseDiagnostics = parseSimilarityOutput(output);
  const typeSummary = parseSimilarityTypeSummary(output);
  const messages: string[] = [];

  if (parseDiagnostics.skippedSimilarityBlocks > 0) {
    messages.push(`unparsed similarity blocks: ${parseDiagnostics.skippedSimilarityBlocks}`);
  }

  if (typeSummary.reportedTypePairDrift !== 0) {
    messages.push(`type pair report drift: ${typeSummary.reportedTypePairDrift}`);
  }

  if (messages.length === 0) {
    return null;
  }

  return {
    exitCode: 1,
    message: `Similarity report gate failed: ${messages.join("; ")}`,
  };
}

export function parseSimilarityTypeSummary(output: string): SimilarityTypeSummary {
  const namedTypePairTotal = readOptionalCount(output, /Total similar type pairs found: (\d+)/);
  const typeLiteralPairTotal = readOptionalCount(output, /Total similar type literal pairs found: (\d+)/);
  const mixedTypePairTotal = readOptionalCount(output, /Total type literal pairs found: (\d+)/);
  const totalTypePairs = namedTypePairTotal + mixedTypePairTotal + typeLiteralPairTotal;
  let similarTypePairs = 0;
  let mixedTypePairs = 0;
  let typeLiteralPairs = 0;
  const lines = output.split("\n");

  for (let index = 0; index + 1 < lines.length; index += 1) {
    const first = typePairMarker(lines[index]);
    if (!first) {
      continue;
    }
    const second = typePairMarker(lines[index + 1]);
    if (first === "similar-type" && second === "similar-type") {
      similarTypePairs += 1;
    } else if (first === "type-literal" && second === "type-literal") {
      typeLiteralPairs += 1;
    } else if (
      (first === "similar-type-literal" && second === "similar-type") ||
      (first === "similar-type" && second === "similar-type-literal")
    ) {
      mixedTypePairs += 1;
    } else {
      continue;
    }
    index += 1;
  }

  return {
    similarTypePairs,
    mixedTypePairs,
    typeLiteralPairs,
    totalTypePairs,
    reportedTypePairDrift: totalTypePairs - similarTypePairs - mixedTypePairs - typeLiteralPairs,
  };
}

function typePairMarker(line: string): string | undefined {
  const marker = line.match(/\s(similar-type-literal|similar-type|type-literal):\s/)?.[1];
  return marker ?? (line.trimEnd().endsWith(" (type)") ? "similar-type" : undefined);
}

function readOptionalCount(output: string, pattern: RegExp): number {
  const match = output.match(pattern);
  return match === null ? 0 : Number(match[1]);
}

export function readThreshold(rawValue: string | undefined): SimilarityThreshold {
  if (rawValue === undefined) {
    return defaultThreshold;
  }

  if (isSimilarityThreshold(rawValue)) {
    return Number(rawValue) as SimilarityThreshold;
  }

  throw new Error(`Unsupported similarity threshold: ${rawValue}. Use ${similarityThresholds.join(", ")}.`);
}

function isSimilarityThreshold(rawValue: string): rawValue is `${SimilarityThreshold}` {
  return similarityThresholds.some((threshold) => rawValue === String(threshold));
}

export function buildSimilarityCommandArgs(threshold: SimilarityThreshold, targetPath: string): string[] {
  return [
    "exec",
    "similarity-ts",
    "--threshold",
    String(threshold),
    ...similarityScanExcludePatterns.flatMap((pattern) => ["--exclude", pattern]),
    targetPath,
  ];
}

export function buildSimilarityCssCommandArgs(threshold: SimilarityThreshold, targetPath = defaultCssPath): string[] {
  return ["--threshold", String(threshold), "--min-size", String(cssSimilarityMinSize), targetPath];
}

export function buildSimilarityRustCommandArgs(threshold: SimilarityThreshold, targetPath = defaultRustPath): string[] {
  return ["similarity-rs", "--threshold", String(threshold), targetPath];
}

export function isSimilarityCssSupported(platform: NodeJS.Platform = process.platform): boolean {
  return similarityCssSupportedPlatforms.some((supportedPlatform) => supportedPlatform === platform);
}

export function isSimilarityRustSupported(platform: NodeJS.Platform = process.platform): boolean {
  return similarityRustSupportedPlatforms.some((supportedPlatform) => supportedPlatform === platform);
}

export function normalizeSimilarityTargetPath(targetPath: string): string {
  // path.resolve collapses ./, ../, duplicate and platform separators, so
  // every spelling of the default scan root compares equal.
  return path.resolve(targetPath.replaceAll("\\", "/"));
}

export function shouldRunRustSimilarityScan(targetPath = defaultPath): boolean {
  return normalizeSimilarityTargetPath(targetPath) === normalizeSimilarityTargetPath(defaultPath);
}

export function runSimilarityReport(args: readonly string[] = process.argv.slice(2)): void {
  if (args[0] === "--help" || args[0] === "-h") {
    console.log(similarityUsage);
    console.log("Thresholds: 0.95 near-copy, 0.9 TODO triage, 0.87 broad discovery.");
    return;
  }

  const threshold = readThreshold(args[0]);
  const targetPath = args[1] ?? defaultPath;
  const result = spawnSync("pnpm", buildSimilarityCommandArgs(threshold, targetPath), {
    encoding: "utf8",
  });

  if (result.error !== undefined) {
    process.stderr.write(`Failed to run similarity-ts via pnpm: ${result.error.message}\n`);
    process.exit(1);
  }

  if (result.status !== 0) {
    process.stderr.write(`similarity-ts exited with status ${result.status ?? "unknown"}.\n`);
    process.stderr.write(result.stderr);
    process.stderr.write(result.stdout);
    process.exit(result.status ?? 1);
  }

  process.stdout.write(result.stdout);
  process.stdout.write("\n");
  const summary = buildSimilaritySummary(result.stdout);
  process.stdout.write(summary);
  process.stdout.write("\n");

  const gateDiagnostic = evaluateSimilarityReportGate(result.stdout);
  if (gateDiagnostic !== null) {
    process.stderr.write(`${gateDiagnostic.message}\n`);
    process.exit(gateDiagnostic.exitCode);
  }

  if (!isSimilarityCssSupported()) {
    process.stdout.write("\nCSS similarity scan skipped: similarity-css is pinned for Linux/macOS only.\n");
  } else {
    const cssResult = spawnSync(
      "mise",
      ["exec", "--", "similarity-css", ...buildSimilarityCssCommandArgs(threshold, targetPath)],
      {
        encoding: "utf8",
      },
    );

    if (cssResult.error !== undefined) {
      process.stderr.write(`Failed to run similarity-css through mise: ${cssResult.error.message}\n`);
      process.exit(1);
    }

    if (cssResult.status !== 0) {
      process.stderr.write(`similarity-css exited with status ${cssResult.status ?? "unknown"}.\n`);
      process.stderr.write(cssResult.stderr);
      process.stderr.write(cssResult.stdout);
      process.exit(cssResult.status ?? 1);
    }

    process.stdout.write("\n");
    process.stdout.write(cssResult.stdout);
    process.stdout.write("\n");
    process.stdout.write(buildSimilarityCssSummary(cssResult.stdout, threshold, targetPath));
    process.stdout.write("\n");
  }

  if (!shouldRunRustSimilarityScan(targetPath)) {
    process.stdout.write("\nRust similarity scan skipped: custom target path scopes the TypeScript/CSS scan.\n");
    return;
  }

  if (!isSimilarityRustSupported()) {
    process.stdout.write("\nRust similarity scan skipped: similarity-rs is pinned for Linux/macOS only.\n");
    return;
  }

  const rustResult = spawnSync("mise", ["exec", "--", ...buildSimilarityRustCommandArgs(threshold)], {
    encoding: "utf8",
  });

  if (rustResult.error !== undefined) {
    process.stderr.write(`Failed to run similarity-rs through mise: ${rustResult.error.message}\n`);
    process.exit(1);
  }

  if (rustResult.status !== 0) {
    process.stderr.write(`similarity-rs exited with status ${rustResult.status ?? "unknown"}.\n`);
    process.stderr.write(rustResult.stderr);
    process.stderr.write(rustResult.stdout);
    process.exit(rustResult.status ?? 1);
  }

  process.stdout.write("\n");
  process.stdout.write(rustResult.stdout);
  process.stdout.write("\n");
  process.stdout.write(buildSimilarityRustSummary(rustResult.stdout, threshold));
  process.stdout.write("\n");
}

export function isSimilarityReportEntrypoint(importMetaUrl: string, argvPath: string | undefined): boolean {
  return typeof argvPath === "string" && importMetaUrl === pathToFileURL(argvPath).href;
}

const isMainModule = isSimilarityReportEntrypoint(import.meta.url, process.argv[1]);

if (isMainModule) {
  runSimilarityReport();
}
