---
type: record
title: Similarity Pair Classification
description: Dated triage record for similarity-ts function and type pairs at threshold 0.9; durable heuristics live in similarity-false-positives.md.
resource: urn:ultra-rss-reader:docs:similarity-pair-classification
tags: [category/quality, audience/agent, audience/developer, status/historical]
timestamp: 2026-09-22
audience: agent, developer
owner: project-maintainers
---

# Similarity Pair Classification

Triage record for `similarity-ts --threshold 0.9 src/` at commit `5a645904fbb896b111a3b1f84f261435cbdad7f0` (includes #327). The durable scan rules live in [../.claude/rules/quality-policy.md](../.claude/rules/quality-policy.md); hub-noise heuristics and allowlist limits live in [../.claude/rules/similarity-false-positives.md](../.claude/rules/similarity-false-positives.md). This file is the pair-level inventory those counts must explain.

Each row records **both paths and symbols** so later scans can diff pair sets without relying on symbol names alone.

## Scan contract

| Metric | Count at scanSha | Display baseline in scripts/similarity-report.ts |
| --- | ---: | ---: |
| Function pairs | 38 | 38 |
| Named type pairs | 17 | 17 |
| Type literal pairs | 0 | 0 |
| CSS rules / exact / similar / BEM | 98 / 0 / 8 / 10 | 98 / 0 / 8 / 10 |

Re-pin rule: compare **pair sets** (path + symbol on each side), not totals alone. Rows are not deleted when a pair disappears; mark the row `removed-at-<sha>` in a follow-up edit instead.

Note: the "Display baseline" column above records the values in effect at scanSha. The current display baselines live in `scripts/similarity-report.ts` and have since moved (as of 2027-01-02: function pairs 46, named type pairs 21, type literal pairs 1, CSS 101 / 0 / 9 / 9). This table is the scan-time record, not the current baseline.

### Allowlist entries absent from this scan

Three function allowlist ids did not match any pair at scanSha (scan still lists them as `absent` in the report summary): `article-auto-mark-vs-browser-webview-sync`, `article-auto-mark-vs-browser-overlay-focus-return`, `article-auto-mark-vs-browser-overlay-close`. Keep the ids until a scan omits them long enough to justify removal. The removal decision for these ids and the extraction decisions for the `pending` rows below are tracked in Issue #1572.

2027-01-02 rescan decision (Issue #1572): `mise run report:similarity` on `origin/main` `22f929e5b` still listed all three ids as `absent`, while their four target files and symbols still exist. They have been omitted since scanSha (about 3.5 months), so they were removed from `similarityFalsePositiveBaseline` in `scripts/similarity-report.ts`. The same rescan lists three other allowlist ids as `absent` (`account-cache-patcher-vs-browser-bounds-lifecycle`, `browser-bounds-lifecycle-vs-updater-lifecycle`, `browser-bounds-lifecycle-vs-sidebar-account-selection`); they were present at scanSha and are kept. The rescan reported 133 function pairs and 51 type pairs (44 named, 6 mixed, 1 type literal) plus CSS 139 / 0 / 69 / 22, all above the display baseline in `scripts/similarity-report.ts` (46 / 21 / 1, CSS 101 / 0 / 9 / 9). The display baseline was not re-pinned in this change.

## Function pairs (38)

| Similarity % | Path A | Symbol A | Path B | Symbol B | Classification | Rationale |
| --- | --- | --- | --- | --- | --- | --- |
| 91.37 | `src/components/reader/hooks/feed-tree/use-feed-tree-pointer-drag-events.ts` | `useFeedTreePointerDragEvents` | `src/components/reader/hooks/sidebar/feed-tree-presence-output.ts` | `buildOutput` | structural-noise | Pointer-drag session hook vs feed-tree presence output builder; shape-only across hook and pure builder layers. |
| 92.70 | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | `src/hooks/use-updater.ts` | `useUpdater` | false-positive | allowlist browser-bounds-lifecycle-vs-updater-lifecycle |
| 90.16 | `src/components/reader/hooks/article-list/use-article-list-effects.ts` | `useArticleListEffects` | `src/components/reader/hooks/sidebar/use-sidebar-nav-button-trailing.ts` | `useSidebarNavButtonTrailing` | structural-noise | Unrelated article-list and sidebar button lifecycle hooks; effect/callback plumbing shape. |
| 94.29 | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | `src/components/reader/hooks/sidebar/use-sidebar-account-selection.ts` | `useSidebarAccountSelection` | false-positive | allowlist browser-bounds-lifecycle-vs-sidebar-account-selection |
| 90.00 | `src/components/reader/hooks/article-list/use-article-list-effects.ts` | `useArticleListEffects` | `src/lib/account/add-account-form.ts` | `buildAddAccountPayload` | structural-noise | Article-list lifecycle hook vs pure add-account payload builder; shape-only across layers. |
| 90.58 | `src/components/settings/hooks/use-scroll-overflow-state.ts` | `useScrollOverflowState` | `src/lib/subscriptions/subscription-review-candidates.ts` | `buildSubscriptionReviewCandidates` | false-positive | allowlist scroll-overflow-state-vs-subscription-review-candidates |
| 91.57 | `src/hooks/use-mouse-navigation.ts` | `useMouseNavigation` | `src/hooks/use-updater.ts` | `useUpdater` | structural-noise | useUpdater is structural noise per similarity-false-positives.md; both are global lifecycle hooks. |
| 90.75 | `src/components/settings/hooks/account-detail/use-account-detail-danger-zone.ts` | `handleDelete` | `src/hooks/use-updater.ts` | `useUpdater` | structural-noise | useUpdater is structural noise; settings danger-zone handler vs updater lifecycle. |
| 94.29 | `src/components/reader/hooks/browser/use-browser-debug-geometry-events.ts` | `useBrowserDebugGeometryEvents` | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | hub-noise | useBrowserWebviewBoundsSync hub; triage by symbol frequency |
| 92.70 | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | `src/hooks/use-mouse-navigation.ts` | `useMouseNavigation` | hub-noise | useBrowserWebviewBoundsSync hub; triage by symbol frequency |
| 92.70 | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | `src/components/reader/hooks/browser/use-browser-webview-load-timeout.ts` | `useBrowserWebviewLoadTimeout` | hub-noise | useBrowserWebviewBoundsSync hub; triage by symbol frequency |
| 90.19 | `src/components/reader/hooks/sidebar/use-sidebar-account-switcher.ts` | `useAccountSwitcherViewModel` | `src/components/settings/hooks/use-scroll-overflow-state.ts` | `useScrollOverflowState` | structural-noise | Sidebar controller view-model hook vs settings scroll-overflow observer hook; unrelated owners. |
| 92.22 | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | `src/components/subscriptions-index/hooks/use-subscriptions-index-escape.ts` | `useSubscriptionsIndexEscape` | hub-noise | useBrowserWebviewBoundsSync hub; triage by symbol frequency |
| 92.86 | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | `src/components/settings/hooks/account-detail/use-account-detail-danger-zone.ts` | `handleDelete` | hub-noise | useBrowserWebviewBoundsSync hub; triage by symbol frequency |
| 92.70 | `src/components/reader/hooks/browser/use-browser-overlay-shortcuts.ts` | `useBrowserOverlayShortcuts` | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | hub-noise | useBrowserWebviewBoundsSync hub; triage by symbol frequency |
| 91.22 | `src/components/reader/hooks/browser/use-browser-debug-geometry-events.ts` | `useBrowserDebugGeometryEvents` | `src/components/reader/hooks/sidebar/use-sidebar-account-selection.ts` | `useSidebarAccountSelection` | structural-noise | Browser lifecycle hook vs sidebar account selection side effects; shape-only. |
| 92.65 | `src/components/reader/hooks/browser/use-browser-webview-load-timeout.ts` | `useBrowserWebviewLoadTimeout` | `src/components/reader/hooks/sidebar/use-sidebar-account-selection.ts` | `useSidebarAccountSelection` | structural-noise | Browser lifecycle hook vs sidebar account selection; not reported in 2027-01-02 rescan. |
| 90.63 | `src/components/reader/hooks/browser/use-browser-webview-bounds-sync.ts` | `useBrowserWebviewBoundsSync` | `src/components/settings/account-detail/query-cache.ts` | `patchCachedAccount` | false-positive | allowlist account-cache-patcher-vs-browser-bounds-lifecycle |
| 92.65 | `src/components/reader/hooks/browser/use-browser-overlay-shortcuts.ts` | `useBrowserOverlayShortcuts` | `src/components/reader/hooks/sidebar/use-sidebar-account-selection.ts` | `useSidebarAccountSelection` | structural-noise | Browser lifecycle hook vs sidebar account selection side effects; shape-only. |
| 90.00 | `src/components/reader/hooks/sidebar/use-sidebar-account-selection.ts` | `useSidebarAccountSelection` | `src/components/settings/account-detail/query-cache.ts` | `patchCachedAccount` | false-positive | Account cache helper is standalone data update; do not merge with sidebar selection lifecycle effects. |
| 93.53 | `src/components/settings/hooks/account-detail/use-account-detail-sync-status-rows.ts` | `useAccountDetailSyncStatusRows` | `src/lib/subscriptions/subscriptions-index.ts` | `buildSubscriptionListRows` | structural-noise | Settings status-row hook vs pure subscription row builder; not reported in 2027-01-02 rescan. |
| 91.00 | `src/components/reader/hooks/browser/use-browser-debug-geometry-events.ts` | `useBrowserDebugGeometryEvents` | `src/components/reader/hooks/browser/use-browser-webview-load-timeout.ts` | `useBrowserWebviewLoadTimeout` | structural-noise | Two browser lifecycle hooks with separate debug-geometry and load-timeout ownership; not reported in 2027-01-02 rescan. |
| 90.98 | `src/components/reader/hooks/browser/use-browser-webview-load-timeout.ts` | `useBrowserWebviewLoadTimeout` | `src/hooks/use-mouse-navigation.ts` | `useMouseNavigation` | structural-noise | Browser lifecycle hook vs global mouse-navigation hook; not reported in 2027-01-02 rescan. |
| 91.57 | `src/components/reader/hooks/browser/use-browser-webview-state-changed.ts` | `useBrowserWebviewStateChanged` | `src/components/settings/hooks/account-detail/use-account-detail-sync-status-rows.ts` | `useAccountDetailSyncStatusRows` | structural-noise | Browser state-change hook vs settings status-row hook; not reported in 2027-01-02 rescan. |
| 91.32 | `src/components/reader/hooks/browser/use-browser-webview-state-changed.ts` | `useBrowserWebviewStateChanged` | `src/lib/subscriptions/subscriptions-index.ts` | `buildSubscriptionListRows` | structural-noise | Browser lifecycle hook vs pure subscription row builder; shape-only across layers. |
| 90.98 | `src/__tests__/hooks/use-browser-webview-sync.node.test.tsx` | `renderBrowserWebviewSync` | `src/components/settings/hooks/account-detail/use-account-detail-sync-status-rows.ts` | `useAccountDetailSyncStatusRows` | false-positive | Test render helper vs production settings hook; not reported in 2027-01-02 rescan. |
| 90.75 | `src/components/settings/hooks/account-detail/use-account-detail-danger-zone.ts` | `handleDelete` | `src/hooks/use-mouse-navigation.ts` | `useMouseNavigation` | structural-noise | Settings danger-zone handler vs global mouse-navigation hook; unrelated owners. |
| 91.51 | `src/components/reader/hooks/browser/use-browser-webview-load-timeout.ts` | `useBrowserWebviewLoadTimeout` | `src/components/settings/hooks/account-detail/use-account-detail-danger-zone.ts` | `handleDelete` | structural-noise | Browser lifecycle hook vs settings danger-zone handler; not reported in 2027-01-02 rescan. |
| 91.25 | `src/components/subscriptions-index/hooks/use-subscriptions-review-clock.ts` | `useSubscriptionsReviewClock` | `src/dev/use-resolved-dev-intent.ts` | `useResolvedDevIntent` | structural-noise | Subscriptions review clock hook vs dev-intent hook; unrelated owners. |
| 91.00 | `src/components/reader/hooks/browser/use-browser-debug-geometry-events.ts` | `useBrowserDebugGeometryEvents` | `src/components/reader/hooks/browser/use-browser-overlay-shortcuts.ts` | `useBrowserOverlayShortcuts` | structural-noise | Two browser lifecycle hooks with separate geometry-debug and overlay-shortcut ownership. |
| 90.98 | `src/components/reader/hooks/browser/use-browser-overlay-shortcuts.ts` | `useBrowserOverlayShortcuts` | `src/hooks/use-mouse-navigation.ts` | `useMouseNavigation` | structural-noise | Browser lifecycle hook vs global mouse-navigation hook; shape-only. |
| 92.94 | `src/__tests__/config/repo-contracts.node.test.ts` | `typescriptFilesUnder` | `src/components/settings/hooks/account-detail/use-account-detail-sync-status-rows.ts` | `useAccountDetailSyncStatusRows` | false-positive | Repo-contract test helper vs production settings hook; not reported in 2027-01-02 rescan. |
| 92.15 | `src/components/settings/hooks/account-detail/use-account-detail-sync-controls.ts` | `resolveAccountDetailSyncWarningDetailLine` | `src/components/settings/hooks/account-detail/use-account-detail-sync-status-rows.ts` | `useAccountDetailSyncStatusRows` | structural-noise | Pure sync-warning line helper vs status-row hook; not reported in 2027-01-02 rescan. |
| 90.45 | `src/components/settings/account-detail/query-cache.ts` | `patchCachedAccount` | `src/components/subscriptions-index/hooks/use-subscriptions-index-escape.ts` | `useSubscriptionsIndexEscape` | false-positive | Account cache helper vs escape-key hook; not reported in 2027-01-02 rescan. |
| 90.19 | `src/components/reader/hooks/browser/use-browser-overlay-shortcuts.ts` | `useBrowserOverlayShortcuts` | `src/components/settings/hooks/account-detail/use-account-detail-danger-zone.ts` | `handleDelete` | structural-noise | Browser lifecycle hook vs settings danger-zone handler; shape-only across owners. |
| 93.68 | `src/hooks/use-articles.ts` | `useArticles` | `src/hooks/use-articles.ts` | `useAccountArticles` | false-positive | Thin wrappers over shared useInfiniteArticleQuery with feed/account-specific query options; not reported in 2027-01-02 rescan. |
| 90.53 | `src/__tests__/config/repo-contracts.node.test.ts` | `typescriptFilesUnder` | `src/components/reader/hooks/browser/use-browser-webview-state-changed.ts` | `useBrowserWebviewStateChanged` | false-positive | Repo-contract test helper vs production browser hook; not reported in 2027-01-02 rescan. |
| 90.04 | `src/components/reader/hooks/browser/use-browser-webview-state-changed.ts` | `useBrowserWebviewStateChanged` | `src/components/settings/hooks/account-detail/use-account-detail-sync-controls.ts` | `resolveAccountDetailSyncWarningDetailLine` | structural-noise | Browser state-change hook vs pure warning-line helper; not reported in 2027-01-02 rescan. |

## Type pairs (17)

Type pairs are recorded here because `similarityFalsePositiveBaseline` cannot match them (parser returns only the function half). See similarity-false-positives.md.

| Similarity % | Path A | Symbol A | Path B | Symbol B | Classification | Rationale |
| --- | --- | --- | --- | --- | --- | --- |
| 100.00 | `src/dev/prod-stubs/use-resolved-dev-intent.ts` | `ResolvedDevIntentState` | `src/dev/use-resolved-dev-intent.ts` | `ResolvedDevIntentState` | false-positive | vite production alias mirror |
| 96.63 | `src/lib/account/add-account-form.ts` | `AddAccountPayload` | `src/lib/account/add-account-form.ts` | `AddAccountFormState` | false-positive | optional vs required serverUrl contract |
| 95.38 | `src/components/reader/sidebar-sources.types.ts` | `SidebarSourcesParams` | `src/components/reader/hooks/article-list/article-list-controller.types.ts` | `UseArticleListSearchParams` | false-positive | one-consumer hook param types |
| 95.00 | `src/components/reader/hooks/sidebar/feed-tree-presence-state.ts` | `LeavingFeedEntry` | `src/components/reader/hooks/sidebar/feed-tree-presence-state.ts` | `LogicalFeedInfo` | false-positive | intentional frozen vs live view models |
| 94.16 | `src/hooks/create-mutation.ts` | `CreateMutationInvalidationDiagnostics` | `src/lib/query/query-invalidation.ts` | `QueryInvalidationIntentMatrixEntry` | false-positive | Local mutation diagnostic payload vs shared invalidation matrix entry; same actionOwner/queryKeys shape by design; not reported in 2027-01-02 rescan. |
| 93.82 | `src/components/settings/hooks/restore-reconciliation.ts` | `DatabaseRestoreAccount` | `src/__tests__/hooks/create-mutation.node.test.tsx` | `TestArgs` | false-positive | removed-at-05202167d: restore-reconciliation.ts deleted; single-field id types only. |
| 93.60 | `src/components/settings/account-detail/sync-section-view.tsx` | `AccountSyncStatusRow` | `src/lib/ui/options.ts` | `OptionWithLabel` | false-positive | Separate settings sync-row and select-option view models that both use label/value. |
| 93.48 | `src/components/settings/settings-page.types.ts` | `SettingsPageControlIdentity` | `src/components/settings/hooks/restore-reconciliation.ts` | `DatabaseRestoreAccount` | false-positive | removed-at-05202167d: restore-reconciliation.ts deleted; single-field id types only. |
| 93.48 | `src/components/settings/settings-page.types.ts` | `SettingsPageControlIdentity` | `src/__tests__/lib/reader-source-articles.node.test.ts` | `Article` | false-positive | Production control identity vs test fixture, both single-field id types. |
| 93.45 | `src/components/settings/hooks/restore-reconciliation.ts` | `DatabaseRestoreAccount` | `src/__tests__/lib/reader-source-articles.node.test.ts` | `Article` | false-positive | removed-at-05202167d: restore-reconciliation.ts deleted; single-field id types only. |
| 93.39 | `src/components/settings/account-detail/sync-section-view.tsx` | `AccountSyncStatusRow` | `src/lib/browser/browser-debug-geometry.ts` | `BrowserDebugGeometryRow` | false-positive | Settings sync-row and browser debug-geometry row view models; both label/value by convention. |
| 93.19 | `src/components/settings/settings-page.types.ts` | `SettingsPageControlIdentity` | `src/__tests__/hooks/create-mutation.node.test.tsx` | `TestArgs` | false-positive | Production control identity vs test fixture, both single-field id types. |
| 93.11 | `src/__tests__/components/use-feed-article-summaries.node.test.tsx` | `HookProps` | `src/lib/query/query-invalidation.ts` | `InvalidateFeedMutationQueriesOptions` | false-positive | Required vs optional accountId contracts in test hook props and query invalidation options; not reported in 2027-01-02 rescan. |
| 93.00 | `src/__tests__/hooks/create-mutation.node.test.tsx` | `TestArgs` | `src/__tests__/lib/reader-source-articles.node.test.ts` | `Article` | false-positive | Two test fixture types that both declare a single id field. |
| 92.80 | `src/__tests__/hooks/use-sidebar-sync.node.test.ts` | `QueryInvalidationSpy` | `src/__tests__/dev/scenarios/runner.node.test.ts` | `InvocationOrderMock` | false-positive | Two test spy shapes exposing different vitest mock fields (calls vs invocationCallOrder). |
| 92.70 | `src/lib/ui/options.ts` | `OptionWithLabel` | `src/lib/browser/browser-debug-geometry.ts` | `BrowserDebugGeometryRow` | false-positive | Select option and browser debug-geometry row view models; both label/value by convention. |
| 90.88 | `src/components/reader/hooks/article-list/article-list-controller.types.ts` | `ArticleListPresentationSearch` | `src/components/reader/hooks/article-list/article-list-controller.types.ts` | `UseArticleListSearchResult` | false-positive | Presentation search is an Omit-derived view of the search result in the same controller contract; not reported in 2027-01-02 rescan. |

### 2027-01-02 rescan of pending rows

All 41 pending rows (28 function, 13 type) are classified in the tables above. In the 2027-01-02 rescan, 22 of them were still reported (15 function, 7 type); the others are marked "not reported in 2027-01-02 rescan" in the Rationale column. Three type rows reference `src/components/settings/hooks/restore-reconciliation.ts`, deleted in `05202167d`; they are marked `removed-at-05202167d` and kept per the re-pin rule. No pending row justified extraction: the reported pairs are hook-lifecycle or hook-vs-pure-helper shape matches, and the type pairs are structurally identical view models, single-field `{ id: string }` identities or fixtures, or test spy shapes. Type pairs cannot be allowlisted (see [../.claude/rules/similarity-false-positives.md](../.claude/rules/similarity-false-positives.md)), so their classification lives only here.

## Measurement Notes

Measured 2026-09-19 at `6e967f4b1`; these are the numbers behind the rules in `similarity-false-positives.md`.

- Hub noise: `similarity-ts --threshold 0.9 src/` reported 40 function pairs. `useBrowserWebviewBoundsSync` appeared in 9 of them, paired with unrelated targets including `patchCachedAccount`, `useSubscriptionsIndexEscape`, and `useAccountDetailSyncStatusRows`; the eight most frequent symbols filled 44 of the 80 pair slots. The no-suppression decision was taken on the same date.
- `createDeferred`: 22 files under `src/__tests__` defined their own copy while 4 imported `tests/helpers/deferred.ts`. `--filter-function createDeferred --threshold 0.9` returned 0 pairs; with `--no-size-penalty` it returned 1478. The 22 copies were removed in commit `1b9bf2bb3`. The first inventory counted 23 files and 26 definitions and both were wrong: the looser pattern `^[[:space:]]*(const|function) createDeferred` also matched `createDeferredCleanup()` in `tauri-event-listeners.node.test.ts` and call sites of the form `const createDeferredResult = createDeferred<...>()`.
