# Folder sync and data migration

## Where to find it

Settings → Sync and data is the single entry point for backups, sync, and folder-based file operations. All of these live there, and account detail screens only link to it:

- **Device sync**: FreshRSS feed tag sync shows the target account and status. Open the folder details for the full path and folder controls. Select the same private folder for the same FreshRSS account on each device.
- **Local account sync**: when a local account exists, use its own folder and open the details for manual operation file import and export.
- **Backup**: save the current article database for recovery.
- **Data migration**: export the migration files together or open the individual JSON and OPML controls to read or write one format.
- **Maintenance**: expand the details for credential storage, database optimization, and the log directory.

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

## Backup and data migration

All entries here are manual operations and are available only from Settings → Sync and data. Folder sync never changes your subscriptions automatically.

| Entry | Use |
| --- | --- |
| Database backup | Save the current database while the app is running. Restore it outside the app after quitting. |
| Export migration files together | Choose one account and a private destination. The app creates a dated folder with an app-wide settings profile and the selected account’s OPML and feed tag JSON. |
| Settings profile (JSON) | Move settings, account information, article tag names and colors, and mute keywords. For the article library and reading state, use a database backup. |
| Subscription list (OPML) | Export or import subscriptions only. Use this for one-off manual subscription migration. Feed tags are not included. |
| Feed tags (JSON) | Move feed tags and assignments across accounts, including feed tags without subscriptions. A subscription that does not exist locally is never created. |

- OPML is for manual subscription list migration. Folder sync does not add, remove, or move subscriptions; use OPML export/import or add feeds in the app.
- When moving to a new device with the same FreshRSS account, import the profile, sign in and sync subscriptions, then preview and import the feed tag JSON if needed. When moving to a different FreshRSS server, use that server’s OPML import to create the subscriptions before syncing them to the reader.
- A migration export leaves the three files ready for their individual importers. Use a private destination because profiles and OPML can contain server addresses, usernames, and feed URLs, including credentials embedded in URLs.
- An interruption can leave a hidden `.urr-*.partial` directory containing private export data in the selected destination. Use a completed dated export folder when transferring files.
- Feed tags (JSON) is separate from folder sync and is a one-time manual transfer. Tag names are stored as readable text and hashes allow matching known URLs or accounts; keep the file private.

## Agent intake and local MCP

- Agent requests (JSON intake) have been removed. Existing files under `agents/` in a sync folder are not processed or deleted by this version; an older version on another device may still process them.
- Local MCP is configured in Settings → MCP and uses only explicit read or organize permissions. Enabling one permission does not grant the other. See [Local MCP](./local-mcp-preview.md) and [Agent intake removal](./feed-tag-agent-inbox.md) for details.
