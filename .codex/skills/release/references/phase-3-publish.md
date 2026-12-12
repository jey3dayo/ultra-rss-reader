# Phase 3: Commit, Tag, And Publish

Start only after Phase 2 is complete and the notes are approved or publication intent already carries forward.

This is the Local CLI route. The Actions route is owned by `docs/release-actions-start.md`; do not mix its starter with this tag-push sequence.

## Create Commit And Tag

Stage only release changes and create:

```text
release: v{new_version}
```

### Protect the Unpushed Tag

On a retry, reuse `tag_prune_before` from the original checkpoint and keep the temporary setting in place.

For a new release, read all repository-local values before creating the tag:

```bash
git config --local --get-all --bool fetch.pruneTags
```

Exit status 1 with no output means the key is unset. Stop and report any other read failure. In the release checkpoint for this tag, record `tag_prune_before=unset` or the Boolean values in order, for example `tag_prune_before=false,true`. Carry the field through subsequent checkpoints.

If the key is unset or its last value is `true`, set it to `false`:

```bash
git config --local --replace-all fetch.pruneTags false
```

Before creating the tag, verify that any setting change succeeded and `git config --local --get --bool fetch.pruneTags` succeeds and returns `false`. Stop and report any failure. Check for running fetches that could prune tags across all worktrees of this repository, for example with `ps`, and wait for them to finish before creating the tag.

Linked worktrees share this setting and local tags. The local value overrides a global `fetch.pruneTags=true` even when another worktree fetches with pruning enabled. During this window, use ordinary fetches without `--prune-tags`, an explicit tag refspec for pruning, or a remote or worktree override that enables tag pruning.

### Create the Tag

Capture the release commit hash from `HEAD`, then create an annotated tag from that exact commit:

```bash
git rev-parse HEAD
git tag -a v{new_version} -m "v{new_version}"
```

Before any push, verify all of these:

```bash
python3 .codex/skills/release/scripts/release_checks.py verify-tag v{new_version} {release_commit_hash} {new_version}
RELEASE_TAG=v{new_version} mise run release:preflight:local
```

The verification requires:

- `git rev-list -n 1 v{new_version}` exactly matches the release commit hash from `git rev-parse HEAD`;
- `git show v{new_version}:package.json` contains `"version": "{new_version}"`;
- `git show v{new_version}:src-tauri/Cargo.toml` contains `version = "{new_version}"`;
- `git show v{new_version}:src-tauri/Cargo.lock` contains exactly one `ultra-rss-reader` package entry at `{new_version}`;
- `git show v{new_version}:src-tauri/tauri.conf.json` contains `"version": "{new_version}"`;
- `git show v{new_version}:msix/Package.appxmanifest` contains `Identity Version="{new_version}.0"`.
- the local release preflight mirror succeeds before the tag is pushed, including version parity, release build contamination, format, TypeScript, and CI unit tests.

Abort if the tag points at any earlier commit, any tagged file still shows the previous version, or the local release preflight mirror fails.

Before any push, show:

- `current_version -> new_version`;
- categorized release notes;
- release commit hash;
- tag name;
- compact `release_state`.

Ask explicitly whether pushing is okay only when publication intent has not already been approved.

## Push Safely

On approval, prefer:

```bash
git push --atomic origin main v{new_version}
```

If `--atomic` is unsupported, fall back to:

```bash
git push origin main --follow-tags
```

Then verify that the exact remote tag exists:

```bash
python3 .codex/skills/release/scripts/release_checks.py verify-remote-tag v{new_version} {release_commit_hash}
```

If `refs/tags/v{new_version}` is missing after the fallback, push the tag explicitly with `git push origin v{new_version}` and verify again.

For annotated tags, `refs/tags/v{new_version}` is the tag object and `refs/tags/v{new_version}^{}` is the peeled release commit. Verify both refs exist when possible, and compare the peeled `^{}` ref to the release commit hash.

### Restore Tag Pruning

Keep `fetch.pruneTags=false` while the tag is unpublished and the release is still in progress, including during a deferred or failed push. Restore any temporary override once remote tag verification succeeds or the release is abandoned. When abandoning a release with a local-only tag, confirm how to handle it before restoring the setting and retain the override while the tag still needs protection.

- Previously unset: run `git config --local --unset fetch.pruneTags`.
- Previously set: run `git config --local --replace-all fetch.pruneTags <first-recorded-value>`, then restore any remaining values in order with `git config --local --add fetch.pruneTags <value>` for each one.

If the original checkpoint cannot be recovered, leave the override in place and report that the previous local value is unknown.

## Workflow Constraints

- Verify the workflow run by matching the release tag/ref and release commit. Do not report an unrelated latest run as the release run.
- Use structured output such as `gh run list --workflow=release.yml --limit=20 --json databaseId,url,status,conclusion,headSha,headBranch,event,displayTitle,createdAt` and select a run whose `headSha` is the release commit and whose tag/ref/title corresponds to `v{new_version}`.
- The release workflow concurrency group is keyed by the release tag for both tag push and manual dispatch, with `cancel-in-progress: false`.
- For dry-run limits, duplicate-run handling, and all retry/asset-recovery decisions, use [Failure and recovery](../../../../docs/release-actions-start.md#failure-and-recovery). This reference does not define a separate recovery policy.
- Build dispatches must select the release tag as both workflow ref and `release_tag`. Verify `headSha` and `headBranch` match the release commit/tag; do not build from a `main` dispatch ref.
- For artifact-building runs, source preflight requires the release tag to exist on `origin`, be an annotated tag object distinct from its peeled commit, match the checkout commit, and be reachable from `origin/main`.
- For artifact-building runs, signing preflight stops before release quality checks, Tauri artifact creation, or asset upload when `TAURI_SIGNING_PRIVATE_KEY` or `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` is missing.
- The release workflow keeps Releases as drafts.
- Stable tags use `prerelease=false`.
- semver prerelease tags such as `v1.2.3-alpha.1` use `prerelease=true`.
- build metadata alone such as `v1.2.3+build.1` does not make the Release a prerelease.
- `.github/release.yml` only owns Release Drafter PR-label changelog grouping.
- The release workflow and this skill own release notes publication, tag validation, artifact builds, updater sidecars, provenance, and draft Release asset publication.
- Artifact-building preflight stops before creation if the checkout commit, tag target commit, main ancestry, or version files do not match.

## Update GitHub Release Notes

Try this first:

```bash
gh release edit v{new_version} --notes "..."
```

If the Release does not exist yet because the workflow is still running, create it:

```bash
gh release create v{new_version} --draft --notes "..."
```

Treat the CLI as the source of truth for release note body text for this Local CLI route. The Actions starter instead copies the reviewed version section from `CHANGELOG.md`. The release build does not generate notes.

After create/edit, verify with:

```bash
gh release view v{new_version} --json tagName,isDraft,url,body
```

Confirm `tagName` is `v{new_version}`, the body matches the intended notes, and the draft state is expected.

A draft Release URL containing `untagged-...` is not automatically a failure. Classify it by structured `gh release view` fields. If `tagName` is `v{new_version}` and `isDraft` is expected, report the URL normally.

## Optional Read-Only Subagent

After build verification, follow Phase 4 in the release skill and `docs/release-actions-start.md`. Publish only when the required checks and user authorization cover it.

Use a read-only subagent after push when workflow observation may take time:

```text
Observe the latest release workflow and draft GitHub Release for tag <tag>.
Do not rerun workflows, edit releases, push, or delete assets.
Return only a workflow URL/status whose tag/ref and head SHA match the expected release tag and commit, plus gh release view structured fields and any mismatch with expected tag/draft state.
```

The parent decides whether to wait, rerun, or stop.
