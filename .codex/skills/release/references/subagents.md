# Subagent Delegation

Auxiliary release subagents are assistants for evidence gathering only and stay read-only. The parent agent is the single writer and publisher, except for a release Worker the parent explicitly delegates to (see [Release Worker](#release-worker)).

## General Contract

Include this boundary in every auxiliary (non-Worker) release task:

```text
This is read-only release support. Do not edit files, run version bump commands, create commits, create tags, push, mutate GitHub Releases, rerun workflows, delete assets, or decide that a failed gate can be skipped. Return evidence and uncertainty only.
```

Ask for concise evidence:

- command shape used;
- commit range or files inspected;
- categorized findings;
- uncertainty or blockers.

## Commit Inventory Worker

```text
Inspect non-merge commits in <range> for an Ultra RSS Reader release.
Apply the release classification rules from phase-2-generate.md.
Return Japanese release note bullets grouped by GitHub Release heading, with commit hashes and subjects as evidence.
Do not edit files or run publishing commands.
```

Use when the commit range is long or release note wording is ambiguous.

## CHANGELOG/TODO Review Worker

```text
Review the proposed CHANGELOG.md and todo.txt release diff.
Check that CHANGELOG headings are plain text, Unreleased is cleared correctly, and todo.txt entries are only marked done when clearly mapped to released contents.
Return findings with file/line references when possible.
Do not edit files.
```

Use after Phase 2 edits and before the release commit when there is enough time to review in parallel with local checks.

## Workflow Consistency Worker

```text
Inspect .github/workflows/release.yml, .github/release.yml, .claude/commands/release.md, and .claude/rules/release-workflow.md for drift against the release skill.
Return only release-blocking drift or source-of-truth duplication risks.
Do not edit files.
```

Use when the release workflow or release docs have changed recently.

## Post-Push Observer

```text
Observe the latest release workflow and draft GitHub Release for tag <tag>.
Return workflow URL/status and gh release view structured fields.
Only report a workflow as matching when its tag/ref and head SHA match the expected release tag and commit.
Do not rerun workflows, edit releases, push, or delete assets.
```

Use after push when the parent can continue final reporting or prepare next steps while the observer checks remote state.

## Release Worker

The parent may delegate the Local CLI route (Phases 1–4 of the release skill) to one release Worker. Only one Worker writes per release. Default Worker model: Claude Haiku 5.5 (`driverKind: claudeAgent`, `model: claude-haiku-5-5`). The Worker may edit, commit, tag, push, and publish only inside its dedicated release worktree and only within the brief's scope. Auxiliary subagents stay read-only. A failed gate, an unexpected state, or a third failure of the same approach stops the Worker and is reported to the parent.

Procedure additions for the Worker (all other steps follow the phase references):

- Work in a dedicated worktree: `git wt release/v{new_version} origin/main`. This branch replaces the Phase 1 `main` branch-name gate for the Worker; the clean-tree check and `HEAD == origin/main` (SHA) check still apply, and `mise run check` runs on it as usual. Read `current_version` from `package.json` and the latest `v*` tag; `main` may be ahead of the last release commit.
- Push from the worktree branch with `git push --atomic origin HEAD:main v{new_version}`. Set `fetch.pruneTags=false` before creating the tag and restore it after remote tag verification as in `phase-3-publish.md`; run no `git fetch` between tag creation and push completion.
- A draft with an empty body fails `verify-draft-release`: set the notes first with `gh release edit v{new_version} --notes-file <file>`.
- A cancelled, hung, or failed release build follows [Failure and recovery](../../../../docs/release-actions-start.md#failure-and-recovery) only; wait for the run to complete first. Do not use `gh run rerun --failed` on a release build.
- After publication, wait for the **Store MSIX** run to reach `success` and record the submission ID ([Microsoft Store distribution](../../../../docs/microsoft-store-distribution.md)).

Required in the Worker brief: `release_state`, bump type, publication intent, the worktree rule, a pointer to this file and the phase references, and the completion report fields below. The parent re-verifies the report (`verify-draft-release`, published state, Store submission) before accepting it.

Completion report fields: release commit SHA; tag; build run ID; asset count; `verify-draft-release` result; sha256 / codesign / version evidence; publish time; Store run ID and submission ID.
