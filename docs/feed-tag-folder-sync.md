# Folder sync and data migration

## Where to find it

Settings → Sync and data is the single entry point for backups, sync, and folder-based file operations. All of these live there, and account detail screens only link to it:

- **Folder sync**: target account, feed tag sync folder, and status, with **Synced data: Feed tags** under it. Choose a private sync folder for feed tag sync. Select the same folder for the same FreshRSS account on each device. This does not change your FreshRSS subscriptions, categories, or server data.
- **Local account sync**: a separate folder for local accounts, plus operation file import and export. Do not reuse the feed tag sync folder.
- **Backup and transfer**: database backup, settings profile (JSON), subscription list (OPML), and feed tags (JSON).
- **Other**: credential storage, database optimization, and logs (including opening the log directory).

Consolidating these operations into this screen does not change storage formats or sync processing. Folder layouts, operation file formats, backup files, and JSON/OPML formats remain as described below and in their owning contracts.

## Folder sync

- Feed tags are one of the data types synchronized by folder sync, not part of settings profile sync. Feed tags already present on different devices are combined. If two feed tags have the same name, the app retains both sets of assignments and asks you to confirm a merge.
- Sync runs automatically when the app starts, after waking from sleep, when a regular sync completes, when subscriptions refresh, and when feed tags are edited (including via MCP). You can also run it manually with Sync feed tags now.
- Pausing sync stops this app's access to the folder. When resuming, choose which edits made during the pause to share. Initially none are selected. A new feed tag must be selected before its assignments can be shared. A sync provider may continue copying files it already holds.
- Change folder after moving the shared folder, or choose a new empty one on each device. Sync all devices first. Changing folders keeps the device ID, queue and pause status. The app republishes every shared operation stored on this device, including other devices’ edits, deletions and merges, under its original device ID and sequence. While enabled, it also carries over valid operations not yet seen in the old folder. A paused device does not read the old folder. Private and paused edits are never copied. If the server or username changed, disconnect first.
- Disconnect removes this device’s sync ID, local sync log and queue, not feed tags or files. Reconnecting starts a new identity and shares all current feed tags, including any changes previously kept private.
- If a backup or copied database encounters an unknown operation under its own device ID or a different payload at the same sequence, it rejoins with a fresh device ID and sends a shared snapshot. Missing files alone do not trigger a reset.
- Files live under `urr-feed-tags-v1/<account digest>/ops/<device UUID>/<sequence>.json`. The account digest is derived from the FreshRSS server and user, and the subscription digest is derived from the provider's opaque subscription ID. Digests are not encryption; do not share this folder. Do not edit, delete, move, or rename operation files while in use. A file being absent is not a deletion. On a successful scan, the app restores missing shared operations under their original IDs without overwriting existing files.
- Only eight-digit operation names ending in .json are read. Sync conflict copies are ignored. If iCloud has offloaded an operation, download the folder to the device and retry. The app waits instead of publishing into an incomplete folder.
- A scan stops above 65,536 operations and device directories or 64 MiB of JSON across all devices. Changing folders does not compact history. Keep the old folder intact and export a backup on every device before starting a separate sync group by disconnecting and reconnecting to a new empty folder. Compare feed tags first: disconnecting discards deletion history and reconnecting shares private edits.
- Pick a writable folder on a filesystem that supports hard links for atomic no-overwrite writes, like the existing Local sync folder. The app displays a local warning if sync files cannot be read or written; FreshRSS sync can continue.
- Feed tags are not article tags. Article text, URLs, usernames and credentials are not read from or written into the operation files. Names you choose are stored as typed, so avoid putting secrets in feed tag names.

## Local account sync

- Local account sync keeps subscriptions of local accounts in a sync folder. It is independent of FreshRSS folder sync and feed tag sync, and uses its own folder.
- Choose the folder and run operation file import/export for local accounts from this section. The folder layout and operation file handling are unchanged.
- Use it only for local accounts; do not point it at a feed tag sync folder.

## Backup and transfer

All entries here are manual operations and are available only from Settings → Sync and data. Folder sync never changes your subscriptions automatically.

| Entry | Use |
| --- | --- |
| Database backup | Save the current database while the app is running. Restore it outside the app after quitting. |
| Settings profile (JSON) | Move settings, account info, article tags, and mute keywords. Contains no articles or credentials, and is not a backup of the article library. |
| Subscription list (OPML) | Export or import subscriptions only. Use this for one-off manual subscription migration. Feed tags are not included. |
| Feed tags (JSON) | Move feed tags and assignments across accounts, including feed tags without subscriptions. A subscription that does not exist locally is never created. |

- OPML is for manual subscription list migration. Folder sync does not add, remove, or move subscriptions; use OPML export/import or add feeds in the app.
- Feed tags (JSON) is separate from folder sync and is a one-time manual transfer. Tag names are stored as readable text and hashes allow matching known URLs or accounts; keep the file private.

## Agent intake and local MCP

- Agent requests (JSON intake) have been removed. Existing files under `agents/` in a sync folder are not processed or deleted by this version; an older version on another device may still process them.
- Local MCP is configured in Settings → MCP and uses only explicit read or organize permissions. Enabling one permission does not grant the other. See [Local MCP](./local-mcp-preview.md) and [Agent intake removal](./feed-tag-agent-inbox.md) for details.
