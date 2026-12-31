# Privacy Policy — Ultra RSS Reader

Last updated: 2026-12-26

Ultra RSS Reader is a local-first desktop RSS reader. This policy describes what data the app handles and where it goes.

## Data stored on your device

- Articles, feeds, and reading state (read/starred status, search index) are stored in a local SQLite database on your machine. They are never uploaded to us.
- Account credentials for RSS sync services (such as a FreshRSS server you configure) are stored in your OS keyring (macOS Keychain / Windows Credential Manager) by default. Optional Cloudflare Access Service Token credentials for FreshRSS are stored in the same place, separately from SQLite, and are sent only to the account's configured HTTPS origin. When Access is enabled, redirects to another origin are rejected. If you opt in to the "Local file" credential storage setting, these credentials are instead stored unencrypted in a `credentials.json` file in the app data folder on your device (readable only by your user on Unix-like systems), and the OS keyring is not used for those account credentials.
- If you configure Raindrop.io, your personal token is stored separately in the OS keyring, even when you select “Local file” for account credentials. Ultra RSS Reader does not sync or export this token. On Windows, credentials may roam between devices according to OS policy. Choosing **Save to Raindrop** sends the full article URL (including any query or fragment) to Raindrop.io over HTTPS, using your token for authentication. Removing the token from the app does not revoke it on Raindrop.io or delete your bookmarks.
- Preferences (theme, layout, shortcuts) are stored locally.
- If you enable the "Local sync folder" setting, account data is exported to the local folder you choose, and can be imported back from it. The app does not upload these files.
- If you separately enable subscription label sync for a FreshRSS account, the folder you choose receives unencrypted label names, label identifiers, assignment changes, and digests that match your account and subscriptions. They contain no credentials, article content, account username or raw feed URLs. If you choose a folder managed by a cloud sync service, that service may copy the files; use a private folder. Pausing subscription label sync stops folder access.
- Earlier versions supported agent label intake through the same sync folder. That feature has been removed. Existing inbox, results, and catalog files left in the folder are not processed or deleted by this version, and an older version on another device may still process old requests in that folder. Former MCP request IDs remain recorded to prevent replay.
- On builds with local MCP, **Allow MCP clients on this device to read** lets tools running under your OS user read subscription display names, folders, labels, assignments and opaque identifiers, starred article metadata, and mute keywords on this device for the selected Local or FreshRSS account. This permission is off by default. It includes labels and assignments kept only on this device. It does not authorize changes or create shared files.
- On macOS, a debug MCP preview launched in dev credential mode stores its separate local pairing in an unencrypted owner-only file in its app data profile. The copied client settings contain the profile directory path. This mode leaves the OS pairing entry untouched and is unavailable in release builds.
- On builds with local MCP, a separate per-account permission for organizing subscriptions is off by default. When enabled, tools running under your OS user can read folders, subscription names, and labels for that account; create, rename, or delete labels and change label assignments; create, rename, or delete folders and move subscriptions to existing folders; rename subscriptions and unsubscribe; and create, update, or delete mute keywords. Unsubscribing also deletes the saved articles and stars for that subscription, and mute keyword changes apply to this device as a whole. For FreshRSS accounts, folder creation, renaming, and deletion, folder moves, subscription renames, and unsubscribing are also sent to the server you configured through its existing API. Label changes stay on this device or follow the label sync described above. Creating labels and adding assignments also require this permission. Changing the account's kind, server URL, or username revokes it.
- Former agent label intake does not grant local MCP access in this version. Accounts that only had intake enabled show a migration hint and must explicitly grant read or organize permission. These settings persist across restarts. Turn off the read permission and the organizing permission to revoke all access for the account.

## Subscription label JSON exports

A manual export saves label names (including unused labels), UUIDs and assignments in a file you choose. It is not encrypted. Matching uses unsalted SHA-256 digests of feed URLs and, for FreshRSS, remote feed IDs and the server URL paired with your username. Someone with the file could check known URLs or account details against these digests. Keep the file private, including when transferring it between devices.

When you export migration files together, the app writes the settings profile, subscription OPML, and subscription label JSON to a new folder at the destination you choose. These files can contain usernames, server addresses, and full feed URLs, including secrets embedded in URLs. Keep the folder private, especially if a cloud service copies it.

## Network access

- The app fetches RSS/Atom feeds and web pages from the URLs you subscribe to or open.
- Reader articles and thumbnails can automatically load remote images from publisher-controlled or other third-party hosts. Those hosts may receive your IP address, user agent, request timing, and the requested image URL.
- To display feed icons, the app first tries the feed-provided `icon_url` when present and falls back to Google's favicon service. The request includes the feed site's hostname; Google also receives the usual connection information, such as your IP address and user agent. You can disable favicon fetching entirely in Settings ("Display feed favicons").
- If you connect a sync account, the app communicates directly with the server you specify (for example, your FreshRSS instance via the Google Reader API).
- The app checks GitHub Releases for application updates (direct-download builds only; Microsoft Store builds are updated through the Store).

## Crash reporting

The app uses [Sentry](https://sentry.io) to process crash reports and error diagnostics on our behalf. Reports can include an exception type, message, stack trace, and release environment. We disable Sentry's default collection of personal data and do not intentionally include your articles, feed URLs, or credentials.

## What we do not do

- We do not collect analytics or usage tracking.
- We do not sell your data or share it with third parties for their own marketing or analytics. Sentry processes the limited crash diagnostics described above as our service provider.
- We do not operate any server that receives your articles, subscriptions, or credentials.

## Contact

For questions or concerns, email <support@jey3dayo.net> or open an issue at
<https://github.com/jey3dayo/ultra-rss-reader/issues>.
