---
paths:
  - "src/**/*.{ts,tsx}"
  - "src-tauri/**/*.rs"
  - "src/__tests__/**/*.{ts,tsx}"
  - "tests/**/*.{ts,tsx}"
---

# Contract Test Policy

Flaky-test quarantine and retirement policy: [docs/flaky-test-quarantine-policy.md](../../docs/flaky-test-quarantine-policy.md).

Contract tests should capture durable boundaries: runtime inputs, DTO shapes, pure helper invariants, command arguments, query keys, and cross-feature behavior that would be expensive to rediscover in UI tests.

## Rules

- Prefer a focused contract test when a TODO is about boundary behavior, not visual polish or a one-off implementation detail.
- Put tests near the owner of the contract:
  - `src/__tests__/api/` for Tauri command wrappers and frontend IPC schemas.
  - `src/__tests__/schemas/` for frontend-owned schemas and persisted local formats.
  - `src/__tests__/lib/` for pure helpers and cross-feature utilities.
  - `src/__tests__/hooks/` for hook lifecycle, async ordering, query keys, and runtime wrappers.
  - `src/__tests__/components/` for view contracts that require rendering.
  - `src/__tests__/config/` for repo, workflow, docs, and toolchain contracts.
- Keep contract tests narrow. Do not turn a boundary-value test into a broad UI snapshot or full workflow test unless the behavior truly crosses layers.
- Name the contract in the test title. Good titles include the boundary value and expected policy, such as "ignores stale badge updates after a newer request".
- Preserve intentional passthrough behavior with tests when rejecting invalid input would be a behavior change.
- If a contract requires manual desktop verification, keep the unit test for the narrow invariant and leave manual verification to the task or release checklist.
- Read a stylesheet with `readFileSync`, not a `?raw` import. Vite's CSS pipeline rewrites what `?raw` yields for a `.css` file: a real `@layer` at-rule injected into `motion.css` did not reach the imported string, so a guard asserting its absence passed against a genuinely layered file. `?raw` on `.ts` sources is unaffected and stays the normal way to pin source text.
- Prove a new guard can fail before trusting it. Break the thing it protects — revert the fix, inject the at-rule, reverse the import order — confirm that exact test goes red, then restore. A guard written against a source the tooling transforms can be green for the whole life of the contract without ever having been able to fail.
- Delete tests that only mirror the code — a test asserting a constant equals its own literal, or covering a feature no task, script, or workflow runs. Delete the unwired feature with it rather than keeping it alive for its test.

## A Helper With No Caller Is Not Covered

A helper can have a passing unit test and still never run in the app. Its test proves the
function works; nothing proves anything calls it. That gap is invisible to the whole suite,
because every test involved is green.

This repository shipped exactly that.
`src/lib/ui/localize-app-error-message.ts` landed on 2026-07-26 with its own unit test and
locale copy, and `CHANGELOG.md` recorded the sync-busy toast as localized in v0.54.4. It was
wired into the settings, updater, and restart paths only. Every feed-side toast
(unsubscribe, add feed, folder create/assign, rename, folder update, clear history) kept
interpolating the raw backend string, so the English message reached a Japanese screen for
seven weeks until someone unsubscribed a feed during a sync and saw it.

So, when a change adds a helper that transforms something on its way to the user:

- Name its call sites in the same change, or say in the commit which ones are deliberately
  left out and why. "Add the helper now, wire it later" has no owner and no reminder.
- Do not write the CHANGELOG entry for the user-visible symptom until the call sites exist.
  The v0.54.4 entry described a fix the user could not see.
- Prefer a test at the call site over a test on the helper. `useDeleteFeed` showing localized
  copy is the contract; `localizeUserVisibleAppErrorMessage("...")` returning it is an
  implementation detail that a caller-level test already covers.
- Knip reports an unused export, not a partially wired one. A helper with three callers and
  eight missing ones looks fully used to every tool in this repository.

Before asserting a symbol has no caller, grep the **exported name**, not the file name or a
name you remembered. Searching `localizeAppErrorMessage` when the export is
`localizeUserVisibleAppErrorMessage` returns nothing and reads exactly like dead code.

## TODO Intake

- Classify new TODO entries as one of: implementation, contract test, type placement cleanup, rule update, or manual verification.
- If the same kind of TODO appears across multiple modules, first consider a rule update under `.claude/rules/` instead of adding more duplicate TODOs.
- If the TODO is caused by old code not matching an existing rule, record it as cleanup/refactor, not as a new rule gap.
- If the TODO needs a product decision, say what decision is missing and avoid encoding one possible answer as the only implementation path.
- Finished tasks should leave `todo.txt` (`tuxedo done` + `archive`) and close their linked issue; user-visible completed work goes to `CHANGELOG.md` when it stabilizes.

## Boundary Values Worth Testing

- Blank and whitespace-only identifiers or labels.
- Invalid, date-only, offset-less, future, or malformed datetime values.
- Negative, fractional, `NaN`, and `Infinity` numeric inputs.
- Unknown enum values, legacy enum values, and unknown passthrough keys.
- Duplicate identity keys in maps, lists, and projection helpers.
- Throwing `toString`, malformed event payloads, rejected promises, and unavailable runtime APIs.
- Stale async completions after newer user intent, unmount, close, or cleanup.
