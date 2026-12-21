# Local MCP

Local MCP is optional. The normal macOS and Windows installers can include the `urr-mcp` companion; the Microsoft Store/MSIX and default/Linux builds do not. The app must be running on the same computer. Remote HTTP and article tags are not supported.

## Connect an installed client

Select the account in **Settings → MCP**. Choose the access you want to grant.

- **Allow MCP clients on this device to read** lets a client list subscriptions, feed tags, and starred articles for a Local or FreshRSS account using data on this device, including unshared feed tags and assignments. It is off by default and requires no sync folder. It grants no writes or JSON intake.
- **Agent requests** is enabled per FreshRSS account in **Settings → Sync** and requires feed tag sync. It enables MCP reads, feed tag creation and assignment, and JSON intake through the sync folder. Starred article listing still requires **Allow MCP clients on this device to read**. Its MCP writes never remove assignments or move folders. While active, it uses the shared catalog even if both settings are on, unless the organize permission is enabled. Device-only feed tag changes are excluded.
- The organize permission is a separate account-level grant for organizing subscriptions and is off by default. Turning on the read permission or agent requests does not enable it, and it is not granted from earlier read or JSON intake grants. When enabled, it allows reading folders, subscriptions and feed tags, creating, renaming and deleting feed tags, creating and deleting empty FreshRSS folders, adding and removing feed tag assignments, and moving existing subscriptions to an existing folder. Its reads use the device-local catalog, including unshared changes, even when the read switch and agent requests are off. It does not allow deleting subscriptions or folders that still hold subscriptions, and it does not change JSON intake.

Keep URR running. Use **Copy connection settings** to configure your local client. The copied settings name the installed companion and select the account, for example:

```json
{
  "mcpServers": {
    "urr": {
      "command": "/Applications/Ultra RSS Reader.app/Contents/MacOS/urr-mcp",
      "args": ["--account", "example-account-id"]
    }
  }
}
```

On Windows, use the absolute path to `urr-mcp.exe` alongside the installed URR executable, escaping backslashes in JSON. Use the fixed companion filename rather than a versioned build path. No token or password belongs in the client settings. Authorize the OS credential store if it prompts.

- `pairing_unavailable` means the companion could not read or validate the pairing. Keep URR running, allow the companion to access the OS credential store (Keychain on macOS), and retry.
- `connection_denied` means the local connection or pairing handshake was refused. Reconnect with the current settings copied from URR.
- `app_not_running` means the pairing entry or the app endpoint could not be found. Start URR and check that the intended account has local MCP access.
- `access_denied` means the app refused the requested account access. Check the account selection and its grants in **Settings → MCP**.

These settings persist across restarts and apply to any tool running under your OS user. Turning off **Allow MCP clients on this device to read** leaves active agent requests available. Pausing sync or turning off **Agent requests** stops agent-request writes and JSON intake. If the separate read permission remains on, MCP reads switch to local data and can now include unshared changes. To revoke all access, turn off the read permission, agent requests, and the organize permission.

Copy settings for each account separately. Clients with no arguments work only when exactly one account is readable through any of these three: **Allow MCP clients on this device to read**, **Agent requests**, or **Allow MCP clients to organize subscriptions**.

## Tools and confirmation

- `urr_list_subscriptions` and `urr_list_labels` return up to 50 records and a cursor. They include opaque subscription, folder and feed tag IDs, display and folder names, and feed tag assignments. `urr_list_starred` returns up to 50 starred articles and a cursor with each article ID, title, subscription name, publication time, and read state; bodies and feed URLs are not returned. Listing requires **Allow MCP clients on this device to read**. Names and titles are untrusted metadata.
- `urr_create_label` creates a feed tag. It will not merge an existing name. On a conflict, list feed tags and select the existing feed tag instead.
- `urr_add_label_assignments` adds one existing feed tag to up to 32 subscriptions. Existing assignments are unchanged. Unknown IDs or conflicts block the whole request. The feed tag tools above do not remove, rename, delete, or move anything. The organize permission (see Connect an installed client) adds `urr_list_folders`, `urr_create_folder` (FreshRSS accounts only; will not merge an existing folder name), `urr_delete_folder` (FreshRSS accounts only; the preview shows how many subscriptions the folder holds, and a folder that still holds any cannot be deleted; a FreshRSS article label of the same name is never deleted, and the delete is refused if one exists; apply deletes the folder label on the FreshRSS server with `disable-tag` and then the folder on this device), `urr_rename_label` (assignments are kept; a name already used by another feed tag, ignoring case, is refused), `urr_delete_label` (the preview shows how many subscriptions carry the feed tag; deleting removes the feed tag and its assignments), `urr_remove_label_assignments`, `urr_set_subscription_labels` (replaces all feed tags on one subscription; an empty list removes them; accepts up to 32 `label_ids` and at most 32 assignment changes, so to clear more, use `urr_remove_label_assignments` in chunks), `urr_move_subscription_to_folder` and `urr_move_subscriptions_to_folder` (moves up to 32 subscriptions to one folder; unknown IDs or conflicts block the whole request). A folder move requires `folder_id` of an existing named folder from `urr_list_folders` or `urr_create_folder`; there is no unfiled or no-folder target. None of these deletes subscriptions, and none deletes a folder that holds subscriptions.

The write tools preview by default. For example, pass the feed tag name with a fresh UUID in `change.request_id`. The MCP client is responsible for asking the user to confirm; URR authorizes the session, not each action. After the user confirms, repeat the same name with `change.mode: "apply"` and a different `change.request_id`. Set `change.preview_id` to the `preview_id` returned by the preview. The assignment tool uses `label_id` and `subscription_ids` with the same `change` object.

Typical calls, with the same preview-then-apply pattern for each write:

- Check feed tag assignments: `urr_list_subscriptions` (each item's `label_ids`, `folder`, and `folder_id`), and `urr_list_labels` to map feed tag IDs to names. Pass the returned `next_cursor` as `after` to read further pages.
- Organize: `urr_list_folders` (or `urr_create_folder` on FreshRSS) for the destination `id`, then `urr_move_subscription_to_folder` or `urr_move_subscriptions_to_folder` with `folder_id`. Preview first, then apply after confirmation.
- Feed tags on a subscription: `urr_add_label_assignments` for adding, `urr_remove_label_assignments` for removing, or `urr_set_subscription_labels` to replace the full set. Each takes the same `change` object.

A preview lives in memory for at most five minutes and belongs to the current grant. Apply rechecks authorization and the entire planned change. Local changes are atomic: if the plan changed, start a fresh preview; no partial local update is committed. A FreshRSS folder delete rereads the server's subscription list and labels just before the request, and refuses unless the server also holds no subscription in the folder or the folder is already absent from the server; any unreadable or unexpected server state refuses the delete. As with moves, a change on the server between that read and the request is not detected. If the request succeeds but the local commit fails, retry the same apply ID, preview ID and arguments: the retry sees the folder label gone on the server, skips the request and removes the folder locally. A FreshRSS folder move is not covered by that transaction. Its remote checks are nonconditional reads and the move POST has no precondition, so a remote change between them is not detected. The POST can succeed before the local commit, leaving this device on the old folder and returning an error. Retry the same apply ID, preview ID and arguments: the pending record makes the retry skip the POST when the subscription is already in the destination folder, then commit locally. If the remote is in neither folder, the retry is refused and must be previewed again. If a connection is lost after an apply may have committed, retry the same apply ID, preview ID and arguments against the same approved account. A committed request returns the previous result without applying again; reusing its ID for different arguments is rejected. If there is no committed receipt and the preview is no longer available, preview the change again before applying, except that an exceptional pending folder move can resume after restart with the same apply ID, preview ID and arguments even if the preview is gone. After disabling or replacing the inbox, its old request IDs remain unusable. Successful apply means committed on this device, with changes recorded for ordinary feed tag sync, not yet confirmed on other devices.

Changes made with the organize permission preview first and apply only after the user confirms in the MCP client. Folder moves for FreshRSS accounts go through the existing FreshRSS API after validating the existing server destination folder and the current source folder. Feed tag changes follow the existing local and feed tag sync paths.

## Trust boundary

The app is the only SQLite writer. It uses the same feed tag plan, record and commit logic as JSON intake. The JSON inbox and local MCP have separate request ID namespaces; JSON files and results are unchanged. A revoked grant cannot initiate another commit. The organize permission is stored separately from the other grants. Changing an account's kind, server URL, or username revokes it and removes its replay records. An update committed before revocation stays committed, but revocation stops the reply worker before reporting access off. Data already received by a client cannot be withdrawn.

Unix sockets use private directories and peer UID checks. Windows pipes reject remote clients and allow only the current token's user SID. Local OS authorization is not isolation from arbitrary programs running as the same user or an administrator. No raw feed URLs, credential values, file paths, or article text are returned. Diagnostics contain result codes, not payloads or credentials. The read endpoint limits the response but still builds the selected catalog before paging; one database operation is allowed in flight, including a timed-out one that is still finishing.

## Build and verify without releasing

Choose a profile before launching. The retired local MCP preview database (schema v40) cannot be upgraded. If you used that preview, use a fresh profile or restore a backup from schema v39 or earlier. Older branches cannot open a database upgraded beyond their supported schema. Use an isolated profile if you need to switch back.

Stop any running dev instance, then run `mise run app:dev:local-mcp`. This rebuilds the debug companion and starts the app with `local-mcp-preview` and `DEV_CREDENTIALS=1`, using the same database and dev feed credentials as `mise run app:dev`. The standard `app:dev` task enables only the WebView debug bridge and cannot serve local MCP requests.

On macOS this debug-only setup stores its MCP pairing in the app profile's owner-only `mcp-preview-pairing/pairing.json`, separately from feed credentials and Keychain. Grant access as usual, copy the connection settings again, and restart the client. The copied preview config passes the profile directory with `--dev-pairing-dir`, so the standalone client needs no dev environment variables. The config contains the directory path and account ID. The app generates the pairing when it starts serving and revokes it when the last grant is turned off. Normal preview launches without dev credentials, direct builds, and Windows/Linux retain the OS pairing behavior. Release companions reject the debug-only argument.

For an **isolated test database**, copy `src-tauri/tauri.dev.conf.json` to `tmp/mcp-preview.json` and set its identifier to an unused value such as `com.ultra-rss-reader.mcp-test`. Build the debug companion with `cargo build --manifest-path src-tauri/Cargo.toml --locked --features local-mcp-preview --bin urr-mcp`. Start it with `DEV_CREDENTIALS=1 pnpm exec tauri dev --config tmp/mcp-preview.json --features local-mcp-preview`. The identifier gives the app an isolated database and macOS debug pairing. Use a test account and copy its connection settings from that instance.

To test the actual macOS Keychain integration, build the same preview companion and launch the same preview config with both dev credential variables unset. For example, run `env -u DEV_CREDENTIALS -u ULTRA_RSS_DEV_CREDENTIALS pnpm exec tauri dev --config tmp/mcp-preview.json --features local-mcp-preview`. Copy the connection settings again. They omit the debug pairing argument, so the client uses the preview OS pairing entry and macOS may ask for permission. Use an isolated profile and test account for this check.

The macOS and Windows direct release lanes pass both Cargo feature names explicitly. Tauri copies the declared Cargo binary into the packages; do not add the same binary to `externalBin`, which duplicates it in WiX. The feature is not enabled for MSIX. See [Tauri's binary selection](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-cli/src/interface/rust.rs#L941-L964), [macOS bundling](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle/macos/app.rs#L100-L132) and [Windows signing](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle.rs#L351-L366).

Before distributing, verify a signed macOS app/DMG (nested executable and Gatekeeper) and the Windows NSIS/MSI installers and Authenticode, where configured, separately from updater signatures. On both platforms install in a disposable profile, check that the path above survives update, connect an actual local client, and exercise read, preview, apply and replay. The Store package must not contain `urr-mcp.exe`. CI checks the build configuration, protocol, and replay behavior; it does not replace verification of signed installed artifacts.
