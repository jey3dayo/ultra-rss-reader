# Contributing / Development Guide

This document is the source of truth for development setup, development modes, verification commands, architecture, provider support (Local feeds and FreshRSS via the GReader API), and coding conventions.
For the product overview, see [README.md](README.md). For agent workflow and rule routing, see [AGENTS.md](AGENTS.md).

## Start Here

Follow [Getting Started](#getting-started) after installing the prerequisites. Use the [verification matrix](#verification-matrix) to choose checks and the [manual verification checklist](docs/release-manual-verification.md) before any release or packaged-build handoff.

## Prerequisites

- [mise](https://mise.jdx.dev/) — task runner and tool version manager
- Node.js and pnpm — mise reads the Node.js version from [mise.toml](mise.toml) and the pnpm version from `packageManager` in [package.json](package.json).
- Rust stable toolchain
- [dotenvx](https://dotenvx.com/) CLI — only for `mise run test:live`; it is a project-implicit tool that mise does not declare. Decrypting `.env` also requires the `.env.keys` file (see [Security](#security)).
- [Platform-specific Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

## Getting Started

```bash
# Install tool versions and dependencies
mise install
pnpm install

# Install lefthook pre-commit / pre-push hooks
pnpm hooks:install

# Run the desktop app in development mode
mise run app:dev
```

`mise run app:dev` is the default development entry point. It wraps the Tauri dev configuration used by this repository.
Under the hood, Tauri starts the Vite dev server with `beforeDevCommand` and loads the frontend from `devUrl`
(`http://127.0.0.1:1420`).
By default, `mise run app:dev` sets `DEV_CREDENTIALS=1`, so FreshRSS account credentials and the optional Raindrop.io personal token go to the dev file store instead of the native OS keyring.
Use `mise run app:dev:native-keyring` when you need to verify Keychain or Credential Manager behavior in development. For keyring validation, ensure the dev override is disabled (neither `DEV_CREDENTIALS` nor its alias `ULTRA_RSS_DEV_CREDENTIALS` is set to `1`, `true`, `yes`, or `on` in the environment that launches the app) and select OS keyring in Data settings; with the override disabled, these tasks follow the selected credential storage mode.

## Development Modes

- Live desktop development: `mise run app:dev`
  Recommended default. Launches the Tauri shell with the repository dev config and hot reload, using file-based dev credentials.
- [Local MCP development](docs/local-mcp-preview.md): `mise run app:dev:local-mcp`
  Shares the default dev profile and builds the companion with the WebView debug bridge disabled.
- Native keyring desktop development: `mise run app:dev:native-keyring`
  Launches the same Tauri dev flow without setting `DEV_CREDENTIALS`; when the dev override is disabled, credentials use the selected storage mode.
- macOS signed dev run: `mise run app:dev:signed`
  Builds, codesigns with `UltraRSSReader-Dev`, and runs the dev binary to suppress Keychain access dialogs. macOS only and one-shot (no file watching). Initial setup is documented in [.claude/rules/macos-dev-codesign.md](.claude/rules/macos-dev-codesign.md).
- Subscriptions index development: `mise run app:dev:subscriptions-index`
  Starts the native app and jumps directly into the subscriptions index workspace.
- Web Preview development: `mise run app:dev:web-preview`
  Starts the native app and opens `VITE_DEV_WEB_URL` directly in Web Preview. Optional sizing comes from `VITE_DEV_WINDOW_WIDTH` and `VITE_DEV_WINDOW_HEIGHT`.
- Seed dev data from packaged app data: `mise run app:dev:seed-from-prod`
  Copies the packaged app database into the development app data location when you need to reproduce behavior against production-like local data.
- Web-only frontend debugging: `mise run app:dev:browser`
  Starts the browser-mode dev server on `http://127.0.0.1:4173/` without the Tauri shell.
  Account commands use UI mocks in this mode; it does not verify Cloudflare Access authentication or native keyring storage.
- Preview the production frontend build: `pnpm build && pnpm preview`
  Checks the production bundle in `dist/`, not the live dev server. Rebuild before previewing changes or you will see stale output.

### Development Mode Comparison

Use this table when you need to decide whether you are optimizing for iteration speed, credential realism, or macOS-native behavior.

| Mode | Main use | Data environment | Database / app data | Credential backend | Signing | Watch / reload |
| --- | --- | --- | --- | --- | --- | --- |
| `mise run app:dev` | Default day-to-day development | Dev-like credentials, shared local article/account DB | Same native app data DB used by the dev Tauri app | Dev file credentials (`DEV_CREDENTIALS=1`) | No | Yes |
| `mise run app:dev:native-keyring` | Verify real account access against the OS keyring without leaving the normal dev loop | Production-like credentials, shared local article/account DB | Same native app data DB used by the dev Tauri app | Selected storage mode when the dev override is disabled; otherwise dev file store | No | Yes |
| `mise run app:dev:signed` | macOS-only, more production-like validation for Keychain and signed-app behavior | Most production-like dev mode for credentials and macOS runtime behavior | Same native app data DB used by the dev Tauri app | Selected storage mode when the dev override is disabled; otherwise dev file store | Yes (`UltraRSSReader-Dev`) | No, one-shot run |

Practical guidance:

- `app:dev`, `app:dev:native-keyring`, and `app:dev:signed` usually point at the same local app database. The biggest environment difference is which credential store they can read from.
- `app:dev` can look like a different environment when an account exists in SQLite but its password/token only exists in the OS keyring. In that case the account row is shared, but authentication behavior is not.
- `app:dev:signed` is closer to packaged macOS behavior than `app:dev`, but it is still a debug build and not a substitute for packaged-app verification.
- When you want to inspect production-like data and authentication behavior, prefer `app:dev:native-keyring` first. Reach for `app:dev:signed` when macOS signing or Keychain dialog behavior itself matters.

## Development Commands

For native and browser launch commands, see [Development Modes](#development-modes).

```bash
mise run check        # fast format + lint + Knip + Rust + CI planner + node Vitest  (day-to-day local dev loop)
mise run check:wsl    # WSL-backed static-analysis gate  (Windows delegates to WSL_REPO_DIR)
mise run ci           # format:check + test:unit:ci + test:change-plan + lint + test:rust + build  (full CI gate)
mise run format       # Biome + cargo fmt + taplo + markdownlint (--fix)
mise run lint         # tsc --noEmit + Biome + Clippy (-D warnings) + markdownlint + yamllint + arbitre + ShellCheck + workflow pins
mise run test         # Vitest + cargo nextest
mise run test:ci      # quiet unit-first CI test gate
mise run test:unit:dom # jsdom Vitest for DOM/rendering changes
mise run test:e2e     # Playwright browser-mode E2E tests (also collects e2e/storybook/, which needs the Storybook server; app flow only: `mise exec -- pnpm exec playwright test e2e/app.spec.ts`)
mise run test:storybook:e2e # Storybook Playwright smoke tests
mise run build:storybook    # Storybook static build check
mise run test:storybook:a11y # axe against the prebuilt static Storybook
mise run test:all     # Rust + Vitest + Playwright (including Storybook smoke)
mise run test:live    # FreshRSS integration tests (requires .env credentials, the dotenvx CLI, and .env.keys)
mise run quality:knip # Knip unused-export gate
mise run quality:react-doctor:diff # React Doctor diff gate (frontend changes)
mise run quality:react-doctor:full # React Doctor full scan (manual)
mise run deps:outdated # outdated dependency report (minor/patch within the same major only; changes nothing). For majors use deps:outdated:latest; for GitHub Actions use deps:outdated:actions
mise run deps:update  # npm/pnpm dependency updates only (GitHub Actions excluded); then runs the full `mise run ci` gate and `git status --short`
mise run report:jev   # jev-lint LLM review of the diff against origin/main (needs TYPESAFE_API_KEY; advisory, not a gate)
mise run app:install  # Build, locally re-sign, and install the current checkout; not published release verification
pnpm storybook                       # Launch Storybook for component development
pnpm build-storybook                 # Build Storybook static output
```

Always run `mise run check` before committing. Run `mise run check:wsl` when formatter/linter stability should be checked through WSL; on Windows it delegates to the WSL checkout set by `WSL_REPO_DIR`. Run `mise run test:unit:dom` for DOM, React rendering, Testing Library, or browser global changes; run `mise run ci` before PR handoff or when full repository confidence is needed.

### Test Scope

- `mise run check` runs format, fast lint, Knip, Rust tests, CI planner tests and node Vitest. Daily checks and PRs use dev-profile Clippy. `mise run lint`, `mise run ci`, main pushes and manual CI check both profiles. Local release preflight also requires release-profile Clippy.
- `mise run check:wsl` is the WSL-backed static-analysis gate for formatter/linter stability. On Windows, install a WSL distribution visible to the current Windows user, then set `WSL_REPO_DIR` to that WSL checkout path before running it.
- `mise run test` runs the full repository test set (Rust + Vitest).
- `mise run test:ci` runs the quieter CI test gate with Vitest first, then Rust tests.
- `pnpm run check:release-contamination` validates release sources and the actual Cargo dependency graph. Node unit tests exercise the source checks and injected dependency-runner failures without resolving Cargo dependencies. CI runs the full command separately on Linux and Windows after Rust tests; release builds and local release preflight also run it. Cargo uses `--locked`, may populate its registry cache, and fails closed on missing tools, resolution errors, or its 120-second subprocess timeout. Source and dependency stages report separate timings.
- `mise run test:unit:dom` runs the jsdom Vitest suite for DOM, React rendering, Testing Library, and browser global coverage.
- `mise run test:e2e` runs Playwright against the browser-mode UI flow. Its default config also collects `e2e/storybook/`, whose specs need the Storybook server; run `mise exec -- pnpm exec playwright test e2e/app.spec.ts` for the app flow only.
- `mise run test:storybook:e2e` runs the Storybook Playwright smoke suite against the UI reference canvases. Use it after changing Storybook stories, shared visual reference canvases, or Storybook-only decorators.
- `mise run test:storybook:a11y` runs Chromium axe WCAG A/AA checks (2.0, 2.1, and 2.2) on every story in `storybook-static/index.json`. Run `pnpm exec playwright install chromium` once, then `mise run build:storybook` before the audit. The static server refuses reuse; story render failures and accessibility baseline drift fail the gate. This checks each story's initial rendered state; keyboard interaction and states opened by user actions still need focused tests.
  Known design-dependent contrast issues and internal/reference-canvas issues are recorded by story and rule with Japanese reasons in `e2e/storybook/accessibility-baseline.ts`; all axe rules remain enabled. New violations and stale baseline entries both fail the gate, so remove entries when their violations are fixed or their stories are deleted.
- `mise run build:storybook` is the static Storybook build gate. Run it with `mise run test:storybook:e2e` before relying on a Storybook fixture in a review or release note.
- `mise run test:live` is opt-in and requires real FreshRSS credentials from `.env`, the dotenvx CLI (a project-implicit tool not declared in mise.toml), and `.env.keys` to decrypt `.env`.
- Features that depend on OS services such as updater installation and native keyring behavior still need platform-specific manual verification. Follow [docs/release-manual-verification.md](docs/release-manual-verification.md) before tagging a release or sharing a packaged build.
- Published release install verification must use the artifact from GitHub Releases and record its digest, codesign result, and Gatekeeper result. macOS releases currently assume no Apple Developer Program / Developer ID; the app is ad-hoc signed, so `codesign --verify --deep --strict` is required evidence and Gatekeeper notarization acceptance is recorded as skipped or rejected by policy unless Apple notarization credentials are configured. `mise run app:install` rebuilds from the current checkout and may locally re-sign the app, so it is not a substitute for published artifact verification.

### Verification Matrix

| Area                                      | Default CI / local gate                                                                                             | Additional verification                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| TypeScript / Rust / node unit regressions | `mise run check`                                                                                                    | `mise run ci` before PR handoff or broad changes                        |
| DOM / React rendering regressions         | `mise run ci`                                                                                                       | Focused `mise run test:unit:dom` during local iteration                 |
| Browser-mode UI flow                      | Not part of default CI                                                                                              | `mise run test:e2e` (also collects `e2e/storybook/`, which needs the Storybook server); optional manual pass in `mise run app:dev:browser` |
| Storybook accessibility                   | Ubuntu Chromium on UI/Storybook or full plans                                                                       | `mise run build:storybook` + `mise run test:storybook:a11y`             |
| Storybook reference canvases              | Smoke tests remain local                                                                                            | `mise run build:storybook` + `mise run test:storybook:e2e`              |
| FreshRSS real-server integration          | Not part of default CI                                                                                              | `mise run test:live` with real credentials (dotenvx, `.env.keys`)       |
| Native keyring integration                | Unit / integration tests around app logic, plus `mise run test:keychain-session` on macOS CI for credential changes | Manual verification on each target OS                                   |
| Updater download / install                | Config and command-level checks only                                                                                | Manual verification on packaged builds per target OS                    |
| Code quality baseline reports             | Not part of default CI                                                                                              | `mise run report:knip` / `mise run report:similarity`                   |
| Knip baseline gate                        | CI Toolchain job                                                                                                    | `mise run quality:knip`                                                 |
| jev-lint diff review (LLM, advisory)      | Not part of default CI                                                                                              | `mise run report:jev` (needs `TYPESAFE_API_KEY`)                        |

> **Windows Rust scope:** On Windows, `mise run test:rust` runs `cargo nextest run --test integration_test` only (local and CI alike). Full Rust library tests run in Linux CI and on macOS/Linux with `mise run check`.

`mise run ci` intentionally covers format, lint, repository tests, and frontend build. It runs the quiet Vitest unit gate before lint, Rust tests, and build so unit failures surface before heavier checks. It does not run Playwright, Storybook static build, live-service tests, or native packaged-app checks, so release validation still needs the checklist in [docs/release-manual-verification.md](docs/release-manual-verification.md).

### Change-scoped Pull Request CI

CI computes PR changes with a complete-history, NUL-delimited `git diff` of the PR base/head merge base, including deletions and both rename paths. Known UI components/styles/design-system JS/TS/TSX/CSS, UI tests, and locale JSON changes run the complete Ubuntu TypeScript/lint, Node, jsdom shard, and frontend build lanes. Rust, IPC, native resources, capabilities, and Tauri build changes retain the complete frontend baseline on Linux/Windows and add Linux/Windows/macOS Clippy and Linux/Windows Rust tests plus macOS/Windows native smoke. Native smoke verifies a debug build; it does not launch the GUI or verify desktop interactions. Credential/account/session changes enable the macOS dummy-value credential session test.

Shared frontend libraries/hooks/stores/schemas/constants, platform/updater boundaries, unknown paths, shared configuration, dependency manifests/locks, and CI/process/release scripts select all lanes. Main pushes and manual dispatch always select all lanes, including dependency audits and credential verification. Toolchain and format checks always run. Quality Gate requires a successful planner and every selected job; only explicitly unneeded jobs may be skipped. Failed, cancelled, missing, or unexpected results fail the gate. Release workflows and full local/release verification remain unchanged.

### Cloud UI Verification

Execution steps for headless browser checks when no dedicated browser tool is available. When to run them and how to report unverified items is owned by [.claude/rules/ui-browser-prep.md](.claude/rules/ui-browser-prep.md).

1. Run the standard setup (`mise install` and `pnpm install`) with the pinned versions; do not change pins to fit the host. If `mise install` fails on a tool that browser checks do not need (for example `rust` on a read-only `~/.rustup`), run `mise install node pnpm`, record the failure, and continue. `mise.toml` resolves `pnpm` from `package.json`'s `packageManager` field via `idiomatic_version_file_enable_tools = ["pnpm"]`; if a host falls back to running pnpm explicitly, pass that pinned version (for example `mise exec pnpm@<version> -- pnpm install`).
2. Install Chromium and its Linux system dependencies with `mise exec -- pnpm exec playwright install --with-deps chromium`. If system installation is unavailable, try `mise exec -- pnpm exec playwright install chromium` when the host already provides the required libraries. Record failures and continue checks that do not need a browser.
3. Run the browser-mode flow with `mise exec -- pnpm exec playwright test e2e/app.spec.ts`, or another relevant spec outside `e2e/storybook/`. Bare `mise run test:e2e` also collects the `e2e/storybook/` specs, which need the Storybook server from `mise run test:storybook:e2e`. `playwright.config.ts` starts its own Vite through `pnpm dev:tauri:vite`, waits on the fixed URL `http://localhost:1420` (leave `TAURI_DEV_PORT` unset), and refuses server reuse.
4. Port 1420 is also the `mise run app:dev` port. Confirm it is free before running, and do not run E2E while another session's `mise run app:dev` is active: when the Vite manager finds this checkout's Vite already listening there, it stops that process (SIGTERM, then SIGKILL).
5. The config saves screenshots only on failure. For a visual check of a passing state, start `mise run app:dev:browser` (port 4173, independent of 1420) and capture it with `mise exec -- pnpm exec playwright screenshot --viewport-size=1280,800 --wait-for-timeout=1000 http://127.0.0.1:4173/ tmp/screenshots/<name>.png`, changing `--viewport-size` for each width relevant to the change. For states reached through interaction, rerun the spec with `--trace on`; open the trace under `test-results/e2e` with `mise exec -- pnpm exec playwright show-trace <trace.zip>` to view step screenshots. Inspect captured images with an available image viewer.
6. Keep temporary screenshots under `tmp/screenshots/`; E2E failure artifacts and reports stay under `test-results/e2e` and `playwright-report/e2e`. Do not commit them or include real credentials in them.

## Architecture

### Rust Backend (`src-tauri/src/`)

Layered architecture. `domain/`, `repository/`, and `infra/` do not import `commands/`, and neither does `service/` (including `service/sync_scheduler/`): the dependency runs the other way, with `commands/` and the app entry calling into services.

```text
Commands (IPC boundary)
    └── Service (orchestration)
          └── Repository traits
                └── Domain (core types, no external deps)
                      └── Infra (SQLite, HTTP, providers)
```

| Module             | Responsibility                                                                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain/`          | Core types (Account, Feed, Article, Folder), DomainError, provider traits                                                                                   |
| `repository/`      | Data access trait definitions                                                                                                                               |
| `infra/db/`        | SQLite implementations, migrations, DbManager                                                                                                               |
| `infra/provider/`  | FeedProvider implementations (local RSS, FreshRSS GReader)                                                                                                  |
| `service/`         | app_error, article_materializer, feed_tag_sync, feed_validation, local_account_sync, local_account_sync_apply, opml, settings_profile, sync, sync_scheduler |
| `commands/`        | Tauri IPC handlers, DTOs, AppState                                                                                                                          |
| `browser_webview/` | Native child WebView lifecycle, bounds, and navigation for Web Preview                                                                                      |
| `menu/`            | Native application menu construction and action routing                                                                                                     |
| `platform/`        | Platform capability detection and OS-specific runtime behavior                                                                                              |
| `startup/`         | App initialization, logging, panic hook, and database bootstrap                                                                                             |
| `cli/`             | CLI diagnostics and command-line helpers                                                                                                                    |

Error mapping: `DomainError` → `AppError` at the command boundary (`Network`, `ResponseHeaderTimeout`, `RateLimit` → `Retryable`; `RateLimitWithRetryAfter` → `RetryableWithMetadata`; `CredentialStore` → `AppError::CredentialStore`; others → `UserVisible`).

### Sync & Concurrency

| Mechanism                  | Location                              | Purpose                                                                                                            |
| -------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `AtomicBool` + `SyncGuard` | `service/sync/progress.rs`            | Prevents overlapping sync runs (scheduler vs manual trigger)                                                       |
| WAL journal mode           | `infra/db/connection/mod.rs`          | Allows concurrent reads during writes                                                                              |
| `busy_timeout = 5000`      | `infra/db/connection/mod.rs`          | Retries on lock contention for up to 5 seconds                                                                     |
| Reader/writer split        | `DbManager`                           | Dedicated connections for reads and writes                                                                         |
| Scoped `Mutex` locks       | All command handlers                  | Locks released before `.await` points (see [.claude/rules/rust-async-mutex.md](.claude/rules/rust-async-mutex.md)) |
| Pending mutations dedup    | `infra/db/sqlite_pending_mutation.rs` | Latest mutation wins per `(account_id, remote_entry_id)` and axis (read state or star state)                       |

#### Current Sync Consistency Rules

- Remote-state accounts push queued `pending_mutations` before applying remote state.
- FreshRSS pending mutations are grouped by mutation type and pushed in batches of up to 200 items. A successful batch is deleted from the queue immediately, while a failed batch remains queued and reports a retry warning for the next sync attempt.
- When remote state is applied, entries that still have pending local mutations and entries pushed successfully in the same sync are excluded from overwrite so local intent wins until the provider catches up.
- Unread counts are recalculated after the sync flow completes.
- FreshRSS API responses are still treated as success or failure per mutation request; there is no deeper provider-specific partial-success detection inside a single edit-tag request.

### TypeScript Frontend (`src/`)

| Path                              | Responsibility                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `api/tauri-commands.ts`           | All `invoke()` calls wrapped in `safeInvoke` returning `Result<T, AppError>`                                       |
| `api/tauri-commands/`             | Per-domain Tauri command wrappers behind `api/tauri-commands.ts`                                                   |
| `api/schemas/`                    | IPC DTO schemas for Tauri command inputs/outputs                                                                   |
| `design-system/`                  | Public UI barrel (`index.ts`); app, feature, Storybook, and test code import shared UI as `@/design-system`        |
| `schemas/`                        | Frontend-owned runtime schemas and schema parse helpers for config, storage, and preferences                       |
| `constants/`                      | Cross-feature literal values, storage keys, layout constants, and motion tokens                                    |
| `lib/account/`                    | Account selection, add-account form state, pane navigation, and sync status formatting helpers                     |
| `lib/articles/`                   | Article display modes, list derivation, retained-selection state, and article-view summary helpers                 |
| `lib/browser/`                    | Browser/WebView geometry, bounds normalization, and history helpers shared across API and reader UI                |
| `lib/command-palette/`            | Command palette command registration, search filtering, and grouping helpers                                       |
| `lib/content/`                    | Article/content HTML normalization and text extraction helpers                                                     |
| `lib/debug/`                      | Debug HUD element summaries and input trace formatting/dispatch helpers                                            |
| `lib/dom/`                        | DOM focus, scroll, and geometry helpers                                                                            |
| `lib/feed/`                       | Feed URL/host helpers and feed landing display/article selection helpers                                           |
| `lib/i18n-resources.ts`           | Locale resource loading (`@/locales/en\|ja/*.json`)                                                                |
| `lib/i18n.ts`                     | i18next initialization                                                                                             |
| `lib/i18n/`                       | React hooks for i18n resource namespaces                                                                           |
| `lib/keyboard/`                   | Keyboard shortcut definitions, display labels, preference defaults, and action resolution                          |
| `lib/layout/`                     | Responsive layout mode resolution and pane sizing contracts                                                        |
| `lib/platform/`                   | Frontend platform capability helpers and OS-specific shortcut/UI branching                                         |
| `lib/query/`                      | React Query client singleton and focused query invalidation helpers                                                |
| `lib/reader/`                     | Reader query, source-plan, and reader selection helpers                                                            |
| `lib/runtime/`                    | Tauri runtime listener grouping and clipboard command helpers                                                      |
| `lib/settings/`                   | Settings panel helpers, dirty-state tracking, and preference formatting                                            |
| `lib/sidebar/`                    | Sidebar feed grouping, unread/starred counts, and smart-view view-model helpers                                    |
| `lib/subscriptions/`              | Subscriptions index rows, review candidates, summary filters, and related workspace types                          |
| `lib/sync/`                       | Manual sync cooldown handling and sync-result feedback summarization                                               |
| `lib/ui/`                         | UI-only pure helpers for option labels, UI language resolution, and user-facing error messages                     |
| `lib/window/`                     | DOM window event binding, Tauri window commands, and desktop chrome runtime helpers                                |
| `lib/**/*.types.ts`               | Cross-feature TypeScript contracts that are shared without React runtime dependencies                              |
| `stores/`                         | Zustand stores — ui-store (selection, layout), preferences-store (async SQLite persistence)                        |
| `hooks/`                          | Cross-feature React Query hooks, app-shell/runtime hooks, and shared hook factories                                |
| `components/reader/`              | Three-pane layout: sidebar, article-list, article-view, browser-view, command palette                              |
| `components/settings/`            | Per-category settings panels, settings-local hooks, and settings-scoped shared primitives                          |
| `components/subscriptions-index/` | Subscriptions index management workspace, including subscription review / cleanup flow                             |
| `components/icons/`               | Provider and product icon components plus their narrow icon-only types                                             |
| `components/shared/`              | Cross-feature primitives reused by reader, settings, and workspaces                                                |
| `components/ui/`                  | shadcn/ui + Base UI headless primitives wrapped with Tailwind                                                      |
| `dev/`                            | Browser/dev-only mocks, runtime dev intent helpers, and `VITE_DEV_INTENT` scenarios                                |
| `dev/mocks.ts`                    | Browser/dev-only mock IPC handlers                                                                                 |
| `dev/mock-data.ts`                | Deterministic sample data for browser/dev-only mocks                                                               |
| `locales/`                        | i18next resources; Japanese product copy lives under `locales/ja/`                                                 |
| `../tests/helpers/`               | Shared test-only helpers: fixtures, Tauri mock setup, test-only mock call contracts, wrappers, and story renderers |
| `components/app-shell/`           | App shell layout, sidebar, and window chrome components                                                            |
| `components/debug/`               | Debug HUD components                                                                                               |
| `components/storybook/`           | Storybook-only shared story helpers/components                                                                     |
| `styles/global.css`               | Tailwind CSS v4 with design tokens                                                                                 |
| `styles/motion.css`               | Motion tokens and transition/animation rules split out of `global.css`                                             |

## Coding Conventions

**TypeScript** — Biome: double quotes, semicolons, 2-space indent, 120-char line width. Strict mode enabled. Functional components only. All Tauri calls go through `safeInvoke`.

**Rust** — `cargo fmt` + Clippy with `-D warnings` (zero warnings policy). `std::sync::Mutex` locks must never be held across `.await` points.

## Localization

Japanese locale files live under `src/locales/ja/` and are treated as product UI, not mechanical translation.
Keep labels short enough for dense controls, prefer natural Japanese over literal English, and avoid repeating context that is already provided by the surrounding section. When a visible label changes, update tests that intentionally assert that copy.

## Security

- HTML sanitization happens in Rust (ammonia) before content reaches the frontend. The frontend renders `content_sanitized` fields only.
- The current CSP policy is compatibility-first for feed content: scripts and frames stay locked to `'self'` (`script-src 'self'`, `frame-src 'self'`), while remote `http:` / `https:` images are allowed so sanitized articles and thumbnails can load external media. Web Preview loads publisher pages in a dedicated native child WebView rather than allowing remote iframes in the main reader webview.
- Feed content privacy expectations and future tightening rules are documented in [docs/feed-content-privacy.md](docs/feed-content-privacy.md).
- Tightening CSP further requires checking article rendering, thumbnail loading, and embedded browser behavior across the supported providers.
- Credentials (FreshRSS passwords, tokens, Cloudflare Access Service Tokens, and an optional Raindrop.io personal token) use the OS keyring by default, never SQLite. Users can select local-file storage in settings; this stores account credentials without encryption in the app data directory, including in production builds. The Raindrop.io personal token is the exception: in production builds it stays in the OS keyring even when local-file mode is selected, and only development builds with `DEV_CREDENTIALS=1` store it in the dev file store.
- Setting `DEV_CREDENTIALS=1` (or its alias `ULTRA_RSS_DEV_CREDENTIALS`) switches development builds to a separate file-based credential store and disables storage-mode selection. Production builds ignore this development override.
- Cloudflare Access Service Tokens follow the selected storage mode, except that the development credential override keeps them in the OS keyring rather than the dev file store.
- `.env` is encrypted with dotenvx and safe to commit; only encrypted `encrypted:` values ever land in git. Never commit plaintext secrets, `.env.keys` (the decryption key), or `.env.local`.

## Release

Tagging `v*` triggers a GitHub Actions release build for macOS Apple Silicon and Windows, then creates a draft GitHub Release.

macOS release artifacts are built under a no Developer ID policy. The release config uses ad-hoc signing, validates the packaged `.app` with `codesign --verify --deep --strict`, and only treats Gatekeeper notarization assessment as required when Apple notarization credentials are configured.

## Troubleshooting

- Start from [docs/README.md](docs/README.md) if you are not sure which operational document you need.
- Use [docs/incident-runbook.md](docs/incident-runbook.md) for the shortest path to logs, backups, and failure-specific triage steps.
- For live changes, run `mise run app:dev` or `mise run app:dev:browser`. For a production preview, run `pnpm build` before `pnpm preview` to refresh `dist/`.
- Playwright failure artifacts are split by gate: browser-mode E2E writes to `test-results/e2e` and `playwright-report/e2e`; Storybook smoke writes to `test-results/storybook` and `playwright-report/storybook`; axe writes to `test-results/storybook-a11y` and `playwright-report/storybook-a11y`, including violation JSON, screenshots, and traces on failure.

## Documentation

Use [docs/README.md](docs/README.md) as the index for operational docs, current behavior references, and historical design records.
Agent-specific workflow guidance lives in [AGENTS.md](AGENTS.md), and topic-specific engineering rules live in [.claude/rules/README.md](.claude/rules/README.md).
