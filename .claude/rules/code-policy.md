---
paths:
  - "src/**/*.{ts,tsx}"
  - "package.json"
  - "pnpm-workspace.yaml"
  - "vite.config.ts"
  - "tsconfig.json"
  - "mise.toml"
  - ".cargo/audit.toml"
  - "src-tauri/Cargo.toml"
  - ".storybook/main.ts"
  - "components.json"
---

# Code Policy

TypeScript / dependency / build-target rules that apply while editing `src/**` or the toolchain manifests.

## Dependency Advisory Policy

CI runs `mise run audit:deps` (pnpm, prod paths) and `mise run audit:deps:rust` (cargo audit) in the `audit` job.

- Fail: CI fails when a high-or-above advisory hits a reachable path — any Rust dependency, or an npm dependency reachable from `--prod` scope.
- Ignore: dev/test/CLI-only-path advisories must be registered explicitly in the ignore list (`auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` for npm; `.cargo/audit.toml` for Rust) with advisory ID, reason, and date recorded here. Anonymous ignores are forbidden. `pnpm-workspace.yaml` currently carries no `auditConfig.ignoreGhsas` entries: resolve a dev-path advisory with `overrides` when a patched version is reachable, and use `auditConfig.ignoreGhsas` only when no override can resolve it.
- Review: ignore entries are re-triaged during release preflight.

Known dev-path advisories: `katex` low (GHSA-238p-pmpm-9mq7) via markdownlint-cli2 → micromark-extension-math, whose `^0.16` range excludes the 0.18.2 fix; vetted as unreachable from the shipping Tauri app and production Vite bundle on 2026-10-23 and resolved through a `pnpm-workspace.yaml` override (not an ignore entry). The `overrides` in `pnpm-workspace.yaml` are the canonical record of which ranges are forced and why; this section records only the advisory triage behind them. The `braces` high advisory (GHSA-grv7-fg5c-xmjg) vetted at the same time is resolved: the lockfile now carries the patched braces 3.0.3 and `pnpm audit` no longer reports it (verified 2026-12-08). Known Rust advisory: `zbus` 5.19.0 RUSTSEC-2026-0724 (medium 5.5) is reached only by tauri-plugin-opener / tauri-plugin-single-instance on Linux; the macOS/Windows release targets do not link zbus. Ignored in `.cargo/audit.toml` on 2026-12-27 pending upstream plugin support for zbus 6.9.0.

## pnpm Version Enforcement

Two files name the pnpm version and neither is redundant, because two different consumers
read them: `package.json` `packageManager` is what `pnpm/setup` resolves in CI and what mise
reads locally via `mise.toml` `[settings].idiomatic_version_file_enable_tools = ["pnpm"]`, and
`package.json` `engines.pnpm` is a fail-fast for anyone still on pnpm 11.

`pmOnFail: ignore` in `pnpm-workspace.yaml` turns off pnpm's own `packageManager` download and
switch, because mise owns that locally. Leaving it on makes pnpm 12 write `pnpm-lock.yaml` as
two YAML documents; consumers that read only the first document then report no dependencies
(pnpm/pnpm#13805, dependabot-core#15904). GitHub's dependency graph is disabled on this
repository — verified 2026-09-09: `/network/dependencies` renders "Dependency graph is
disabled", `GET /repos/{owner}/{repo}/dependency-graph/sbom` returns 404 here while the same
token gets 200 on another public repository, and `GET .../vulnerability-alerts` reports alerts
disabled — so nothing reads it today. Keeping the lockfile single-document is about not leaving
a trap for whoever enables it. The enforced advisory gate remains `mise run audit:deps`, which
reads either shape.

Do not rely on `engines.pnpm` to stop a wrong local pnpm 12.x. Measured on 2026-09-09 across
seven install cases: pnpm 12 ignores the root project's `engines.pnpm` entirely, with or
without `pmOnFail` and with or without `engineStrict`, which contradicts pnpm's own
`package_json` documentation. pnpm 11 does enforce it, so an outdated toolchain fails fast with
`ERR_PNPM_UNSUPPORTED_ENGINE`. The residual gap is a contributor who skips mise and runs some
other pnpm 12.x; `--frozen-lockfile` catches a stale lockfile.

## TypeScript Version Policy

`package.json` uses TypeScript 7 for the root `typescript` dependency (the pinned range in `package.json` is canonical), so normal type checking (`tsc --noEmit`) and builds run on TypeScript 7.

The `devDependencies` entry `@typescript/typescript6` (range in `package.json`) is a separate load-bearing package, not an alias for the root `typescript`. Storybook 11 (range in `package.json`) imports it in `.storybook/main.ts` (`import typescript6 from "@typescript/typescript6/package.json"` and `typescript: { docgenSpecifier: typescript6.name }`) so its docgen uses the TypeScript 6 compiler API, because TypeScript 7 ships no programmatic API.

Do not remove `@typescript/typescript6` while Storybook still needs `docgenSpecifier`; removing it breaks `.storybook/main.ts` and `mise run build:storybook`. When Storybook supports TypeScript 7 docgen natively and `docgenSpecifier` is no longer required, confirm with `pnpm why @typescript/typescript6` and `mise run build:storybook` before deleting it, and update this rule in the same PR.

## React Compiler Adoption

React Compiler is not enabled in this repository. Do not add `babel-plugin-react-compiler`, Vite compiler wiring, or compiler-driven memoization changes as incidental cleanup.

Before enabling it, create an adoption preflight that records:

- the exact React / compiler package versions and the Vite integration point;
- the focused React Doctor diff/full results before and after enabling it;
- affected memoization, effect cleanup, and hook-dependency patterns;
- the rollback path if compiler warnings or runtime behavior drift.

Compiler adoption is opt-in only. Until that preflight is accepted, keep manual memoization and effect cleanup decisions based on current React runtime behavior, not on future compiler assumptions.

## ES2023 Array Copy Methods

`Array.prototype.toSorted()` and related ES2023 copy methods may be used only after confirming the touched code runs in one of these targets:

- Node-side tests and scripts: Node 26 from `mise.toml` / `package.json` engines.
- Frontend build output: Vite build target is explicitly `es2023`.
- Tauri app WebView: current Tauri 2 platform WebViews for the supported desktop OS set; do not use ES2023 copy methods in compatibility-sensitive runtime boundaries without a focused check on the affected OS.

Prefer applying `.toSorted()` first in test-only or dev-script code. Production code changes should stay scoped to readability or mutation-safety wins, and hot-path rewrites need a focused test or profiling note. Do not add polyfills just to satisfy a React Doctor suggestion.

`js-tosorted-immutable` on a `[...x].sort()` spread is a false positive whenever `x` is a `Set` or
`Map`. The rule's message assumes the spread copies an array that `sort()` then copies again, but
for a `Set` the spread is materialization, not a redundant copy: `[...set].sort()` allocates once
and sorts in place, while `Array.from(set).toSorted()` allocates twice. Rewriting those sites makes
the code do more work, so leave them and record the reason at the call site.

The rule reports spread-sorts reached through a property access without resolving the element type.
Local `Set`s built with `.add()` in the same function use the same shape and are not reported, so a
flagged spread-sort on a property access has to be checked by hand before it is rewritten. Verified
on 2026-09-08 with `oxlint-plugin-react-doctor` 0.9.13 in `scripts/repo-contract-inventory.ts`.
