---
type: checklist
title: Release Manual Verification
description: Manual release checks for packaged builds, live services, updater behavior, keyring validation, and sign-off.
resource: urn:ultra-rss-reader:docs:release-manual-verification
tags: [category/release, audience/maintainer, environment/local]
timestamp: 2026-07-04
audience: maintainer
owner: project-maintainers
---

# Release Manual Verification

`mise run ci` is the repository gate, but it intentionally stops before live-service and packaged-app checks.
Use this checklist before cutting a normal release tag or shipping a packaged build to someone else.

For an urgent patch that only fixes a released regression, use the [Hotfix Release Checklist](#hotfix-release-checklist) first, then run only the manual checks that match the changed surface.

## When to Run It

- Before tagging `v*`
- Before sharing a packaged build for external verification
- After changing updater, keyring, account auth, or packaged-app startup behavior
- After changing uninstall, private data reset, support dump, or diagnostics retention behavior
- After changing updater download, OPML export, database backup/restore, or
  other long-running native operation progress, cancellation, retry, or
  partial-artifact behavior

## Affected-Surface Entry Points

Use these links to find the existing checks for each changed surface.

| Surface | Existing checklist sections |
| --- | --- |
| Every release | [Published install](#2-published-release-install-verification), [provenance](#2a-release-provenance-and-sbom-record), [development-only contamination](#2b-release-dev-only-contamination-record), [packaged startup](#5-packaged-startup-verification), [logs](#8-log-and-recovery-sanity-check) |
| Authentication or secrets | [FreshRSS live verification](#1-freshrss-live-verification), [native keyring](#3-native-keyring-verification), [macOS Keychain diagnostics](#3a-macos-keychain-re-prompt-signature-diagnostics) |
| Updater or installation | [published install](#2-published-release-install-verification), [updater](#4-packaged-updater-verification), [packaged startup](#5-packaged-startup-verification), [Windows trust](#2c-windows-installer-signing-and-smartscreen-verification), [macOS quarantine](#2d-macos-quarantine-and-app-translocation-verification) |
| Diagnostics or data handling | [logs](#8-log-and-recovery-sanity-check), [uninstall, reset, and support artifacts](#9-uninstall-private-data-reset-and-support-artifact-retention) |
| Long-running operation behavior | [import/export cancellation](#9a-importexport-cancellation-verification) |
| Optional Linux packaging | [Linux packaging](#2g-optional-linux-packaging-verification) |

This table routes reading only. Record scope and outcomes in the owning sections; a route alone marks no check out of scope and grants no waiver.

## Prerequisites

1. `mise run ci` passes on the release commit.
2. A packaged build is available for the target OS.
3. FreshRSS live credentials are available in `.env` if the build still supports FreshRSS.
4. A draft release with updater-signed artifacts exists if you are verifying
   the updater install path.
5. The previous release build is available when verifying updater install and restart behavior.

### macOS Signing Baseline

Current release policy assumes no Apple Developer Program / Developer ID. macOS
artifacts are ad-hoc signed with `signingIdentity: "-"`.
`codesign --verify --deep --strict` must pass for the packaged `.app`.
Gatekeeper notarization assessment is required only when Apple notarization
credentials are configured for the workflow; otherwise record the `spctl`
result as skipped or rejected by policy instead of treating it as a release
failure.

## Release Path Decision

Use this table before choosing the amount of manual verification. It separates
release process decisions from implementation work; do not change signing,
notarization, updater, or artifact generation behavior during this checklist.

| Path                     | Use When                                                             | Required Manual Entry                                                                                                       | Evidence                                                                                                |
| ------------------------ | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Normal release           | A scheduled release, feature release, or mixed fix release           | Run the full checklist sections that match the changed surface                                                              | OS, artifact name, release URL, digest, logs, and screenshots for each platform in scope                |
| Hotfix release           | A patch fixes a released regression and should avoid unrelated scope | Start with [Hotfix Release Checklist](#hotfix-release-checklist), then run only the smoke checks affected by the regression | Affected version, regression summary, focused tests, skipped checks with reasons, and artifact evidence |
| Rollback or republish    | A published artifact is broken, unsafe, or must be replaced          | Record the old artifact, the replacement or rollback decision, and the user-facing guidance before changing release state   | Old release URL, old digest, replacement digest if any, and rollback or upgrade note                    |
| Manual native smoke only | No release is being cut, but packaged OS behavior changed            | Run the short smoke checklist for the affected OS and feature only                                                          | Expected result, redacted log note, and screenshot for any OS prompt or warning                         |

## Short Manual Smoke Checklist

Use these short checks to decide whether a release candidate needs the detailed
sections below. Record `not in scope` with a reason instead of forcing checks for
platforms or surfaces that did not change.

### Normal Release Smoke

- OS: macOS and Windows for the platforms being released.
- Expected result: published artifacts install, launch, report the expected
  version, and can reach the first usable app screen without dev credentials.
- Evidence: artifact name, release URL, SHA-256 digest, app version, and one
  redacted startup log note per OS.

### Hotfix Release Smoke

- OS: every OS affected by the released regression; include both macOS and
  Windows when the regression is in updater, startup, keyring, or packaging.
- Expected result: the regression is fixed without introducing unrelated
  release-surface changes, and any narrower quality gate is explicitly recorded.
- Evidence: affected release version, fixed tag or commit, focused test command,
  changed manual sections, skipped manual sections with reasons, and artifact
  digest for every replaced artifact.

### macOS Notarization And Quarantine Smoke

- OS: macOS, using a published artifact downloaded through the normal browser or
  GitHub Releases path.
- Expected result: the ad-hoc signed app passes strict `codesign`
  verification, the Gatekeeper / notarization outcome matches the configured
  release policy, quarantine behavior is recorded, and launching from
  `/Applications` uses the expected app data and log locations.
- Evidence: `codesign` result, `spctl` result or skipped-by-policy note,
  quarantine attribute note, notarization or Gatekeeper prompt screenshot if
  shown, and a redacted log note.

### Windows SmartScreen Smoke

- OS: Windows clean profile or VM, using the published installer artifact.
- Expected result: installer signature is valid, SmartScreen behavior is known,
  install does not require developer mode or local rebuild steps, and the app
  launches with the expected version.
- Evidence: `Get-AuthenticodeSignature` result, publisher/certificate summary,
  SmartScreen prompt screenshot if shown, artifact digest, and install/uninstall
  result.

### First-Run Permission Prompt Smoke

- OS: target OS with a clean profile or reset permissions for the packaged app.
- Expected result: first-run prompts appear only after user-initiated actions,
  denial leaves retryable UI, and no prompt reveals credentials or private URLs.
- Evidence: screenshot of each OS prompt with private data redacted, action that
  triggered it, deny/retry result, and redacted release log note.

### Updater Smoke

- OS: every platform whose updater path is being verified.
- Expected result: an installed previous release detects the draft or published
  update, downloads it, restarts into the expected version, and can recheck after
  a failed or canceled update. A partial download, stale pending update, or
  resumed progress indicator is never recorded as success unless the signed
  artifact is revalidated against the current manifest.
- Evidence: previous version, target version, release URL, updater log note,
  success or failure screenshot, and app data backup confirmation before testing
  an existing profile.

### Long-Running Native Operation Preflight

Use this preflight when a PR changes updater download, OPML export, database
backup/restore, native file-dialog write flows, operation progress, cancellation,
retry, or cleanup behavior.

Record the sleep/resume, cancel, retry, and partial-artifact stance for each
affected operation in the PR or release verification notes:

- `supported`: the release deliberately supports the lifecycle path, manual
  verification covers it on each affected OS, and the result includes artifact
  validation or cleanup evidence.
- `guarded`: the lifecycle path is blocked, canceled, deferred, or forced
  through a fresh retry with user-visible copy and log evidence.
- `unsupported`: the release does not promise the lifecycle path; verification
  proves the app does not report success, reuse stale artifacts, or hide the
  failure.

Do not define a new formal sleep/resume support contract in this checklist.
The baseline stance per surface (updater download, OPML export, database
backup/restore) is recorded in the stance table in the "Sleep And
Long-Running Native Operation Cancellation" section of
[feed-content-privacy.md](./feed-content-privacy.md); treat that table as the
source of truth instead of duplicating it here. If a release intends to make
sleep/resume officially supported for one of these surfaces, leave the design
decision, state machine, and artifact lifecycle contract update in that
document.

## Checklist

Use the currently published release, workflow run, and packaged artifact names
as observed evidence. Do not treat examples in this document as required file
names or workflow internals unless the release contract already requires them.

### 1. FreshRSS Live Verification

Run `mise run test:live`. This gate is intentionally opt-in and requires
`FRESHRSS_URL`, `FRESHRSS_USER`, and `FRESHRSS_PASS` from the operator
environment. Live provider tests stay out of mise run check and require explicit
operator opt-in with redacted evidence. Do not print FreshRSS URL, username,
password, tokens, cookies, or response bodies in live test logs or verification
notes.

Confirm:

- FreshRSS authentication succeeds with real credentials.
- FreshRSS reauthenticates for the sync session with stored credential material;
  expired or rejected tokens surface as auth failure/backoff instead of a
  background refresh loop.
- Initial sync completes without manual DB cleanup.
- Existing FreshRSS subscription reconciliation and folder cleanup behave as
  defined in the [provider sync contract](./feed-content-privacy.md#provider-sync-contract),
  including what folder cleanup must not remove (local starred articles,
  pending read/star mutations, tags, history, or OPML-exportable subscription
  metadata).
- Many-account sync drains overdue accounts fairly per the scheduler fairness
  contract in that document, and one slow or retry-delayed account does not
  prevent another ready account from syncing on a later tick or manual sync.
- Partial sync success remains visible with matching freshness language in
  account detail, sidebar/feed list, and article list surfaces, per the
  partial freshness display contract in that document.
- Basic article read/unread and star actions still round-trip correctly.
- The verification record contains only pass/fail status and sanitized account labels, not credential values.

### 2. Published Release Install Verification

For user-facing installation and first-launch instructions, see the [English guide](../README.md#install) or [Japanese guide](../README.ja.md#インストール).

Install the published release artifact downloaded from GitHub Releases. Do not use `mise run app:install` for this step.

Confirm and record:

- Published release artifact name and release URL
- Release asset digest, for example `sha256:<digest>`
- Updater signature sidecar asset name, source release URL, and whether the
  sidecar matches the published artifact being installed
- Codesign result, for example `codesign --verify --deep --strict --verbose=2 <app>`
- Gatekeeper result, for example `spctl --assess --type execute --verbose <app>`, or the skipped-by-policy reason when Apple notarization credentials are not configured
- Installed app identifier or bundle identifier observed from the packaged app
- Installed app version shown by the packaged app
- Quarantine and first-launch result from the published artifact path, or the
  reason those checks are not in scope for the target OS
- Update check smoke result from the installed published artifact, including
  whether it reports no update, offers the expected update, or fails safely

`mise run app:install` is only a local build/install helper. It rebuilds from the current checkout and may re-sign the local macOS app after copying it into `/Applications`; it is not evidence that the published release artifact, notarization, or Gatekeeper path works.

### 2a. Release Provenance And SBOM Record

Record this for every release before publishing the draft release.

For the machine-checkable draft pass over the exact asset inventory, GitHub
digests, updater signatures, `latest.json` aliases, checksums, and build
provenance, use the [release artifact verifier guide](../.codex/skills/release/references/artifact-verification.md).
This pass complements the OS and packaged-app checks below; it does not replace
codesign, Gatekeeper, installer, or device verification.

Confirm and record:

- Release tag and tag target SHA.
- Annotated tag object SHA, tag target SHA, and confirmation that the tag exists
  on `origin` before the workflow creates artifacts.
- Source commit SHA and the PR, merge commit, or release note that explains the
  user-visible change set.
- PR number or merge commit subject for the source commit.
- Source commit SHA checked out by the release workflow.
- Release automation run id or URL, including the triggering ref when available.
- For each published app artifact: target platform, release URL, SHA-256 digest,
  and the matching updater checksum/signature evidence when the platform uses
  updater sidecars.
- Updater checksum sidecar asset.
- Updater signature sidecar asset.
- Provenance, license, dependency, or SBOM evidence attached to the release, or
  the explicit reason that no such record exists for this release.
- Draft release attachment inventory before publishing, grouped by platform and
  evidence type so missing or mismatched artifacts are visible without relying
  on hard-coded file names.
- If updater signing secrets are unavailable, the workflow must stop before
  artifact build or draft Release upload. Record the missing secret names shown
  by the workflow copy, or record that `workflow_dispatch` used `dry_run=true`
  and intentionally skipped artifact publication. Apple Developer ID /
  notarization credentials are optional under the current macOS release policy.

### 2b. Release Dev-Only Contamination Record

Confirm this from the release workflow static gate and, when inspecting packaged artifacts, from the release artifact being published.

Confirm and record:

- The release workflow used `src-tauri/tauri.release.conf.json`, not `src-tauri/tauri.dev.conf.json`.
- The release workflow did not set `DEV_CREDENTIALS` or `ULTRA_RSS_DEV_CREDENTIALS`.
- The release capability did not include debug-only MCP bridge permissions.
- dev mocks were not used as evidence for release install, updater, signing, or startup verification.
- Debug scenario state was either absent from the packaged release path or explicitly user-gated as a normal app debug setting, not preloaded release state.

### 2c. Windows Installer Signing And SmartScreen Verification

Run this on a clean Windows profile or VM before publishing a Windows installer broadly. This is a manual reputation and trust-path check; do not treat local CI success as evidence that SmartScreen behavior is acceptable.

Confirm and record:

- Installer artifact name, release URL, and SHA-256 digest.
- Authenticode signature result, for example `Get-AuthenticodeSignature <installer>`.
- Publisher name, certificate subject, certificate issuer, and timestamp status shown by Windows.
- Whether SmartScreen shows no prompt, a reputation warning, or an unknown-publisher warning.
- Screenshot of any SmartScreen or Windows Security prompt, with usernames, local paths, account names, feed URLs, and server URLs redacted.
- Whether installing from the signed artifact completes without requiring developer mode, bypass scripts, or local rebuild steps.
- Whether the installed app launches, reports the expected version, and can be uninstalled through the normal Windows app flow.

If SmartScreen reputation is missing but the signature is valid, record it as a release risk instead of re-signing locally. Future policy work should define the EV/OV certificate, timestamping, and publisher reputation strategy before changing installer signing behavior.

### 2d. macOS Quarantine And App Translocation Verification

Run this with the published macOS artifact downloaded through the normal browser or GitHub Releases flow, before manually clearing quarantine attributes or moving support files. This verifies the path users get after downloading the release, not a locally rebuilt or re-signed app.

Confirm and record:

- Downloaded artifact name, release URL, SHA-256 digest, and whether the downloaded artifact has the `com.apple.quarantine` extended attribute.
- Gatekeeper and notarization policy result before first launch, including any warning or confirmation prompt.
- Whether launching directly from the mounted DMG works or is intentionally blocked by policy.
- Whether launching after copying to `/Applications` opens the same app version and does not require removing quarantine manually.
- Whether the app appears to run from a translocated path on direct launch, and whether that path changes after moving the app to `/Applications`.
- Whether the app data directory, release log directory, updater cache, and packaged resources resolve to the expected app-owned locations in both direct-launch and `/Applications` launch paths.
- Whether the in-app log-directory flow opens the same release log namespace after relaunching from `/Applications`.
- Screenshot or log note for Gatekeeper, notarization, quarantine, or translocation evidence, with usernames and local paths redacted.

If translocation changes resource resolution, log directory behavior, or app data visibility, stop the release handoff and treat it as a packaged-startup issue. Do not work around it by clearing quarantine on the verifier machine.

### 2e. First-Run Permission Prompt Verification

Run this from a clean OS profile or after resetting only the relevant OS permissions and app data for the packaged app. The goal is to record the first-run user experience for release artifacts, not development builds.

Confirm and record:

- First account setup reaches native keyring access without falling back to dev credentials or showing an unexplained OS prompt.
- First OPML import or database restore file-open dialog appears as a user-initiated action and handles cancel as a neutral result.
- First OPML export or database backup save dialog applies the expected extension and overwrite-confirmation policy.
- First clipboard copy action succeeds or reports permission denial with action-specific recovery copy.
- First network sync or account test uses the configured provider URL and reports offline, TLS, auth, or permission failure as distinct outcomes.
- Denying any prompt that the OS allows denying leaves the app in a retryable state and writes enough redacted release log context to debug the denial.
- Screenshots of OS permission prompts redact local usernames, local paths, account names, feed URLs, server URLs, and credential material.

For permission-denied results, verify the user-facing copy gives one concrete next action for the denied surface:

- File or folder access: ask the user to choose another readable or writable location, or reopen the picker after changing OS file permissions.
- Native open/save dialog access: ask the user to retry the same import, export, backup, or restore action from the visible app control; cancel remains neutral.
- Keyring access: ask the user to unlock or allow the OS credential prompt and retry account setup, edit, or sync without switching to dev credential storage.
- Clipboard access: ask the user to grant clipboard permission or use the visible fallback action to copy, open, or inspect the same value.

If a release adds a new permission prompt, record the user-visible feature that triggers it, the fallback when denied, and whether the prompt appears before the user takes an action that explains why access is needed.

### 2f. Windows Hidden Console And Crash Visibility Verification

Run this on the Windows packaged release artifact. This is a manual packaged-app check for the production window subsystem and startup failure surface; do not use a dev build as evidence.

Confirm and record:

- Normal launch does not leave an unexpected console window behind the app.
- Startup, account sync, updater check, and normal quit write release logs without requiring a visible console.
- A controlled startup failure or known crash-reproduction build, when available, leaves a user-visible failure surface such as a dialog, error window, or supportable OS crash record.
- The same failure writes a redacted release log entry or crash artifact that support can correlate without exposing credentials, tokens, account names, feed URLs, server URLs, or local paths.
- The process exit behavior is recorded when launch fails before the main window opens.
- If Windows hides the console, crash visibility still includes a support path that does not require the user to run the app from PowerShell.

If crash visibility depends on a code change, skip that part for the current release and record the missing behavior as release risk instead of changing native code during manual verification.

### 2g. Optional Linux Packaging Verification

Linux packaging is intentionally opt-in. Tag pushes keep the regular macOS and
Windows release matrix unchanged; use `workflow_dispatch` with
`build_linux: true` when Linux packaging needs to be exercised. The input
defaults to `false` because Linux is not in the current user rollout.

When the optional job is enabled, verify:

- The `ubuntu-24.04` runner installs the Tauri 2 Debian/Ubuntu prerequisites
  from the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/):
  `libwebkit2gtk-4.1-dev`, `build-essential`, `curl`, `wget`, `file`,
  `libxdo-dev`, `libssl-dev`, `libayatana-appindicator3-dev`, and
  `librsvg2-dev` (plus `patchelf` for AppImage bundling).
- The release contains one `.deb` and one `.AppImage` artifact, and does not
  contain an `.rpm` artifact. The read-only release verifier requires both
  versioned `amd64` binaries together with `release-provenance-linux-x86_64.json`
  (23 assets including the 20 core assets). It compares both binary hashes
  against downloaded bytes and GitHub digest/size metadata, and binds the
  proof to the exact source, tag target, release tag, dispatch run, attempt,
  ref, Linux platform, and the Release ID returned by the original Tauri build.
  The producer records that ID from `LINUX_RELEASE_ID`; upload checks its
  draft/tag through the fixed-ID API and posts only to that ID's upload URL.
  A deleted/recreated draft cannot receive the old proof. Existing proof assets
  cause a failure for manual inspection; no automatic deletion or retry occurs.
  The selected attempt's jobs must include a
  successful `Generate Linux release provenance` step in a successful job;
  absent, skipped, or failed generation rejects Linux assets even when the
  supplied proof matches. A core-only release still requires 20 assets.
- The Linux job remains excluded from the updater manifest in this change. The
  verifier continues to validate only the existing macOS and Windows updater
  signatures and aliases.
  Tauri 2 supports a Linux AppImage updater artifact using the
  `linux-x86_64` platform key with `.AppImage` and `.AppImage.sig`, but this
  workflow keeps `latest.json` limited to macOS and Windows until Linux updater
  support is deliberately added to the repository's release contract and
  packaged verification.
- The maintainer records the workflow run URL, source commit, artifact names,
  and SHA-256 digests after the first successful `build_linux: true` dispatch.

### 2h. Windows Web Preview Keyboard Verification

Run this on the Windows packaged release artifact whenever a Windows test
environment is available. This is a standing, version-independent verification
item for the Web Preview keyboard input path. It is not satisfied by the
general Windows or packaged-app checks in sections 2c, 2f, 3, 4, or 5; those
cover installer signing, crash visibility, keyring, updater, and startup, not
keyboard input routing.

Confirm and record:

- Layout-dependent keys resolve through `ToUnicode`. In
  `src-tauri/src/browser_webview/shortcuts.rs`,
  `browser_shortcut_key_from_virtual_key` reaches
  `browser_shortcut_key_from_windows_layout` only for keys the fixed tables do
  not claim, so this group is symbol keys plus Shift-and-digit combinations
  (Shift+2 must produce the layout's glyph, not `2`). Verify these on a
  non-US layout, because a US-only check cannot distinguish the two paths.
- Fixed virtual-key names resolve from the platform-independent table in
  `browser_shortcut_key_from_virtual_key_name` (Enter, Tab, Backspace, Space,
  the arrow keys, F1-F12, Escape), from the digit arm of
  `browser_shortcut_key_from_virtual_key` when Shift is not held, or from its
  A-Z letter arm whether or not Shift is held, and never reach `ToUnicode`. Verify
  that they fire, but do not treat them as layout-dependent; expecting a layout
  to change them would fail a check the implementation is not trying to
  satisfy.
- While the Web Preview surface has focus, an unmodified single-key press is
  correctly left to the previewed page rather than intercepted by the app,
  while modifier-key shortcuts still fire. Record this as two separate
  results, not one combined "keyboard works" result.
- Use Ctrl, optionally with Shift, for the modifier case reachable from the
  settings UI. The recorded shape in `src/lib/keyboard/keyboard-shortcuts.ts`
  holds `metaKey`, `ctrlKey`, and `shiftKey` with no Alt flag,
  `shouldIgnoreGlobalShortcutKeyboardEvent`
  (`src/lib/keyboard/global-shortcut-targets.ts`) drops events with Alt held,
  and the settings UI refuses to record an Alt combination.
- An Alt or Option binding that is already stored is a separate case, and it
  is implemented: `normalize_saved_browser_shortcut`
  (`src-tauri/src/browser_webview/shortcuts.rs`) accepts `Alt`, `Option`, and
  `⌥` in a saved binding, and the native monitor reads the Alt state from
  `VK_MENU` (`src-tauri/src/browser_webview/escape_accelerator.rs`).
  `Alt+S` and `Option+Shift+J` matching is covered by
  `browser_preview_shortcut_matching_supports_command_control_and_alt_bindings`.
  Because the settings UI cannot create one, seed it before the check by
  writing the preference row directly — the binding is read from the app's
  SQLite preferences (see `try_load_browser_preview_prefs_from_db`), keyed as
  `shortcut_<action>` with a value such as `Alt+S`. Do not skip this: the
  matching path is a live regression surface, and treating Alt as
  unsupported would let a break in it pass unnoticed.
- The Windows OS build and keyboard layout used for the check, for example
  Windows 11 23H2 with a US QWERTY or JIS layout.
- The app version the check was run against and the result (pass, fail, or
  partial), so drift across versions stays visible.

Status: Windows has not been verified for this item as of this entry. Run it
the next time a Windows test environment becomes available (VM, physical
machine, or an interactive Windows CI session), and record the owner, date, OS
build, keyboard layout, app version, and result directly in this section when
it is first run.

### 3. Native Keyring Verification

Run the packaged app on the target OS with normal credentials storage enabled.

Confirm:

- Adding a FreshRSS account stores credentials without falling back to dev storage.
- Restarting the app keeps the account usable without re-entering the password.
- Editing account settings does not silently lose the stored secret.
- Removing the account leaves the app in a clean state and does not block re-adding it.
- A failed credential save leaves the account list and keyring in a retryable state.

### 3a. macOS Keychain Re-Prompt Signature Diagnostics

Run this when macOS asks for the login password again after a packaged update
reads an existing FreshRSS API password from Keychain. This diagnoses app
identity drift; it does not change FreshRSS auth, Keychain service names,
database schema, or Tauri command payloads.

Use only apps installed from published release artifacts or the in-app updater.
Do not use `mise run app:install`, `mise run app:dev:native-keyring`, or any
locally re-signed `.app` as evidence for this check.

Record the older installed app before updating:

```bash
pnpm run diagnose:macos-keychain-signature -- record \
  --label before-update \
  --version "<old-version>" \
  --artifact-url "<old-release-artifact-url>" \
  --out tmp/macos-keychain-signature-before.json
```

After the in-app updater installs and restarts the new app, record the updated
app and compare the stable signing fields:

```bash
pnpm run diagnose:macos-keychain-signature -- record \
  --label after-update \
  --version "<new-version>" \
  --artifact-url "<new-release-artifact-url>" \
  --out tmp/macos-keychain-signature-after.json

pnpm run diagnose:macos-keychain-signature -- compare \
  --before tmp/macos-keychain-signature-before.json \
  --after tmp/macos-keychain-signature-after.json \
  --out tmp/macos-keychain-signature-comparison.md
```

Confirm:

- `identifier`, `TeamIdentifier`, authority chain, and designated requirement
  match before and after the update.
- `CDHash` is recorded but ignored because it is allowed to change between
  versions.
- The Keychain scope remains service `ultra-rss-reader` and Ultra RSS Reader
  account id only; password values are never read, logged, or screenshotted.
- If stable fields differ, classify the failure as release artifact signature
  drift, updater-installed app mismatch, or local ad-hoc re-signing
  contamination.
- If stable fields match but the prompt persists, classify it as a legacy
  Keychain ACL/item issue and re-save the affected account credential from the
  packaged app before re-testing.

### 4. Packaged Updater Verification

Use an installed older build plus a signed draft release.

Before testing against an existing profile, show or record the user-facing
guidance required by [feed-content-privacy.md](./feed-content-privacy.md#backup-and-export-privacy-levels):
recommend a private OS-level copy of the complete app data directory or
database backup set before replacement (in local-file credential mode the app
data directory contains plaintext `credentials.json`, so that copy must stay
private), and state that the backup can contain private reading/subscription
history and is not app-encrypted by Ultra RSS Reader. The user can continue
without a backup only when the flow records that the profile is disposable or
already backed up elsewhere.

Before verifying the updater UI, classify the release notes, `CHANGELOG.md`
entry, and in-app updater message from the same user-visible change set.
The updater message can stay shorter than the release notes, but it must not
hide a change that affects update urgency.

Use these release copy classes consistently:

- Security or privacy fix: mention it in release notes and the updater message
  when users should update promptly. Keep exploit details, secrets, private
  URLs, and account identifiers out of both surfaces.
- Data migration or storage compatibility change: mention the migration in
  release notes and the updater message, including whether the app must restart
  and whether downgrade or rollback is unsupported after launch.
- Manual action required: mention the action in both surfaces and link to the
  public recovery or verification guidance. Do not rely on an internal TODO as
  the only instruction.
- Known issue: include it in release notes and, when it changes update urgency,
  in the updater message. State the affected surface, user-visible impact, and
  workaround or mitigation.
- Rollback impossible or unsafe: state it explicitly in release notes and the
  updater message before users start the update path.
- Internal-only maintenance: keep it in `CHANGELOG.md` or internal task notes
  only when there is no user-visible behavior, privacy, data, installer,
  updater, or recovery impact.

Known-issue policy:

- User-visible risk, data-loss risk, privacy risk, failed migration risk, broken
  updater/install path, or a required user workaround must be public release
  note material for the affected release.
- Internal-only risk may stay in `todo.txt` or its linked GitHub issue when it
  has no expected user-facing behavior and no user action can reduce the risk.
- If a tracked risk is mentioned publicly, describe the risk in user terms and
  link to stable public docs or issue references when available. Do not link
  release notes directly to `todo.txt`; it is an internal planning file and may
  be rewritten or removed.
- If no public link exists, keep the release note self-contained and record the
  internal task name in the release handoff or verification notes.
- A known issue should include a workaround when one exists. If no workaround
  exists, say that plainly and include the expected fixed-version or follow-up
  tracking path when known.

Confirm:

- Before testing against an existing profile, the verifier has preserved a private OS-level copy of the app data directory or complete database backup set.
- The installed app reports the expected app identifier and release update
  endpoint for the platform being verified.
- The updater signature sidecar from the draft or published release belongs to
  the target app artifact and is not reused from another artifact or platform.
- The app can detect the new version from the packaged build.
- Manual update check smoke from the installed published artifact reaches a
  terminal state: no update available, expected update available, or a
  user-visible safe failure.
- Record whether packaged updater verification passed, failed safely, or was
  skipped with a release-surface reason.
- Download starts and completes without a stuck progress state.
- If OS sleep is introduced during download, resume does not leave a partial
  artifact, stale progress, or stale success state; manual recheck starts a
  fresh flow unless the artifact is revalidated against the current manifest,
  signature, and database compatibility gate.
- Install/restart applies the new version successfully.
- If updater verification fails, the app stays on the current version and surfaces a useful error.
- After a failed download or install, a manual recheck can start a fresh updater flow.
- After any download, install, or restart failure, record app binary version,
  database schema version, and pending update state before retrying. If the
  three states disagree, stop normal update retry and follow the
  release/update safety contract in the incident runbook.
- A retry after failed install must use a freshly verified signed artifact or a
  revalidated pending artifact that matches the current manifest and database
  compatibility gate; stale or partial pending update state is not installable.
- Verification notes classify updater download sleep/resume, cancel, retry, and
  partial-download handling as `supported`, `guarded`, or `unsupported`.

### 5. Packaged Startup Verification

Start the packaged app from a clean user data profile when possible, then repeat once with an existing profile from the previous release.

Confirm:

- The first window appears without requiring a dev server or dev credentials path.
- The main window opens on a visible display after disconnecting any external monitor used by the previous run.
- Saved negative or off-screen window coordinates are not restored; the fallback is the platform default visible placement.
- A resized window reopens at the same size, centered on the current display. A window maximized at quit reopens at the last non-maximized size, not maximized and not at the size the maximized window covered.
- A brief resize from the configured default size shortly after launch is expected: the restored size is applied from the delayed startup task, not during window creation.
- A window size saved on an external high-DPI display fits inside the built-in display when the app is reopened with the external monitor disconnected.
- Existing accounts, preferences, and last selected reader state load without schema errors.
- A migration failure message points to the backup location and tells the verifier to preserve logs before retrying.
- Quitting and reopening the app does not require manual cleanup of `-wal` or `-shm` files.

### 6. App Data and Bundle Identifier Migration Policy

Keep the release bundle identifier stable at `com.jey3dayo.ultra-rss-reader`.
Changing it changes the OS-owned app data, log, and credential namespaces, so a release that changes the identifier must not ship without an explicit migration plan.

Confirm before release:

- `src-tauri/tauri.conf.json` and `src-tauri/tauri.release.conf.json` both use `com.jey3dayo.ultra-rss-reader`.
- No automatic app data directory rename is attempted during normal startup.
- If a future identifier change is required, the release plan documents old identifier detection, a user-visible database migration prompt or backup/copy prompt, the fact that OS keyring credentials cannot be copied automatically, and rollback steps. OS keyring credentials may need user re-entry. Log paths change with the identifier namespace and must be called out in release notes and support handoff.
- If a release changes the identifier, manual verification must prove the old app data directory remains preserved until the user accepts the documented copy or backup path. Skipping native migration is acceptable only when the release notes and support handoff explicitly say database, logs, and credentials remain in the old namespace.
- Rollback after an identifier change must return users to the old identifier namespace or restore from the preserved backup; rollback guidance must not tell users to delete the old app data, log, or keyring namespace as a repair step.

### 6a. Rust Test cfg(test) And Production-Only Coverage Inventory

Rust unit tests may exercise pure contract helpers under `cfg(test)`, but they
do not run the full Tauri production startup graph. Keep this inventory current
when adding `#[cfg(test)]`, `#[cfg(not(test))]`, or release-only native code.

Current inventory:

| Surface                | Production-only path                                                                              | Existing coverage                                                                                                                                     | Manual release gap                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tauri runtime startup  | `run()`, plugin setup, database open, menu wiring, updater state registration                     | Unit tests cover startup copy, DB migration recovery text, shutdown drain decisions, and close gating helpers                                         | Packaged startup verification must prove the production app opens, logs, and keeps app data paths stable                                          |
| Panic and logging      | redacting panic hook and release log plugin under `cfg(not(test))` / `cfg(not(debug_assertions))` | Unit tests cover redaction helpers, release log retention constants, cleanup messages, and timezone policy strings                                    | Packaged crash/log checks must prove the installed app writes redacted release logs without a dev console                                         |
| Native updater install | updater plugin handle, signed artifact download/install, app restart                              | Unit tests cover stale pending state clearing, semantic version policy, install/download guards, progress monotonicity, and shared DB/sync busy guard | Packaged updater verification must prove signed artifacts install, failed installs leave retry-safe state, and restart opens the expected version |
| macOS titlebar/focus   | production window titlebar style and startup focus restore task                                   | Unit tests cover the platform titlebar predicate, delayed-focus decision helpers, and diagnostics-only failure copy                                   | macOS packaged verification must confirm the visible window, focus behavior, quarantine/translocation path, and permission prompts                |

Do not treat a `cargo test` pass as evidence for release signing, notarization,
Gatekeeper, OS keyring prompts, native file dialogs, production app restart, or
packaged updater install. Those remain manual release checks unless a focused
native smoke test exists for the exact production path.

### 6b. macOS Sandbox Entitlements And Access Policy

Current policy: Ultra RSS Reader does not expand macOS sandbox entitlements opportunistically. Any future change to file, network, or keychain access must be reviewed as a release-native contract change before shipping.

Confirm before a release that changes Tauri configuration, signing, keyring behavior, import/export, diagnostics, or local file access:

- The intended macOS sandbox mode and entitlements are documented in the release plan.
- Network access is limited to the app's RSS/provider, update, favicon, article media, and Web Preview behavior described by current product policy.
- Remote-content privacy checks record reader sanitized-body images, reader thumbnails, feed favicons, and Web Preview page loading as separate results.
- File access remains user-initiated or app-owned unless a reviewed feature explicitly needs broader paths.
- Native file dialogs apply the same extension, cancel, directory, and overwrite-confirmation policy across OPML import/export and database backup/restore flows.
- Log, backup, export, settings, and dev credential recovery surfaces follow the same filesystem contract: native path normalization at the boundary, no raw app-owned recovery paths exposed to the webview, and temporary-file-then-rename writes where the surface writes a recoverable artifact.
- Keychain access remains limited to provider credentials and does not create a new shared access group without migration and rollback notes.
- Diagnostics, support dumps, and logs do not require broad filesystem access to collect private data by default.
- Any new entitlement lists the user-visible feature, expected prompt or OS behavior, fallback behavior when denied, and manual verification evidence.

If a release changes import/export/backup dialogs, confirm and record:

- OPML import filters `.opml` and `.xml` and rejects unsupported extensions or directories before parsing.
- OPML export and database backup save dialogs auto-append only the missing expected extension.
- Existing-file replacement requires explicit overwrite confirmation before any write starts.
- Canceling a dialog leaves no file mutation, error toast, or stuck progress state.
- Database backup and restore evidence includes pre/post `integrity_check` behavior and the WAL checkpoint policy; migration evidence states that DDL runs transactionally and partial migration failure rolls back before automatic backup restore.
- Sleeping during updater download, OPML export, or database backup/restore
  either cancels cleanly, blocks restart/retry until cleanup is known, or resumes
  through a documented operation generation without accepting partial artifacts.
- Verification notes classify OPML export and database backup/restore
  sleep/resume, cancel, retry, and partial-artifact handling as `supported`,
  `guarded`, or `unsupported`.
- Permission denied, disk full, and OS sleep interruption are reported as distinct outcomes.

If a release adds tray or background resident behavior, confirm and record
against the contract in [feed-content-privacy.md](./feed-content-privacy.md#system-tray-and-background-resident-mode):

- Close-to-tray, full quit, updater restart, OS shutdown, and force quit have separate user-visible behavior, and dirty settings forms, pending imports/exports, in-flight backups, and sync writes can block close or restart with clear copy.
- Background sync, updater checks, file export, and database backup are either disabled while the window is hidden or explicitly documented as resident operations.
- Users can disable background activity and can quit the app completely; reopen from tray, quit, update restart, and relaunch after OS login if enabled were verified in a packaged build.

If a release adds or changes single-instance, second-launch, custom protocol, or deep-link behavior, confirm and record against the contracts in [feed-content-privacy.md](./feed-content-privacy.md#single-instance-and-second-launch-routing) and [Custom Protocol And Deep Link Routing](./feed-content-privacy.md#custom-protocol-and-deep-link-routing):

- Second launch with no route focuses or restores the existing main window without starting duplicate sync, updater, import/export, or backup work, and route delivery waits for startup readiness and applies only allowlisted actions after sync/update/dirty-state gates allow them.
- Hidden and minimized windows are shown and focused; focus failure is diagnostics-only and leaves sync/update/dirty state unchanged. Dirty settings, add-feed drafts, sync in-flight, update pending, pending imports/exports, and in-flight backups block or defer routed actions with clear copy, and update restart requests are not converted into custom-protocol actions.
- Custom protocol routes reject unknown versions, malformed links, userinfo URLs, oversized payloads, repeated parameters, private hosts, and local paths before mutation, and log only route class plus failure reason.

Evidence to save:

- Signed packaged app path and build version.
- Relevant entitlements output, for example `codesign -d --entitlements :- <app>`.
- Screenshot or log note for any macOS permission prompt.
- Result of adding, restarting, editing, and removing an account through the packaged app when keyring behavior changed.

### 7. Packaged App Icon and Badge Verification

Run the packaged app on the target OS. This is a visual OS integration check; do not change icon assets or icon design as part of this pass.

Confirm:

- On macOS, unread badge changes are reflected on the Dock icon and clear when unread badge display is disabled.
- On Windows, unread badge changes are reflected on the taskbar icon and clear when unread badge display is disabled.
- Runtime window icon replacement follows the selected light, dark, or system theme when the platform reports support for it.
- Runtime icon or badge failures do not block startup, account sync, article reading, or later badge/theme updates.

### 8. Log and Recovery Sanity Check

From the packaged build, use the in-app log-directory flow (`open_log_dir`).

Confirm:

- Release logs are written to disk.
- Release log timestamps use the packaged app's local timezone policy (`TimezoneStrategy::UseLocal`). When sharing logs across timezones, record the verifier's OS timezone and UTC offset together with the log.
- Do not convert local release log timestamps to UTC in support notes unless the converted value is labeled separately; keep the original local timestamp available for comparison with the user's app UI and OS event history.
- If a log excerpt crosses a DST boundary, record that boundary explicitly with the OS timezone and UTC offset observed on each side.
- Treat release log filenames as rotation labels only. Support notes must correlate incidents by the log line timestamp plus OS timezone context, not by inferring UTC or local display time from the filename.
- You can locate the logs needed for updater or sync troubleshooting.
- The log-directory action opens the native folder without showing a raw path in the webview.
- Any shared logs are redacted for credentials, tokens, cookies, and passwords.
- Any failure observed during this checklist leaves enough logs to debug it later.

### 9. Uninstall, Private Data Reset, and Support Artifact Retention

Verify this when a release changes installer/uninstaller behavior, private data reset, diagnostics export, support/debug copy, or app data paths.

Confirm and record:

- Uninstalling or deleting the app binary does not get described as deleting all private data unless app data, credentials, logs, support/debug logs, support dumps, and backups were checked separately.
- Reinstalling the same or newer version is allowed to reuse existing app data, preferences, logs, and OS keyring credentials; this must be described as retention, not as a clean install.
- Reinstalling the same or a newer version does not silently depend on stale support/debug logs or support dumps.
- Private data reset guidance covers the local database, `-wal` / `-shm` sidecars, OS keyring credentials, local-file credential mode (`credentials.json`, when enabled), preferences/local app state, release logs, stale support/debug logs, support dumps, and migration backups.
- Database backup/export copy says backups are private and not app-encrypted, and OPML export copy says subscription titles and URLs may be private even when secrets are excluded.
- App settings export/import is presented as a settings transfer, not as a backup or recovery path, per the [settings profile contract](./feed-content-privacy.md#app-settings-exportimport-contract). Confirm the build still has a schema version, a source app identifier, strict future-version import behavior, and the secret exclusion policy; the profile shows a counts-based conflict preview with confirmation and is plaintext JSON, so copy must not present it as a backup or imply an item-level conflict preview.
- Settings profile export copy in `src/locales/*/settings.json` says the file carries each account's server URL and username, and that it restores neither the article library nor sign-ins. Confirm both statements survive any release that touches settings profile copy; a contract test pins the substantive tokens, but reworded copy must keep the disclosure itself.
- Manual log deletion and support dump deletion are documented as separate cleanup steps after an incident is resolved.
- Support dumps are not generated before explicit user consent and a redaction preview; if the preview cannot be produced, generation fails closed.
- If any artifact cannot be removed because of OS permissions, file locks, or an unknown path, the user-facing result says the reset is incomplete.
- Support/debug copy does not automatically include hostname, local filesystem paths, OS username, account names, feed URLs, article URLs, server URLs, credentials, tokens, cookies, or a stable device identifier.
- If support needs environment context, ask for app version, OS family, CPU architecture, locale, and timezone offset as separate non-secret fields instead of adding a stable fingerprint to default debug copy.
- App action sequencing must stay telemetry-free. If a release adds action diagnostics, verify it is local-only, redacted, size-capped, and included in support copy only after consent and preview.

### 9a. Import/Export Cancellation Verification

Verify this when a release changes OPML import/export, database backup/restore, settings data portability, file dialogs, or long-running operation progress. The governing contract is [Import/Export Progress Cancellation](./feed-content-privacy.md#importexport-progress-cancellation).

Confirm and record:

- Cancel before choosing a file or destination closes without a confirmation prompt.
- Cancel after OPML import preview or running import asks for confirmation before canceling.
- Cancel after OPML export destination selection asks for confirmation before canceling a running write.
- Cancel during database backup/restore asks for confirmation before canceling any copy or restore step.
- The confirmation copy states whether cancellation leaves no changes, partial changes, or a partial artifact that may need manual cleanup.
- After a canceled export or backup, a retry does not silently reuse a stale partial artifact.
- After an interrupted OPML export, the `.opml` or `.xml` target is accepted as
  successful only when the operation reported a clean completion after
  temporary-file cleanup or atomic rename.
- After an interrupted database backup, the backup is accepted as successful only
  when the complete `.db` plus expected sidecar policy and post-copy
  `integrity_check` evidence were recorded.
- After an interrupted database restore, the restore is accepted as successful
  only when staging, rollback handling, WAL checkpoint policy, and post-restore
  `integrity_check` evidence were recorded before reopening the database.
- Retry after sleep/resume, app restart, permission denial, disk full, or cancel
  starts from a fresh destination or a documented cleanup/revalidation point; a
  leftover temporary file, partial backup set, or partial restore staging area is
  never enough to mark the run successful.
- After a canceled import, the UI reports whether no feeds changed or a partial mutation may need review.

## Hotfix Release Checklist

Use this checklist only for a patch that fixes a released regression and should avoid unrelated release scope. Normal feature releases should use the full checklist above.

1. Define the hotfix scope in one sentence: affected version, regression, user impact, and rollback option.
2. Confirm the patch branch contains only the fix, required tests, and release notes for that regression.
3. Run the repo quality gate required by the PR template. If time forces a narrower gate, record the skipped gate and the reason in the release notes or handoff.
4. Re-run focused tests for the changed surface and one packaged smoke for each affected OS.
5. If the regression affects installer, updater, notarization, keyring, file access, network access, or app startup, run the matching section from this manual checklist.
6. If the hotfix replaces a broken release artifact, preserve the old release URL, old artifact digest, replacement artifact digest, and user-facing rollback or upgrade guidance.
7. If the hotfix is abandoned, leave the existing release untouched and continue from [incident-runbook.md](./incident-runbook.md).

Hotfix record:

- affected release version
- fixed commit and tag
- changed files or packages
- focused tests run
- manual checks run or intentionally skipped
- artifact digest and signature/notarization evidence for replaced artifacts
- rollback or republish decision

## Record the Result

Write down:

- Release path: normal, hotfix, rollback/republish, or manual native smoke only.
- Platforms verified, app version observed, and the published artifact URL and
  digest for each platform.
- Artifact pairing evidence for updater checksum/signature sidecars when the
  platform uses them.
- Installed app identifier, signing/notarization or installer signature result,
  and first-launch result for each platform in scope.
- Live service, native keyring, updater, packaged startup, icon/badge, uninstall
  or data-reset, and permission-prompt results that were in scope.
- Long-running native operation classifications for updater download, OPML
  export, and database backup/restore when those surfaces were changed:
  `supported`, `guarded`, or `unsupported`, plus the partial-artifact evidence.
- Checks intentionally skipped, with the reason and owner for any follow-up.
- Supporting log or screenshot location, with OS timezone and UTC offset for
  shared release logs.

If something fails during this checklist, continue from [incident-runbook.md](./incident-runbook.md) instead of improvising ad-hoc recovery steps.
