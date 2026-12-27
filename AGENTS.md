# Ultra RSS Reader Agent Guide

Use [README.md](README.md) for the user-facing product overview and [CONTRIBUTING.md](CONTRIBUTING.md) as the source of truth for architecture, development modes, command details, and verification scope.
This file is the short repository-local workflow guide for agents.

## First Actions

- Check `git status --short` before editing. Preserve unrelated user or generated changes.
- Prefer existing files and local patterns. Keep changes scoped to the requested task.
- Default desktop development entry point: `mise run app:dev`.
- Browser-only UI debugging entry point: `mise run app:dev:browser`.
- Verify before finishing or committing with the gates in Quality Gates below; the default is `mise run check`.
- If a configured external notification tool is unavailable in the current agent runtime, skip the
  notification and continue; do not report the skipped notification as a result.

## Worker Brief

When delegating work, link the applicable rules below and put task-specific instructions in the brief.

- Follow [First Actions](#first-actions) to preserve existing changes and keep the work in scope.
- Limit code comments to contracts and constraints the code cannot express, as described in [High-Signal Rules](#high-signal-rules).
- For lint suppressions, follow the [quality policy](.claude/rules/quality-policy.md) and the [React Doctor rules for accepted risks](.claude/rules/react-doctor-triage.md#recording-an-accepted-risk-so-the-gate-can-see-it).
- Do not introduce `any`. Follow [Type Surface Policy](#type-surface-policy) to limit type assertions to boundary code.
- For UI changes, follow [DESIGN.md](DESIGN.md) and [DESIGN_REVIEW.md](DESIGN_REVIEW.md).
- When moving gated Rust code, follow the [matching `cfg` rule for `use` declarations](.claude/rules/rust-cfg-split-policy.md).
- Select checks using [Quality Gates](#quality-gates) and the [verification matrix](CONTRIBUTING.md#verification-matrix).
- Do not bypass the [pre-push hook](lefthook.yml). For releases, [stop and report any hook failure](.claude/commands/release.md).
- Record the checks you ran in the [PR template](.github/PULL_REQUEST_TEMPLATE.md).

## Source Of Truth

Use this table as the Source of Truth Table (SoTT) when deciding where to read or update durable project knowledge.
Do not duplicate the same fact across documents; update the owning source and keep routers lightweight.

| Target | Source of truth | Use |
| --- | --- | --- |
| Agent runtime entry, workflow, source routing, and this SoTT | [AGENTS.md](AGENTS.md) | Repository-local workflow, quality-gate selection, rule routing, and source ownership |
| Product scope, install, usage, and feature overview | [README.md](README.md) (English) / [README.ja.md](README.ja.md) | User-facing product landing page: features, install, keyboard shortcuts |
| Development setup, development modes, commands, architecture, and verification scope | [CONTRIBUTING.md](CONTRIBUTING.md) | Developer-facing setup, dev modes, command details, architecture, coding conventions, and verification matrix |
| Operational docs and historical records index | [docs/README.md](docs/README.md) | Entry point for focused operational docs and historical design/planning records |
| Visual design rules, UX principles, and style-token policy | [DESIGN.md](DESIGN.md) | Durable reusable visual guidance; implementation tokens live in [src/styles/global.css](src/styles/global.css) |
| UI review and abstraction routing | [DESIGN_REVIEW.md](DESIGN_REVIEW.md) | Review process, shared-vs-local routing, exceptions, and escalation |
| Runtime coding rules and security-adjacent policy | [.claude/rules/README.md](.claude/rules/README.md) and topic rules | Browser/Tauri boundaries, schemas, owner routing, async effects, Result placement, preferences, release, and native/runtime rules |
| UI display messages and translation keys | [src/locales/](src/locales/) and [src/lib/i18n-resources.ts](src/lib/i18n-resources.ts) | i18next locale resources, namespaces, and resource registry; Japanese product copy lives under `src/locales/ja/` |
| Frontend storage keys and cleanup contracts | [src/constants/storage.ts](src/constants/storage.ts) | localStorage keys, legacy aliases, owners, schema policies, and cleanup policy connections |
| Frontend runtime validation | [src/schemas/](src/schemas/) | Frontend-owned runtime schemas for app config, localStorage, preferences, and non-IPC validation |
| Tauri IPC contracts | [src/api/tauri-commands.ts](src/api/tauri-commands.ts), [src/api/schemas/](src/api/schemas/), and [src-tauri/src/commands/](src-tauri/src/commands/) | `safeInvoke` wrappers, request/response schemas, command DTOs, and command-boundary error mapping |
| SQLite schema and migrations | [src-tauri/src/infra/db/migration/](src-tauri/src/infra/db/migration/) and [src-tauri/src/infra/db/](src-tauri/src/infra/db/) | Embedded DB schema, migration ordering, connection policy, and SQLite repository implementations |
| Domain and repository contracts | [src-tauri/src/domain/](src-tauri/src/domain/) and [src-tauri/src/repository/](src-tauri/src/repository/) | Core domain types and data-access trait boundaries |
| App action IDs and protocol-like markers | [src/lib/app-actions.ts](src/lib/app-actions.ts) and [src/lib/actions.ts](src/lib/actions.ts) | Keyboard, menu, command palette, and dev-scenario action identifiers and execution routing |
| Build, verification commands, and tool versions | [mise.toml](mise.toml), `mise/*.toml`, and [package.json](package.json) | mise tasks, package scripts, package manager version, engines, and toolchain contract |
| Active work tracking | [todo.txt](todo.txt) and GitHub Issues | Lightweight one-line tasks in `todo.txt` (tuxedo); rich context, decisions, and discussion in GitHub Issues linked via `note:<issue URL>` |
| Completed user-visible changes | [CHANGELOG.md](CHANGELOG.md) | Completed user-visible changes and release readiness notes |
| User-facing privacy policy | [PRIVACY.md](PRIVACY.md) | Privacy claims, credential storage modes, and data-handling disclosure |
| Official site sources and assets | [site/README.md](site/README.md) | Site copy, screenshot/icon source-of-truth, and copy-sync constraints |
| Generated artifacts | `dist/` and `src-tauri/gen/schemas/` | Not source of truth; rebuild from owning source as needed. Tauri capability schemas are ignored generated output and are not tracked |

Keep UI display messages, AI/dev prompt text, storage keys, protocol/action markers, and compatibility regex separate.
Display copy belongs in locale resources, storage keys in storage constants, protocol markers in their action or IPC owners,
and compatibility regex next to the parser or schema that owns the fallback.

## Quality Gates

- `mise run check` is the default day-to-day fast gate for the current OS: format (with autofix), lint, the Knip gate, Rust tests, CI planner tests, and node Vitest.
- Escalate by impact. Add `mise run test:unit:dom` for jsdom, DOM, React rendering, Testing Library, or browser global changes. Use `mise run ci` for release, native, Storybook, build output, PR handoff, broad UI behavior, or full repository confidence. Add `mise run check:wsl` when formatter/linter stability or WSL parity matters. Per-area detail is in the Verification Matrix of [CONTRIBUTING.md](CONTRIBUTING.md#verification-matrix).
- Record the checks you ran in the `確認済み` checklist of the PR template (`.github/PULL_REQUEST_TEMPLATE.md`).
- React Doctor: CI runs `mise run quality:react-doctor:diff` as `Check: React Doctor Diff` on pull requests with frontend changes, and Quality Gate requires it. The full scan is manual.
- `mise run report:knip` produces the Knip baseline drift report; humans triage the findings. `mise run quality:knip` (CI Toolchain job) fails only when findings exceed `knipBaseline`.
- `mise run report:similarity` reports the similarity-ts TODO baseline; thresholds and false-positive triage live in the similarity rules listed under Rule Routing.
- Before release validation or packaged-build handoff, follow [docs/release-manual-verification.md](docs/release-manual-verification.md).
- Do not poll CI or PR status with `sleep` combined with `gh run view` / `gh pr view`. Wait on CI with `gh run watch --exit-status`, and on PRs with event-driven waits such as T3's `watch_pull_request`.

## High-Signal Rules

- Prefer editing existing files over creating new files.
- Avoid incidental refactors, feature additions, or docs churn outside the task.
- Code comments state only contracts and constraints the code cannot show. Measurement history, before/after numbers, PR and incident narratives, and superseded designs go in the commit message, PR body, or a `docs/` record; delete them from code when found.
- Put screenshots and other temporary artifacts under `tmp/`, preferably `tmp/screenshots/` for screenshots.
- Treat `src/locales/ja/` as product UI copy. Keep Japanese labels concise and natural, and update copy-sensitive tests when visible labels change.
- Reader article list behavior is governed by [docs/reader-article-scope-matrix.md](docs/reader-article-scope-matrix.md).
- Reader pane keyboard behavior is governed by [docs/reader-keyboard-navigation.md](docs/reader-keyboard-navigation.md).
- Incident triage starts from [docs/incident-runbook.md](docs/incident-runbook.md) or the broader [docs/README.md](docs/README.md) index.

## Placement And Boundaries

- Follow the repository structure rules in [.claude/rules/repository-structure.md](.claude/rules/repository-structure.md) before moving code or creating shared surfaces.
- Treat `src-tauri/gen/schemas/` as generated Tauri capability schema output, not source. Do not hand-edit or commit files there; change `src-tauri/capabilities/` or the owning Tauri permission/config source.
- Keep frontend-owned runtime schemas in `src/schemas/`; keep Tauri IPC request/response schemas in `src/api/schemas/`.
- Do not move React props or hook params/results to `src/schemas/` unless they validate runtime input.
- Keep one-consumer component or hook types local. Use `.types.ts` only for contracts shared across views, hooks, stories, tests, stores, or runtime boundaries.
- Extract component-local pure helpers to `src/lib/` only when they are React-free, UI-copy-free, store-free, and Tauri-command-free.
- Prefer compatibility re-exports from the old feature module when tests, mocks, or nearby components still import that public surface.

## Type Surface Policy

- Prefer `type` aliases for object shapes, unions, mapped types, and component or hook contracts.
- Use `interface` only when declaration merging or external augmentation is required, such as `ImportMetaEnv`, `Window`, or library module augmentation.
- Derive DTO and runtime-boundary types from schemas with Valibot's `InferOutput` / `InferInput` or from the Tauri command wrapper source of truth.
- Treat `as` assertions as boundary code only. Prefer `unknown` plus narrowing, schema parsing, `satisfies`, or small typed helpers.

## Rule Routing

- Browser APIs, Tauri runtime APIs, storage, platform globals, or runtime boundaries: [.claude/rules/runtime-boundary.md](.claude/rules/runtime-boundary.md).
- `@praha/byethrow` Result placement and component boundary rules: [.claude/rules/result-boundary.md](.claude/rules/result-boundary.md).
- Async UI side effects, fire-and-forget calls, optimistic updates, or native command wrappers: [.claude/rules/async-side-effect-policy.md](.claude/rules/async-side-effect-policy.md).
- Runtime schemas, DTO parsing, preferences schemas, or localStorage config schemas: [.claude/rules/schema-boundary.md](.claude/rules/schema-boundary.md).
- Refactor-time owner selection, helper extraction destinations, generated artifacts, UI copy, stable keys, and runtime capability ownership: [.claude/rules/boundary-ownership.md](.claude/rules/boundary-ownership.md).
- Boundary tests or TODO findings that should become durable coverage: [.claude/rules/contract-test-policy.md](.claude/rules/contract-test-policy.md).
- Preference schema/defaults, backend allowlist, settings copy, and shortcut preference parity: [.claude/rules/preferences-pattern.md](.claude/rules/preferences-pattern.md).
- TODO priority taxonomy, Knip findings and ignores, similarity report baselines, or the React Doctor scan scope: [.claude/rules/quality-policy.md](.claude/rules/quality-policy.md).
- Similarity false positives and when to extract a shared helper: [.claude/rules/similarity-false-positives.md](.claude/rules/similarity-false-positives.md).
- Before running or interpreting any React Doctor task, classifying a finding, adding a `react-doctor-disable` record, or re-pinning a React Doctor baseline, read [.claude/rules/react-doctor-triage.md](.claude/rules/react-doctor-triage.md). It is path-scoped, so a run that reads none of its files does not load it.
- Tauri IPC error handling and how failures are shown to the user (pairs with the failure display rules in [DESIGN.md](DESIGN.md)): [.claude/rules/tauri-ipc-error-handling.md](.claude/rules/tauri-ipc-error-handling.md).
- Rust test `unwrap` / `expect` usage: [.claude/rules/rust-test-unwrap-policy.md](.claude/rules/rust-test-unwrap-policy.md).
- TypeScript version, React Compiler, ES2023 copy methods, dependency advisory: [.claude/rules/code-policy.md](.claude/rules/code-policy.md).

## Task Tracking

- `todo.txt` (tuxedo format) tracks in-progress and upcoming work as one-line entries: `(priority) YYYY-MM-DD summary +<domain-shard> note:<issue URL or docs path>`. Priority taxonomy and aging live in [.claude/rules/quality-policy.md](.claude/rules/quality-policy.md).
- Tasks needing multi-line context (background, acceptance criteria, verification steps, decisions) live in GitHub Issues, referenced from `todo.txt` via `note:`.
- `CHANGELOG.md` records completed user-visible changes.
- On completion: `tuxedo done` then `archive` (moves to `done.txt`), close the linked issue, and add a `CHANGELOG.md` entry once the work stabilizes.
- Do not add a task without a discovery method; state how it will be verified (code audit, focused test, manual verification, or CI gate) in the issue or the todo line.
- If the durable answer is a rule, update `AGENTS.md` or `.claude/rules/` instead of keeping it as a task.
- React Doctor triage status lives in `scripts/quality/react-doctor-triage.ts`; Knip baseline lives in `scripts/quality/knip.ts`; similarity false-positive baselines live in `scripts/similarity-report.ts`. Update those constants only after running the matching pinned task and confirming expected drift.

## Native, Browser, And Skills

- macOS is the primary day-to-day development environment. Treat Windows as authoritative for native Windows runtime/build checks, and use `mise run check:wsl` when static-analysis stability is more important than exercising Windows shims.
- Browser-only UI checks: policy in `.claude/rules/ui-browser-prep.md`; cloud/Playwright execution steps in [CONTRIBUTING.md](CONTRIBUTING.md#cloud-ui-verification).
- Native desktop checks start from `mise run app:dev`; avoid duplicate app instances and operate the development app. Runbook: [docs/native-dev-verification.md](docs/native-dev-verification.md).
- For native Tauri inspection, prefer `tauri-mcp-server` for DOM/computed-style/webview interaction and Computer Use for visible window state.
- Use `tauri-webview-geometry` for child webview sizing or pixel-ratio issues. Save native-window screenshots under `tmp/screenshots/`.
- APM manages the skills listed in [apm.yml](apm.yml). Update external dependencies such as `tauri` there and edit local skills such as `tauri-webview-geometry` in [.apm/skills/](.apm/skills/). Never edit APM-deployed copies.
- APM does not manage `release`. Edit its Git-tracked source in [.codex/skills/release/](.codex/skills/release/) directly. The [Claude release command](.claude/commands/release.md) uses the skill's prechecks and verification script. Keep both entry points in sync when shared steps change.
- Use the `tauri` skill for framework-level guidance when changing Tauri-facing code. Its repository-specific commands, paths, binding workflow, and domain examples are non-authoritative here; resolve those from [CONTRIBUTING.md](CONTRIBUTING.md) and current local code.
- The same non-authoritative caveat applies to the other external skills: `rust-best-practices`' clippy command (`--all-features`) conflicts with this repo's `mise run lint:clippy` (`--all-features` would enable the optional `tauri-plugin-mcp-bridge`), and `agentation-self-driving` assumes `agent-browser` and `/agentation`, which are not installed here.

## Feature Work Reminder

When adding a feature, prefer this path unless the existing code suggests a tighter local pattern:

1. Domain types in `src-tauri/src/domain/` if new entities are needed.
2. Repository trait and implementation updates in `repository/` and `infra/db/`.
3. Service orchestration in `service/`.
4. Tauri command wiring in `commands/`.
5. TypeScript wrapper in `src/api/tauri-commands.ts` via `safeInvoke`.
6. React Query hooks in `src/hooks/`.
7. UI components in `src/components/`.
8. Verification in Rust and TypeScript test suites.
