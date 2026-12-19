# Local MCP

Local MCP is optional. The normal macOS and Windows installers can include the `urr-mcp` companion; the Microsoft Store/MSIX and default/Linux builds do not. The app must be running on the same computer. Remote HTTP, Local accounts, and article tags are not supported.

## Connect an installed client

In **Settings → Labels**, select a FreshRSS account and enable label sync. In **Settings → MCP**, choose the same account, enable agent label requests, then grant MCP read access. Agent requests also enable the JSON inbox; MCP permission is separate. Keep URR running and copy the displayed JSON into a trusted local MCP client, such as Claude Desktop. It contains the installed companion path, for example:

```json
{
  "mcpServers": {
    "urr": {
      "command": "/Applications/Ultra RSS Reader.app/Contents/MacOS/urr-mcp",
      "args": []
    }
  }
}
```

On Windows, use the absolute path to `urr-mcp.exe` alongside the installed URR executable, escaping backslashes in JSON. Use the fixed companion filename rather than a versioned build path. No token, password, or account ID belongs in the client settings. Authorize the OS credential store if it prompts.

Read approval applies to local tools running under the same OS user. It survives both URR and client restarts. Turn off read access to revoke it. Changing the sync folder, stopping label requests, pausing sync, changing the FreshRSS server or user name, and removing the account also retire the grant. Changing the selected account does not retarget it. With URR closed, the companion returns `app_not_running` without launching the app or queuing work.

## Tools and confirmation

- `urr_list_subscriptions` and `urr_list_labels` return up to 50 records and a cursor. They include opaque subscription and label IDs, display and folder names, and label assignments. Names are untrusted metadata.
- `urr_create_label` creates a label. It will not merge an existing name. On a conflict, list labels and select the existing label instead.
- `urr_add_label_assignments` adds one existing label to up to 32 subscriptions. Existing assignments are unchanged. Unknown IDs or conflicts block the whole request. Removing, renaming, deleting, and folder changes are not exposed.

Enable **creating and assigning labels** separately if needed. The first client whose write request is accepted becomes the writer for that session. Other local clients retain read access. Write approval expires when URR closes. To resume writing after the session ends, enable write access and restart the client you use for writes. To switch writers, turn write access off and on and send the first write request from the new client. Restart that client first if it already tried to write in the previous session. Existing read grants do not allow writes. The write tools preview by default. For example, pass the label name with a fresh UUID in `change.request_id`. The MCP client is responsible for asking the user to confirm; URR authorizes the session, not each action. After the user confirms, repeat the same name with `change.mode: "apply"` and a different `change.request_id`. Set `change.preview_id` to the `preview_id` returned by the preview. The assignment tool uses `label_id` and `subscription_ids` with the same `change` object.

A preview lives in memory for at most five minutes and belongs to the current grant. Apply rechecks authorization and the entire planned change. If the plan changed, start a fresh preview; no partial update is applied. If a connection is lost after an apply may have committed, retry the same apply ID, preview ID and arguments against the same approved account. A committed request returns the previous result without applying again; reusing its ID for different arguments is rejected. If there is no committed receipt and the preview is no longer available, preview the change again before applying. After disabling or replacing the inbox, its old request IDs remain unusable. Successful apply means committed on this device, with changes recorded for ordinary label sync, not yet confirmed on other devices.

## Trust boundary

The app is the only SQLite writer. It uses the same label plan, record and commit logic as JSON intake. The JSON inbox and local MCP have separate request ID namespaces; JSON files and results are unchanged. A revoked grant cannot initiate another commit. An update committed before revocation stays committed, but revocation stops the reply worker before reporting access off. Data already received by a client cannot be withdrawn.

Unix sockets use private directories and peer UID checks. Windows pipes reject remote clients and allow only the current token's user SID. Local OS authorization is not isolation from arbitrary programs running as the same user or an administrator. No raw feed URLs, credential values, file paths, or article text are returned. Diagnostics contain result codes, not payloads or credentials. The read endpoint limits the response but still builds the shared catalog before paging; one database operation is allowed in flight, including a timed-out one that is still finishing.

## Build and verify without releasing

For a **synthetic** FreshRSS profile, copy `src-tauri/tauri.dev.conf.json` and set its identifier to `com.ultra-rss-reader.mcp-preview`. Use `pnpm exec tauri dev --config /absolute/path/to/mcp-preview.json --features local-mcp-preview` and build the debug companion with `cargo build --manifest-path src-tauri/Cargo.toml --features local-mcp-preview --bin urr-mcp`. Preview and direct installers use different OS pairing entries. Do not use production credentials, and do not enable the unrelated debug WebView MCP bridge.

The macOS and Windows direct release lanes pass both Cargo feature names explicitly. Tauri copies the declared Cargo binary into the packages; do not add the same binary to `externalBin`, which duplicates it in WiX. The feature is not enabled for MSIX. See [Tauri's binary selection](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-cli/src/interface/rust.rs#L941-L964), [macOS bundling](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle/macos/app.rs#L100-L132) and [Windows signing](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle.rs#L351-L366).

Before distributing, verify a signed macOS app/DMG (nested executable and Gatekeeper) and the Windows NSIS/MSI installers and Authenticode, where configured, separately from updater signatures. On both platforms install in a disposable profile, check that the path above survives update, connect an actual local client, and exercise read, preview, apply and replay. The Store package must not contain `urr-mcp.exe`. CI checks the build configuration, protocol, and replay behavior; it does not replace verification of signed installed artifacts.
