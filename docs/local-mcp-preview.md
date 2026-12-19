# Local MCP

Local MCP is optional. The normal macOS and Windows installers can include the `urr-mcp` companion; the Microsoft Store/MSIX and default/Linux builds do not. The app must be running on the same computer. Remote HTTP and article tags are not supported.

## Connect an installed client

Select the account in **Settings → MCP**. Choose the access you want to grant.

- **Allow MCP clients on this device to read** lets a client list subscriptions and labels for a Local or FreshRSS account using data on this device, including unshared labels and assignments. It is off by default and requires no sync folder. It grants no writes or JSON intake.
- **Agent requests** requires a FreshRSS account with label sync configured in **Settings → Feed tags**. It enables MCP reads, label creation and assignment, and JSON intake through the sync folder. While active, it uses the shared catalog even if both settings are on. Device-only label changes are excluded.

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

Both settings persist across restarts and apply to any tool running under your OS user. Turning off **Allow MCP clients on this device to read** leaves active agent requests available. Pausing sync or turning off **Agent requests** stops writes and JSON intake. If the separate read permission remains on, MCP reads switch to local data and can now include unshared changes. To revoke all access, turn off both settings.

Copy settings for each account separately. Clients with no arguments work only when exactly one account allows MCP reads through either setting.

## Tools and confirmation

- `urr_list_subscriptions` and `urr_list_labels` return up to 50 records and a cursor. They include opaque subscription and label IDs, display and folder names, and label assignments. Names are untrusted metadata.
- `urr_create_label` creates a label. It will not merge an existing name. On a conflict, list labels and select the existing label instead.
- `urr_add_label_assignments` adds one existing label to up to 32 subscriptions. Existing assignments are unchanged. Unknown IDs or conflicts block the whole request. Removing, renaming, deleting, and folder changes are not exposed.

The write tools preview by default. For example, pass the label name with a fresh UUID in `change.request_id`. The MCP client is responsible for asking the user to confirm; URR authorizes the session, not each action. After the user confirms, repeat the same name with `change.mode: "apply"` and a different `change.request_id`. Set `change.preview_id` to the `preview_id` returned by the preview. The assignment tool uses `label_id` and `subscription_ids` with the same `change` object.

A preview lives in memory for at most five minutes and belongs to the current grant. Apply rechecks authorization and the entire planned change. If the plan changed, start a fresh preview; no partial update is applied. If a connection is lost after an apply may have committed, retry the same apply ID, preview ID and arguments against the same approved account. A committed request returns the previous result without applying again; reusing its ID for different arguments is rejected. If there is no committed receipt and the preview is no longer available, preview the change again before applying. After disabling or replacing the inbox, its old request IDs remain unusable. Successful apply means committed on this device, with changes recorded for ordinary label sync, not yet confirmed on other devices.

## Trust boundary

The app is the only SQLite writer. It uses the same label plan, record and commit logic as JSON intake. The JSON inbox and local MCP have separate request ID namespaces; JSON files and results are unchanged. A revoked grant cannot initiate another commit. An update committed before revocation stays committed, but revocation stops the reply worker before reporting access off. Data already received by a client cannot be withdrawn.

Unix sockets use private directories and peer UID checks. Windows pipes reject remote clients and allow only the current token's user SID. Local OS authorization is not isolation from arbitrary programs running as the same user or an administrator. No raw feed URLs, credential values, file paths, or article text are returned. Diagnostics contain result codes, not payloads or credentials. The read endpoint limits the response but still builds the selected catalog before paging; one database operation is allowed in flight, including a timed-out one that is still finishing.

## Build and verify without releasing

Choose a profile before launching. The retired local MCP preview database (schema v40) cannot be upgraded. If you used that preview, use a fresh profile or restore a backup from schema v39 or earlier. Older branches cannot open a database upgraded beyond their supported schema. Use an isolated profile if you need to switch back.

Stop any running dev instance, then run `mise run app:dev:local-mcp`. This rebuilds the debug companion and starts the app with `local-mcp-preview` using the same database and dev file credentials as `mise run app:dev`. Use a test account. Follow the setup above and copy the client settings from the dev app to use its debug companion and preview pairing. Restart the client after switching builds. The standard `app:dev` task enables only the WebView debug bridge and cannot serve local MCP requests.

For an **isolated test database**, skip the shared-profile task. Copy `src-tauri/tauri.dev.conf.json` to `tmp/mcp-preview.json` and set its identifier to an unused value such as `com.ultra-rss-reader.mcp-test`. Build the debug companion with `cargo build --manifest-path src-tauri/Cargo.toml --locked --features local-mcp-preview --bin urr-mcp`. Set `DEV_CREDENTIALS=1` for the launch and run `pnpm exec tauri dev --config tmp/mcp-preview.json --features local-mcp-preview`. Changing the identifier isolates the app database but still uses the same preview pairing service. Preview and direct installers use different OS pairing entries. Do not use production credentials, and do not enable the unrelated debug WebView MCP bridge.

The macOS and Windows direct release lanes pass both Cargo feature names explicitly. Tauri copies the declared Cargo binary into the packages; do not add the same binary to `externalBin`, which duplicates it in WiX. The feature is not enabled for MSIX. See [Tauri's binary selection](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-cli/src/interface/rust.rs#L941-L964), [macOS bundling](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle/macos/app.rs#L100-L132) and [Windows signing](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle.rs#L351-L366).

Before distributing, verify a signed macOS app/DMG (nested executable and Gatekeeper) and the Windows NSIS/MSI installers and Authenticode, where configured, separately from updater signatures. On both platforms install in a disposable profile, check that the path above survives update, connect an actual local client, and exercise read, preview, apply and replay. The Store package must not contain `urr-mcp.exe`. CI checks the build configuration, protocol, and replay behavior; it does not replace verification of signed installed artifacts.
