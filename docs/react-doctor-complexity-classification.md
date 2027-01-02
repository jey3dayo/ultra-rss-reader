---
type: record
title: React Doctor Complexity Classification
description: Dated triage record classifying the 27 no-high-complexity-react-function findings now in scope, 25 from Issue #249, useAccountDetailViewProps added once Issue #256's split removed the reason it was excluded, and FeedTreeRow added once Issue #324's set comparison found it unclassified, with a disposition and rationale for each and a structural family where one has been assigned.
resource: urn:ultra-rss-reader:docs:react-doctor-complexity-classification
tags: [category/quality, audience/agent, audience/developer, status/historical]
timestamp: 2026-09-08
audience: agent, developer
owner: project-maintainers
---

# React Doctor Complexity Classification

Triage record for the `no-high-complexity-react-function` findings reported by
`pnpm exec react-doctor . --verbose --scope full --json --json-compact --blocking none --no-score --no-dead-code`
(`oxlint-plugin-react-doctor@0.9.13`) on `f9df8be7c`, covering the remainder of Issue #249. The durable
half of this record — the structural families and the method for triaging a new hit — lives in
[../.claude/rules/react-doctor-triage.md](../.claude/rules/react-doctor-triage.md). Everything below is a
historical snapshot; do not treat the table as a list of code that still has these shapes.

The scan reported 26 findings. 25 of them were classified here on 2026-09-08.
`useAccountDetailViewProps`
(`src/components/settings/hooks/account-detail/use-account-detail-view-props.tsx`) was excluded and
tracked separately as Issue #256, for one stated reason: at cyclomatic 85 / cognitive 106 it was an
order of magnitude above every other finding and needed its own extraction design rather than a
classification row.

**That reason lapsed on 2026-09-18 and the finding now has a row.** Issue #256 measured the
structure and split the four section builders out; the function is 26 / 34, the sixth-highest
cognitive figure rather than 2.5x the next one. #331 then moved its last two single-consumer
derivations to their consumers, and the scan no longer reports it; the row is marked in place.

**A 27th row was added on 2026-09-18 for `FeedTreeRow`.** It was never classified: #302 made it
report, #306 triaged the four warnings that PR added without covering it, and the arithmetic hid
that, because #306 also *fixed* `SidebarNavButton` — so the record kept 26 rows while the scan
reported 25 of them plus one with no row, and 25 = 25 looked correct. Comparing the two sets by
rule, path and function name is what found it; that comparison is Issue #324. The three rows below
whose findings the scan no longer reports are marked in place rather than deleted, because the row
is the record of the decision.

So the table below holds 27 rows, of which the scan reports 24. Its last two are dated later than
the rest. These counts describe the scan this record classifies and are a point-in-time record, not
current totals; the current classified count lives in `scripts/quality/react-doctor-triage.ts`
(`classifiedFindingCount`, 2 in the 2027-01-01 full scan).

## Result

| Classification | Count | Action taken |
| --- | --- | --- |
| must-fix | 0 | — |
| accepted-risk | 27 | Left as-is; each is an intentional single-owner surface whose split is recorded as a net loss below. The 26th is the post-split remainder of `useAccountDetailViewProps`, whose split *was* a net gain and was carried out; the 27th is `FeedTreeRow`, added by the Issue #324 set comparison |
| false-positive | 0 | — |
| suppress | 0 | — |

No finding is a bug, a regression, or a warning introduced by a current change. The one finding that
lives on a render hot path (`ArticleListItem`) inverts the rule's own remedy, so it is accepted risk
rather than must-fix (light presentational subcomponents there are allowed by owner decision, 2026-10-16); see the hot-path row and the observation at the end of this record.

## How The Rule Fires

The pinned `oxlint-plugin-react-doctor` (version in `scripts/quality/react-doctor-pin.json`) reports when `cyclomatic <= 15 && cognitive <= 15` is false —
both thresholds are 15 and the condition is a disjunction, so a function is reported when *either*
metric exceeds 15. `SidebarNavButton` (cyclomatic 15, cognitive 16) was reported on the cognitive
side alone, which is what made it the clearest example; #306 has since taken it under both
thresholds, and the example stands on the measurement rather than on the finding still existing. The rule is `severity: warn`, tagged `test-noise` and `react-jsx-only`, and its recommendation
is to extract independent render branches and state logic into focused components or hooks.

Which metric dominates, read together with nesting depth, is what separates the families below:

- **Cyclomatic-dominant at nesting 1–2** is a flat fan of independent guards in one return or one
  props object. The branches are siblings, not layers.
- **Cognitive-dominant at nesting 3–4** is nested or sequentially dependent conditionals inside
  derivations, effects, or an empty-state block. The number describes real reading cost.

## Method

Every function was read in full. Each row records the responsibility, which metric fired, where the
complexity comes from, whether the code sits on a render hot path, and whether it has side effects.
A row is `accepted-risk` only when splitting it along the rule's recommendation was checked and found
to make something concretely worse — duplicated accessibility wiring, a visibility contract scattered
across files, a hook that cannot be called conditionally, or more component instances on a hot path.

### Counting Conventions

Counts in the Rationale column below are stated so a later reader can reproduce them. Every count was
taken from the reported function's own body on `f9df8be7c`, not from the whole file, and uses these
units:

| Unit | Counted as | Excluded |
| --- | --- | --- |
| optional prop | a member of the component's props type alias with `?:`, at the top level of that alias | nested members inside an object-typed prop; required members |
| store selector | one `useUiStore(` or `usePreferencesStore(` call | store access through `.getState()` |
| query hook | one React Query data hook invoked directly in the body | composed hooks that wrap other hooks, such as `useArticleListSources` and `useArticleListData` |
| term of a conjunction or disjunction | one operand of the `&&` or `\|\|` chain, as written | operands of a nested expression inside one operand |
| reference to a flag | one textual occurrence of the identifier in the body, including its definition | occurrences in the props type or in module scope |
| ternary ladder arm | one result branch of a chained conditional expression | the conditions themselves |
| early return | one `return` statement that exits before the component's final return | the final return |

Where a count would be ambiguous under any of these units, the row states the unit inline instead of
relying on the table.

Rows are grouped into seven families. Membership is by shared *structure and constraint*, never by
shared rule name, shared age, or "not an outlier".

### A. Conditional-surface fan

**Retired 2026-10-16 (owner decision).** `ArticleToolbarActionStrip` (#460), `FeedDetailPanel` (#461) and `SubscriptionDetailPane` (#454) were split along the rule's remedy without scattering the visibility contract. New findings of this shape are no longer accepted by family; split them, or record a fresh per-finding reason.

One return whose complexity is N sibling optional slots and visibility guards describing a single
screen, panel, or card. Extracting each branch yields single-call-site components and moves "what is
visible when" out of the one place a reader looks for it; the guards share the props they read, so
each extracted piece re-receives most of the parent's props.

### B. Shared primitive variant matrix

**Retired 2026-10-16 (owner decision).** `LabeledInputRow` was split in #456 (36/35 → 11/9) with its ARIA wiring kept in one place and covered by tests, and `ConfirmDialogView` followed. New findings of this shape are no longer accepted by family; split them, or record a fresh per-finding reason.

A shared `src/components/shared` or design-system component whose public API is a matrix of optional
props and placement/tone variants. Splitting by variant duplicates the id derivation, ARIA wiring,
and event plumbing that make the variants behave identically — a correctness risk larger than the
complexity it removes.

### C. Settings-view availability chain

Still standing after the 2026-10-16 re-measure: none of its members has been split and all three still report (see the re-measure table). The props-shape change below remains the way out.

A settings view where feature or action availability is decided by long boolean chains over the same
flags. Two shapes occur, and `AccountSyncSectionView` contains both: a conjunction asserting that a
whole optional feature's props were supplied as a set (`AccountDangerZoneView`, and the
`on<Action> && <action>Label` pairs in `AccountSyncSectionView`), and disjunctions over shared busy
flags that gate actions (`DataSettingsView`, and `syncActionDisabled` in `AccountSyncSectionView`).
Either way the chain is one predicate that must be read as a unit, and moving it into a child only
relocates the same terms. Where the shape is prop presence, the real improvement is a props-shape
change — one optional object instead of N optional props — which is a separate design decision.

### D. Reader selection-union dispatch

Hooks that map the reader selection union (feed / folder / tag / recent / account / smart) onto
queries and view state. The arms are mutually exclusive members of one exhaustive contract, and the
Rules of Hooks require every query to be called unconditionally before one is selected — so the fan
cannot be collapsed, only moved to another hook that still calls all of them. See
[reader-article-scope-matrix.md](./reader-article-scope-matrix.md) for the contract these encode.

### E. Container state-resolution chain

**Retired 2026-10-16 (owner decision).** `SettingsModalContent`, the family's reference row, was split in #459 (34/38 → 6/3). New findings of this shape are no longer accepted by family; split them, or record a fresh per-finding reason.

A container whose derivations are sequentially dependent: each step consumes the previous one. These
are not independent branches, so the rule's phrasing does not apply directly. Being extractable as
one hook is not the test: `useAccountDetailViewProps` already was one, and Issue #256 found that a
216-line independent surface was riding along inside it. Check that the chain is what dominates the
function before assigning a finding here.

### F. Platform window-chrome matrix

**Retired 2026-10-16 (owner decision).** `WorkspaceHeader`, the only member, was split in #470/#471 (33/33 → 6/5) without triplicating the header content. New findings of this shape are no longer accepted by family; split them, or record a fresh per-finding reason.

Branching on macOS overlay titlebar vs compact desktop vs browser preview, governed by
[../.claude/rules/tauri-window-chrome.md](../.claude/rules/tauri-window-chrome.md). Splitting per
platform triplicates the header content or scatters drag-region placement.

### G. Opt-in diagnostic surface

A dev diagnostic panel that is lazily imported and rendered only when a preference is on. Its
complexity is the diagnostic payload it exists to display.

## Findings

Metrics are cyclomatic / cognitive as reported. `F` is the family above; `—` means the measured
structure does not fit any family yet and the rationale says why.

| Location | Function | cy | co | F | Classification | Rationale |
| --- | --- | --- | --- | --- | --- | --- |
| `src/components/app-layout.tsx:297` | `WideLayout` | 18 | 16 | A | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Resolves which of account/sidebar/list/content panes are mounted and how each animates. The pane-visibility booleans (`sidebarPaneAvailable`, `shouldShowSidebar`, `shouldShowAccountPane`) are derived once and reused across sibling shells; extracting a shell recomputes or re-receives all of them, and the layout invariant stops being readable in one place. |
| `src/components/debug/focus-debug-hud-view.tsx:60` | `FocusDebugHudView` | 24 | 28 | G | accepted-risk | Debug HUD body. Reached only through `lazy()` in `app-shell.tsx` behind `debug_browser_hud === "true"`, so it is out of the default render path entirely. The branches are the diagnostic states it exists to render (expanded, geometry shown, position cycling, trace present); splitting them scatters the HUD's own contract without shrinking shipped work. |
| `src/components/reader/article-list-item.tsx:25` | `ArticleListItem` | 30 | 28 | A | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | One article row. All data derivation is already extracted to `resolveArticleListItemPresentation`; the remaining count is `cn()` conditional classes for selection style, active pane, read/starred, and preview size. This is the app's highest-frequency render. The list was not virtualized at classification time; it has since been windowed (`useArticleListWindow` in `article-groups-view.tsx`), which bounds the mounted rows, but following the recommendation would still add component instances per row — the remedy makes the hot path worse. Owner decision 2026-10-16: light presentational subcomponents (prop-only, no hooks, store subscriptions, or heavy per-row work) are allowed here, as in the `ArticleListItemSecondaryRow` split; if profiling shows a regression, memoize them or fold them back in. See the observation below for the separate, real hot-path finding here. |
| `src/components/reader/article-list-screen-view.tsx:59` | `ArticleListScreenView` | 18 | 41 | A | accepted-risk (no longer reported: #379) | Loading / empty / list screen states as three early returns. Cognitive-dominant at nesting 4 because the empty branch nests `isHiddenEmptyState` / `isSetupEmptyState` / default ternaries inside a passive-card layout ternary. The three empty variants share the same message, description, and action props and must stay visually consistent, so the branch is the empty-state contract itself. This is the strongest extraction candidate in family A if a future change touches it. |
| `src/components/reader/article-toolbar-view.tsx:165` | `ArticleToolbarActionStrip` | 29 | 36 | A | resolved (split in #460; 6/5 on 2026-10-16) (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Toolbar actions under a mobile/wide duality, where each action is gated by a `show*` × `can*` pair and some actions relocate into an overflow menu. The mobile and desktop arms must expose the same action set with the same enablement, which is exactly what reading them side by side checks. |
| `src/components/reader/command-palette-resource-groups.tsx:44` | `CommandPaletteResourceGroups` | 16 | 14 | A | accepted-risk (fresh per-finding reason, 2027-01-02, #1570; still reported at da86c2bd7, 16/14) | Cyclomatic-only at nesting 2. Five sibling result groups, each `visible && length > 0`, over a recent/search display-state switch. The groups share `getCommandItemValue`, the recent/filtered selection (`visible*`), `headings`, and `handlers`; each group has one call site, so splitting each into a component repeats that plumbing five times and adds component instances inside the palette. The count is a flat fan of sibling guards that the rule's remedy relocates rather than removes. Owner: reader command palette. Revisit if a sixth group appears or a shared group abstraction is introduced. |
| `src/components/reader/feed-tree-folder-section.tsx:38` | `FeedTreeFolderSection` | 17 | 15 | A | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Cyclomatic-only. A folder row whose optional surfaces are drag-drop overlay, selection indicator, context menu, and trailing unread count, each guarded independently. The drop-target data attributes are spread conditionally onto three different elements from the same `canDragFeeds` flag; splitting risks the three drifting apart. |
| `src/components/reader/feed-tree-row.tsx:69` | `FeedTreeRow` | 16 | 15 | A | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Classified 2026-09-18 by the Issue #324 set comparison, which is what found it unclassified; measured at `742a6919b`. Cyclomatic-dominant at nesting 1. One sidebar feed row whose optional surfaces are drag handle, favicon, unread trailing, selection indicator and context menu — but the count is dominated by `feed.isLeaving`, threaded through nine sibling guards: `canDragThisFeed`, `isCurrentSelection`, `registerSidebarNavigationTarget`, the conditional `tabIndex={-1}` spread, the leaving-marker attribute spread, and four handler gates (`onContextMenu`, `onKeyDownCapture`, `onClick`, `onMouseDown`). Those nine must agree: [../.claude/rules/motion-exit-animation.md](../.claude/rules/motion-exit-animation.md) requires a leaving row to leave the tab order, the navigation registry and every pointer path together, and the two comments in the body record why `inert` and a plain `tabIndex={undefined}` do not work here. A split that lets one guard drift leaves a departing row keyboard-reachable or focusable mid-animation, which is the defect the contract exists to prevent. |
| `src/components/reader/folder-select-view.tsx:58` | `FolderSelectView` | 17 | 19 | B | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Same folder field in inline and stacked layouts, with five parallel `compact ? A : B` class picks in the inline arm. Both arms must offer the same select options and the same "new folder" input; the shared option encoding/decoding above the branch is what keeps that true. |
| `src/components/reader/hooks/article-list/use-article-list-sources.ts:89` | `useArticleListSources` | 26 | 29 | D | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Calls eight article queries unconditionally and then selects the primary one from `sourcePlan.sourceKind`, plus eleven `useMemo` calls, eight of them `latest*` normalizations keyed on the same union. The Rules of Hooks forbid making the calls conditional, so the arity of the selection union is a floor on the count; an extracted hook would still call all eight. |
| `src/components/reader/hooks/article-list/use-article-list-view-state.ts:5` | `useArticleListViewState` | 17 | 22 | D | accepted-risk (no longer reported: cause not identified) | Pure derivation of footer modes, primary-source loading, search loading/empty, and setup empty state. Cognitive-dominant at nesting 4 from two ternary ladders — a five-arm one for `isPrimarySourceLoading` and a four-arm one for `setupEmptyState` — that both walk the same selection union in the same order. Splitting them separates two views of one decision that must stay aligned. |
| `src/components/reader/hooks/article/use-article-view-selection.ts:61` | `useArticleViewSelection` | 24 | 31 | D | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Resolves the article pane into one discriminated state (subscriptions-index / browser-only / empty / loading / not-found / article). The guards are ordered precedence rules — the comment on the by-id fetch documents why list membership must not gate opening — so the sequence is the contract. Thirteen store selectors (ten `useUiStore`, three `usePreferencesStore`) and eight query hooks must also be called unconditionally before any of it. |
| `src/components/reader/sidebar-nav-button.tsx:39` | `SidebarNavButton` | 15 | 16 | B | accepted-risk (no longer reported: fixed in #306) | Cognitive-only, and the clearest example of the disjunctive threshold. Shared sidebar row primitive: nested `selected` × `activePane` × `selectedIndicatorMode` class selection plus a string/node trailing slot. Every sidebar row depends on these states matching, which is why they live in one primitive. |
| `src/components/settings/account-detail/danger-zone-view.tsx:46` | `AccountDangerZoneView` | 28 | 17 | C | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Cyclomatic-dominant with cognitive barely over: `hasLocalSyncControls` is a nine-term conjunction asserting the local-sync props were supplied as a set, on top of import/export busy gating. The conjunction is one capability predicate; extracting the local-sync block moves all nine terms with it. |
| `src/components/settings/account-detail/sync-section-view.tsx:62` | `AccountSyncSectionView` | 18 | 19 | C | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Sync settings section with optional progress, status rows, and three optional action buttons that share one `isSyncing \|\| isDevCredentialsRecoveryInFlight` disabled rule. That shared rule is why the buttons are rendered together. |
| `src/components/settings/add-account/account-config-form.tsx:136` | `AccountConfigForm` | 17 | 17 | E | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | The only finding whose complexity is async side-effect control rather than rendering. `isCurrentSubmitSnapshot` is a seven-term latest-only guard and the failure path classifies retryable / auth / generic errors. Both are required by [../.claude/rules/async-side-effect-policy.md](../.claude/rules/async-side-effect-policy.md); splitting the guard away from the submit lifecycle weakens the stale-completion contract it exists to enforce. |
| `src/components/settings/data-settings-view.tsx:52` | `DataSettingsView` | 20 | 11 | C | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | The most cyclomatic-dominant row (cognitive 11, well under the threshold). The count is action availability, not conditional display: there is no `{cond && <Slot/>}` fan here. Lines 99-107 build five availability booleans as disjunctions of the shared busy flags `backingUp`, `vacuuming`, and `openingLogDir`, and those feed the `disabled` prop of five action buttons. Label fallbacks such as `{vacuumActionLabel ?? vacuumLabel}` are defaulting, not slots. Four `*ActionUnavailable` booleans are disjunctions of three, four, five, and five terms over the same busy flags. They are three distinct expressions across four names: `settingsProfileActionUnavailable` and `backupActionUnavailable` are the same five terms. Reading them adjacently is how both the differences and that duplication stay visible. |
| `src/components/settings/settings-modal.tsx:192` | `SettingsModalContent` | 34 | 38 | E | resolved (split in #459; 6/3 on 2026-10-16) (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Sequential resolution of which account the settings modal shows and whether it is locked: `activeSetupAccountId` → `setupVisibleAccount` → `hasSelectedVisibleAccount` → `resolvedSettingsAccountId` → `selectedVisibleAccount` → `isSetupLocked`, each consuming the previous. Not independent branches. The whole chain is extractable as one hook, which is the same work as Issue #256; doing it here without that design would just move the number. |
| `src/components/settings/hooks/account-detail/use-account-detail-view-props.tsx:55` | `useAccountDetailViewProps` | 26 | 34 | — | accepted-risk (no longer reported: split out in #331) | Classified 2026-09-18, after Issue #256's split; re-measured against the source on the same date. Four derivations — the sync-progress value, its summary label, the current-account label, and the verification status — are independent, each read straight from `account` / `isSyncing` / `syncProgress` with no dependency on one another. Three short chains are sequential — `isSetupSyncing`/`isSetupFailed` into `isSetupActive`, `quarantineReason` into `isQuarantined` into `canShowDevCredentialsRecovery`, and `lastSuccessLabel` into `summaryDetail` into `headerSummary` — and none of them dominates the function. No one of those chains accounts for the count, and the family E definition above requires the independent surface to be gone, not merely reduced — four independent derivations alongside three chains none of which dominates is not that. The four section surfaces that used to ride along here (46 `controller` members with zero overlap across them) are now `build-general-section` / `build-credentials-section` / `build-sync-section` / `build-danger-zone-section`, and none of them reports a finding; that split is what took this from 85/106 to 26/34. #331 moved the sync-progress derivations into `build-sync-section` and the header summary into a new `build-header-summary`, the only consumer of each, which cleared the finding without assigning a family. |
| `src/components/shared/app-toast-view.tsx:29` | `AppToastView` | 19 | 16 | A | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Toast surface across fixed/static positioning, the two `APP_TOAST_PLACEMENTS` values, and an update variant, plus optional progress and action rows. Cyclomatic-dominant at nesting 1: the placement and variant class picks are siblings in one `cn()` call, and their mutual exclusivity is only checkable while they are adjacent. |
| `src/components/shared/confirm-dialog-view.tsx:172` | `ConfirmDialogView` | 16 | 16 | B | resolved (no longer reported: split in #476; 10/9 on 2026-10-16, suppression removed) | Variant tone table plus hold-to-confirm, which is enabled only for the destructive variant and threads `holdEnabled` through eleven references in the body: its definition, two derived uses (`showHoldHint` and the `useHoldToConfirm` option), five pointer and blur handlers, one spread data attribute, one class term, and one conditional fill element. Those must all agree; a split that lets them disagree turns a 2s destructive confirmation into a single click. |
| `src/components/shared/feed-detail-panel.tsx:131` | `FeedDetailPanel` | 34 | 35 | A | resolved (split in #461; 9/7 on 2026-10-16) (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Shared feed panel with fourteen optional top-level props crossed with a `card` / `low-wire` surface, which itself appears in eighteen `isLowWire` references, so most slots contribute two branches — one for presence, one for surface. Extracting slots scatters the low-wire pairing, and a surface change would then have to be applied in every extracted file to stay coherent. |
| `src/components/shared/labeled-input-row.tsx:43` | `LabeledInputRow` | 35 | 36 | B | resolved (split in #456; 11/9 on 2026-10-16) (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Highest non-excluded finding, and entirely an optional-prop matrix: 29 optional props out of 32 members, inline vs inside action placement, icon vs text action, and error text. The `??` defaulting chains and the `aria-errormessage` / `aria-invalid` / `aria-describedby` / generated-id wiring are what make every consumer's row behave the same. Splitting by variant duplicates that accessibility wiring across files. |
| `src/components/shared/tag-color-picker.tsx:19` | `TagColorPicker` | 20 | 20 | B | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | WAI-ARIA radiogroup with roving tabindex: Home/End/Arrow traversal, wrap-around, index normalization when the current color is not in the option list, and disabled gating. These are one keyboard contract over one ref array, not independent branches; a `useRovingRadioGroup` extraction is possible but would separate the traversal state from the inputs that own it. |
| `src/components/shared/workspace-header.tsx:93` | `WorkspaceHeader` | 33 | 33 | F | resolved (split in #470/#471; 6/5 on 2026-10-16) (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Three window-chrome modes (macOS overlay, compact desktop, browser preview) decide drag-region placement, eyebrow position, back-button visibility, and vertical rhythm, alongside a content-change motion effect. The two two-line comments in the body record why the drag surfaces are layered the way they are; per-platform splitting triplicates the header content. |
| `src/components/subscriptions-index/subscription-detail-pane.tsx:90` | `SubscriptionDetailPane` | 16 | 20 | A | open (family A retired; partially split in #454, 16/14 on 2026-10-16, cyclomatic still over) (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Assembles `FeedDetailPanel` props from a nullable row, nullable metrics, and a nullable detail candidate. Nesting 3 is optional chaining inside one props object literal — there is no independent branch to extract, only a shorter way to write the same nullability. |
| `src/components/subscriptions-index/subscriptions-overview-summary.tsx:216` | `SummaryFilterCardButton` | 16 | 15 | A | accepted-risk (no longer reported: absent from the 2027-01-01 full scan at da86c2bd7) | Cyclomatic-only, nesting 1. One `summaryCard.isActive` flag threaded through twelve references across seven sibling nodes (the button's `aria-pressed`, accent bar, badge, motion key and phase wrapper, value tone, caption tone, screen-reader hint) plus a review-only tooltip wrapper. Any split still needs the same flag in each piece. |

## Re-measure 2026-10-16

Measured with `cccc` 1.8.0 (moznion) on `main` at `5a201318`, cyclomatic / cognitive. A row reports while either value exceeds 15. Families A, B, E and F are retired (see above); rows that still report under a retired family are open, not accepted.

| Function | Then | Now | Status |
| --- | --- | --- | --- |
| `WideLayout` | 18/16 | 18/16 | open (A retired) |
| `FocusDebugHudView` | 24/28 | 24/28 | accepted-risk (G) |
| `ArticleListScreenView` | 18/41 | 3/2 | resolved |
| `ArticleToolbarActionStrip` | 29/36 | 6/5 | resolved (#460) |
| `CommandPaletteResourceGroups` | 16/14 | 16/14 | accepted-risk (fresh per-finding reason, 2027-01-02, #1570) |
| `FeedTreeFolderSection` | 17/15 | 26/22 | open (A retired; grew) |
| `FeedTreeRow` | 16/15 | 17/15 | open (A retired) |
| `FolderSelectView` | 17/19 | 17/19 | open (B retired) |
| `useArticleListSources` | 26/29 | 16/19 | accepted-risk (D) |
| `useArticleListViewState` | 17/22 | 11/10 | resolved |
| `useArticleViewSelection` | 24/31 | 14/10 | resolved |
| `SidebarNavButton` | 15/16 | 12/12 | resolved |
| `AccountDangerZoneView` | 28/17 | 32/24 | accepted-risk (C) |
| `AccountSyncSectionView` | 18/19 | 18/19 | accepted-risk (C) |
| `AccountConfigForm` | 17/17 | 27/19 | open (E retired; grew) |
| `DataSettingsView` | 20/11 | 20/11 | accepted-risk (C) |
| `SettingsModalContent` | 34/38 | 6/3 | resolved (#459) |
| `useAccountDetailViewProps` | 26/34 | 4/3 | resolved (#331) |
| `AppToastView` | 19/16 | 21/18 | open (A retired) |
| `ConfirmDialogView` | 16/16 | 10/9 | resolved (#476) |
| `FeedDetailPanel` | 34/35 | 9/7 | resolved (#461) |
| `LabeledInputRow` | 35/36 | 11/9 | resolved (#456) |
| `TagColorPicker` | 20/20 | 20/20 | open (B retired) |
| `WorkspaceHeader` | 33/33 | 6/5 | resolved (#470/#471) |
| `SubscriptionDetailPane` | 16/20 | 16/14 | open (A retired) |
| `SummaryFilterCardButton` | 16/15 | 16/15 | open (A retired) |

`ArticleListItem` is tracked separately in #473 (the split proposed there was carried out and merged).

## Observation Outside This Rule

`ArticleListItem` is wrapped in `memo()` and receives `isActivePane` as a prop (`ArticleGroupsView` passes
`item.isSelected && isActivePane`), so the row no longer subscribes to a store. The list was
unvirtualized when this was recorded, so every row remained mounted; it has since been windowed with
`useArticleListWindow` (`src/components/reader/article-groups-view.tsx`), so only the visible window
of rows stays mounted and that render-cost concern is resolved. It was never what
`no-high-complexity-react-function` reports, and the extraction this rule recommends does not address
it. It is recorded here so the finding is not lost, and belongs in its own issue rather than in this
classification.
