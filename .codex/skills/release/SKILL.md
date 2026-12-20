---
name: release
description: Cut an Ultra RSS Reader release through local CLI or guarded GitHub Actions, synchronize versions and notes, verify the exact source and artifacts, and publish when authorized.
---

# Release

## Operating Model

Cut releases as a parent-controlled workflow. The parent owns state, approval, file edits, PR/merge decisions, tag/build initiation, recovery, and publication. Actions may perform protected tag, draft, and dispatch operations on the parent's behalf. Use auxiliary subagents only for read-only inventory, drafting, review, or observation. The Local CLI route may be delegated to a single release Worker as defined in `references/subagents.md`; the parent then verifies the result.

Keep a compact release state after each phase so the workflow can recover from context compaction:

```text
release_state: current=<x.y.z> new=<x.y.z> bump=<patch|minor|major> previous_tag=<v*> release_commit=<sha|pending> tag=<vX.Y.Z|pending> publication_intent=<yes|no>
```

If a required check fails, stop immediately. Do not carry approval across failed checks, dirty working trees, branch mismatch, version mismatch, unexpected generated files, user correction requests, or external publication uncertainty.

## Route Selection

- **Local CLI:** Use the Phase 1–3 references when the checkout, toolchain, Git push authentication, and `gh` authentication are available. Preserve all local preflight and pre-push gates.
- **GitHub Actions:** To prepare a stable draft without local CLI credentials, follow [the Actions runbook](../../../docs/release-actions-start.md) at repository path `docs/release-actions-start.md`. Prepare the version/CHANGELOG PR through the authorized repository connection, verify the merge and exact-main CI, then run **Start Release** from `main` in the authenticated GitHub UI with `release_tag` and `expected_sha`. This replaces local Phase 1–3 orchestration; do not also create/push a local tag.
- A working connector or clone is not proof of Git push or `gh` authentication. Do not extract credentials, add a PAT, or change routes to bypass a denied action or failed required check.
- Both routes converge on Phase 4. A tag/push or draft-only request does not authorize publication.

Record the route, source CI URL, starter run ID when applicable, build run ID/attempt, and Release ID/URL alongside `release_state`.

## Reference Loading

Load only the reference needed for the current phase:

- `references/phase-1-prechecks.md`: branch, sync, clean tree, preflight check, and bump selection.
- `references/phase-2-generate.md`: version file updates, Cargo metadata refresh, commit-derived Japanese notes, CHANGELOG/TODO update.
- `references/phase-3-publish.md`: release commit, annotated tag, push, remote tag verification, workflow/Release verification.
- `references/artifact-verification.md`: machine-check the original build run, draft assets, updater signatures, checksums, manifest aliases, and provenance.
- `references/subagents.md`: safe delegation prompts and ownership boundaries.

Use `.codex/skills/release/scripts/release_checks.py` for deterministic helper checks when useful. During an actual release, do not patch helper scripts; if a helper is wrong or missing behavior, stop the release and fix the helper in a separate non-release change.

## Parent Responsibilities

- Own approval carry-forward and every stop/continue decision.
- Own `current_version`, `new_version`, `previous_tag`, release commit hash, tag name, and publication intent.
- Run and interpret all release gates.
- Edit release files and own the reviewed source commit/PR. On the Local CLI route, create the release commit and annotated tag and push after its gates pass. On the Actions route, initiate and verify Start Release's tag/draft/dispatch operations; do not duplicate them locally. Own subsequent Release edits and authorized publication on either route.
- Verify any subagent draft against local evidence before using it.
- Report phase checkpoints and final remote state.

## Safe Subagent Work

Subagents may:

- inspect commit history and propose categorized Japanese release notes;
- review CHANGELOG/TODO mapping;
- inspect release workflow/rule consistency;
- observe post-push workflow and draft Release state;
- investigate failures and return options.

Unless the parent explicitly delegated the release to a Worker (`references/subagents.md`, which may act inside its dedicated release worktree), subagents must not:

- edit files;
- run version bump commands;
- create commits or tags;
- push;
- run `gh release create` or `gh release edit`;
- decide that a failed gate can be skipped.

When using subagents, give each one a read-only task and require evidence: command shape, commit range, files inspected, and any uncertainty.

## Approval Model

Minimize repeat confirmations by carrying forward explicit user intent.

- Carry explicit user intent only through authorized steps. A request to publish, release, or finish the release can cover publication after required checks pass; tag/push-only and draft-only requests do not.
- Treat a later reply such as `OK`, `push`, `進めて`, or `そのまま` as approval for the next blocked step and every remaining step that matches the reply's intent.
- Ask for the bump type only when it is absent or invalid.
- Ask for release-note edits only when the user has not already approved publication, or when the generated notes are ambiguous enough that publishing them would be risky.
- Ask for push approval only when publication intent has not already been given.
- Even when approval carries forward, show the Phase 2 checkpoint with `current_version -> new_version`, changed files, release notes, and `release_state`, then continue without waiting.

## Phase 1: Pre-Checks And Version Choice

Phases 1–3 below apply to the Local CLI route. The Actions preparation/start sequence is owned by `docs/release-actions-start.md`.

Read `references/phase-1-prechecks.md`, then complete every check before editing anything.

Required gates:

- current branch is `main` (a delegated release Worker uses `release/v{new_version}`; see `references/subagents.md`);
- working tree is clean;
- local `HEAD` exactly matches `origin/main`;
- `mise run check` succeeds;
- `current_version` is read from `package.json`;
- bump type is approved after the gates pass.

If the user explicitly asked to push first, synchronize clean local `main` only as described in the phase reference, then re-check `HEAD == origin/main` before continuing.

Checkpoint:

```text
release_state: current=<current_version> new=<pending> bump=<approved_bump> previous_tag=<pending> release_commit=pending tag=pending publication_intent=<yes|no>
```

## Phase 2: Generate Release Changes

Read `references/phase-2-generate.md`, then complete the whole phase before asking for confirmation.

Required outputs:

- `new_version` calculated from the approved bump;
- `node scripts/release/bump-version.ts <new_version>` run successfully, updating `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, and `msix/Package.appxmanifest` (`Identity Version` as `X.Y.Z.0`);
- Cargo metadata refreshed with `cd src-tauri && cargo check`;
- previous `v*` tag and non-merge release commit range identified before the release commit exists;
- Japanese GitHub Release notes and `CHANGELOG.md` entry generated from the filtered commit history;
- `todo.txt` changed only when matching release tasks are clear.

Show the generated release notes and changed files. If publication intent already covers release publication and the notes are grounded in inspected commits, continue to Phase 3 without waiting.

Checkpoint:

```text
release_state: current=<current_version> new=<new_version> bump=<approved_bump> previous_tag=<previous_tag|none> release_commit=pending tag=v<new_version> publication_intent=<yes|no>
```

## Phase 3: Commit, Tag, And Publish

Read `references/phase-3-publish.md`, then execute the publish sequence from the parent agent.

Required sequence:

1. Stage only release changes.
2. Commit as `release: v{new_version}`.
3. Capture the release commit hash from `HEAD`.
4. Create annotated tag `v{new_version}` on that exact commit.
5. Verify the local tag points to the release commit and the tagged version files contain `new_version`.
6. Run `RELEASE_TAG=v{new_version} mise run release:preflight:local` before pushing.
7. Show `current_version -> new_version`, categorized release notes, release commit hash, tag name, and `release_state`.
8. Push with `git push --atomic origin main v{new_version}` unless unsupported; use the documented fallback only when required.
9. Verify the remote annotated tag and peeled commit.
10. Create or update the draft GitHub Release notes through `gh`.
11. Verify the `release.yml` workflow run that matches `v{new_version}` and the release commit, then verify structured GitHub Release fields.

Ask explicitly whether pushing is okay only when publication intent has not already been approved.

Final report must include:

- pushed commit hash;
- pushed tag;
- remote annotated tag verification, including peeled `refs/tags/v{new_version}^{}` when available;
- matching `release.yml` workflow URL and evidence that its tag/ref and head SHA match the release;
- GitHub Release URL, `tagName`, and draft status;
- whether any `untagged-...` Release URL is acceptable based on structured fields;
- proceed to Phase 4 when publication is authorized; otherwise report the verified draft and remaining checks.

## Phase 4: Verify And Publish

Follow the verification/publication section of `docs/release-actions-start.md` for both routes. The parent verifies the original build run's exact tag/ref and SHA, required job conclusions, draft identity/body, and expected artifact inventory. Starter success, a dry run, or inventory-only recovery is not proof of a successful release build.

After identifying the original artifact-building run ID and attempt, read `references/artifact-verification.md` and run its read-only verifier before publication. A verification-only or dry-run attempt cannot stand in for the run named by the artifacts' provenance.

For asynchronous checks during Phase 4, inspect compact structured status for the exact original run and its active step. Start with a 30-second wait; after an unchanged poll, back off to 60 seconds. After a meaningful phase change, report it and restart at 30 seconds. Keep unchanged polls status-only, fetching asset inventories or logs after a phase change or failure. Report meaningful phase changes and completion or failure, and keep every wait at or below 60 seconds.

Keep the applicable checks in `docs/release-manual-verification.md`. Record passed, failed, not-in-scope, and explicitly waived checks accurately. A release-specific exception is not a standing waiver. Asset presence alone is not cryptographic signature verification.

When the required checks are satisfied and publication is authorized, pass the verifier's `draft_sha256` to `node scripts/release/publish-draft.ts v{new_version} {draft_sha256}` for either route. Stop on failure; never bypass the check with the GitHub UI or a raw draft edit. Re-read the Release and verify tag, published state, prerelease/latest policy, notes, and assets. Report its URL, source SHA, original build run URL/conclusion, asset summary, and verification exceptions.

## Guardrails

- Do not skip a failed pre-check.
- Do not generate release notes after the release commit has been created.
- Do not use lightweight tags.
- Do not let auxiliary subagents mutate release state; only an explicitly delegated release Worker may, within its release worktree.
- Do not push branch and tag separately unless the atomic push path is unavailable and the fallback is required.
- If the repo workflow changes, reconcile this skill with `.claude/commands/release.md` and `.claude/rules/release-workflow.md`.
