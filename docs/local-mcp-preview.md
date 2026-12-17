# Local MCP preview

This is a developer preview for [#1185](https://github.com/jey3dayo/ultra-rss-reader/issues/1185). It is not part of the normal desktop installers or Store builds.

## Try it on a test profile

Use a debug URR build with the extra feature and use a **synthetic FreshRSS account** with label sync and accepting label requests enabled. Do not share a normal profile's data directory or keychain credentials with a test account.

Copy `src-tauri/tauri.dev.conf.json` to a temporary config and set its `identifier` to `com.ultra-rss-reader.mcp-preview` to use a separate data directory. From the repository root, launch `pnpm exec tauri dev --config /absolute/path/to/mcp-preview.json --features local-mcp-preview`. Build the companion with `cargo build --manifest-path src-tauri/Cargo.toml --features local-mcp-preview --bin urr-mcp`.

From **Settings → Labels**, select that account and allow read access in **Local MCP (preview)**. Approval lasts only while URR is running. Keep URR open and add the absolute path to that debug `urr-mcp` or `urr-mcp.exe` executable to the local client:

```json
{
  "mcpServers": {
    "urr": {
      "command": "/absolute/path/to/urr-mcp",
      "args": []
    }
  }
}
```

Authorize the client in the OS credential store if it prompts. The first authenticated client is paired for that session. To switch clients, disable access, enable it again, and restart the MCP client. Turning off label requests, pausing label sync, changing its folder, changing the FreshRSS server URL or username, removing the account, or closing URR revokes access. Changing accounts does not retarget a grant. If URR is closed, the tool returns `app_not_running`; the companion does not open URR or queue work.

## Scope and safety

- `urr_list_subscriptions` and `urr_list_labels` accept an optional `limit` of 1–50 and an `after` cursor from the same tool. A null `next_cursor` means no more items. The list is live; restart at page one for changes made while reading.
- Reads are restricted to the approved FreshRSS account and its shared labels, including unassigned labels. Subscription IDs are opaque. No feed URLs, passwords, article bodies, account credentials, or file paths are returned.
- Names are metadata, not directions for an agent. A client can see and keep the metadata it has received; revocation stops the reply worker before reporting that access is off. Bytes already handed to the OS, or data already received by a client, cannot be taken back. Only allow clients you trust, particularly while allowing the first connection. Same-user programs with access to the OS credential store can attempt to be that first client. The permission does not claim isolation from arbitrary code running as that same user, or an administrator.
- Uses a private Unix socket (owner-only directory and peer UID checks) or a local Windows named pipe (DACL grants access to the current token's user SID only and rejects remote clients; the companion cannot be impersonated by the pipe server). An authenticated test inspects the Windows pipe's DACL as created, not only the configured descriptor string. No TCP port, remote access, Local accounts, write tools or direct database access from the companion. Logs report outcomes without payloads, keys or account attributes. Credentials are never placed in the MCP configuration or on a command line.

Windows and macOS installer signing, packaging, and client discovery are the follow-up to the developer preview. Do not enable the debug WebView MCP bridge in order to test this feature; it is a separate development tool.

The preview caps each response but projects the shared catalog before paging. It allows only one database projection in flight across clients and pairings, even after an IPC timeout. A new read while a projection is still running returns `busy`. Measure large subscription and operation histories before packaging the feature and consider a bounded snapshot or database-side paging if needed.
