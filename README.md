<div align="center">

<img src="assets/app-icon.png" alt="Ultra RSS Reader" width="128" height="128" />

# Ultra RSS Reader

**Your feeds, on your machine.** A keyboard-first desktop RSS reader with offline full-text search and FreshRSS sync — no account, no cloud, no subscription.

[![Latest release](https://img.shields.io/github/v/release/jey3dayo/ultra-rss-reader)](https://github.com/jey3dayo/ultra-rss-reader/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/jey3dayo/ultra-rss-reader/total)](https://github.com/jey3dayo/ultra-rss-reader/releases)
[![Get it from Microsoft](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9N85DQ7XKQ20) — Paid app
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)

[**ultra-rss.jey3dayo.net**](https://ultra-rss.jey3dayo.net) • [Download](#install) • [Features](#features) • [Keyboard Shortcuts](#keyboard-shortcuts) • [日本語](README.ja.md)

</div>

![Three-pane reader, light theme](docs/assets/screenshots/en/screenshot-reader-light-mac.jpg)

<details>
<summary>Dark theme</summary>

![Three-pane reader, dark theme](docs/assets/screenshots/en/screenshot-reader-dark-mac.jpg)

</details>

## Why Ultra RSS Reader?

- **Local-first, no account required** — All articles live in an embedded SQLite database on your machine. Full-text search (FTS5) works offline across everything you have ever fetched.
- **First-class FreshRSS sync** — Connect a FreshRSS server via the Google Reader API. Read status and stars sync bidirectionally, with pending local changes protected from being overwritten by stale remote state.
- **Credentials in the OS keyring by default** — FreshRSS passwords and tokens, plus optional Cloudflare Access Service Token credentials, go to Keychain / Credential Manager / Secret Service, never into the database. An optional local-file mode stores account credentials unencrypted in the app data directory instead; an optional Raindrop.io personal token stays in the OS keyring even in local-file mode.
- **Keyboard-driven** — `j`/`k` navigation, single-key actions, a `⌘K` command palette that jumps straight to any feed, and customizable bindings.
- **Read the real page without leaving** — Web Preview embeds the publisher page inside the reading flow with dedicated browser controls.

## How it compares

There are a lot of good RSS readers, and the right one depends on what you want to optimize for.

Ultra RSS Reader is built for people who want their archive to live on their own machine and their hands to stay on the keyboard. Everything you have ever fetched stays in a local SQLite database and is searchable offline, and sync is optional — point it at your own FreshRSS server or run it with no account at all. The source code is MIT-licensed. The Microsoft Store version is a paid app.

If you want a polished native reader on Apple platforms, [NetNewsWire](https://netnewswire.com/) and [Reeder](https://reederapp.com/) are excellent. If you want a hosted service with mobile apps and discovery features, [Feedly](https://feedly.com/) or [Inoreader](https://www.inoreader.com/) will serve you better. Ultra RSS Reader deliberately does none of the hosted parts.

## Install

Download the file for your platform from [GitHub Releases](https://github.com/jey3dayo/ultra-rss-reader/releases/latest).

### macOS (Apple Silicon)

Open the `.dmg`, drag Ultra RSS Reader to **Applications**, then open it from there.

The app currently uses an ad-hoc signature without an Apple Developer ID or Apple notarization. Gatekeeper may warn that it can't verify the developer on first launch.

If you see this warning, confirm you downloaded the app from the official GitHub release, then follow the steps for your macOS version.

- **macOS 13 or later** — System Settings → Privacy & Security → Open Anyway
- **macOS 11 and 12** — System Preferences → Security & Privacy → General → Open Anyway

### Windows

Run the file ending in `-setup.exe`. If SmartScreen says “Windows protected your PC,” select **More info** to check the file name and publisher. The publisher may appear as unknown. Choose **Run anyway** only if you can confirm the download came from the official release page.

A paid version is also available from the [Microsoft Store](https://apps.microsoft.com/detail/9N85DQ7XKQ20). The `.msi` is for updating existing MSI installations.

### First launch

If the article list is empty and you see **Choose how to get started**, pick how to begin.

- To read on this device without signing up, choose **Add a URL** and enter a site or feed URL. If you already have a subscription list, use **Import subscriptions (OPML)** to bring it in.
- To sync, choose **Connect to FreshRSS** and enter your server URL, username, and API password.

If you reinstall the app, your previous data may still be on the device.

To build from source instead, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Features

- 📡 **Multiple providers** — Local RSS/Atom feeds and FreshRSS (Google Reader API)
- 🔍 **Full-text search** — SQLite FTS5 across all articles, instant and offline
- 🔄 **Sync** — Background periodic sync, sync-on-wake, manual trigger, and bidirectional pending mutations (read status, stars)
- 🔐 **Cloudflare Access for FreshRSS** — Optional Service Token authentication for HTTPS FreshRSS servers; enter the Client ID and Client Secret when adding or editing an account
- 🗂️ **Folders & feed tags** — Organize feeds into folders, assign feed tags, mute keywords; see [Folder sync and data migration](docs/feed-tag-folder-sync.md) for syncing feed tags across devices and managing backups and data transfer from Settings → Sync and data
- 🧭 **Command palette** — `⌘K` / `Ctrl+K`, type `@` to jump to any subscription
- 🌐 **Web Preview** — Embedded publisher pages with dedicated browser controls
- 🧹 **Subscription review** — A subscriptions index workspace that flags stale feeds and fetch errors, and helps you exclude feeds from review or unsubscribe
- 🔗 **Article sharing** — Copy link, title and link, or Markdown link; share via email, add to Safari Reading List (macOS), or optionally save to Raindrop.io
- 📥 **OPML** — Import and export feed lists
- 🎨 **Theming** — Light/dark with system detection, CSS custom-property color tokens
- 🇯🇵 **Japanese localization** — In-app copy carefully tuned, not machine-translated
- 🔐 **Secure by default** — HTML sanitized in Rust before rendering; credentials never touch SQLite

## Keyboard Shortcuts

Most bindings are customizable in Settings (except `⌘,` / `Ctrl+,`; `⌘R` / `Ctrl+R`, `F11`, and `?` are also reserved by the native menu or help). Defaults (use `Ctrl` instead of `⌘` on Windows):

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `j` / `k` | Next / previous article | `m` | Toggle read |
| `h` / `l` | Previous / next feed | `s` | Toggle star |
| `Space` / `Shift+Space` | Scroll article | `a` | Mark all read |
| `v` | Open Web Preview | `b` | Open external browser |
| `/` | Search | `f` | Cycle filter |
| `⌘1` / `⌘2` / `⌘3` | Unread / All / Starred | `u` | Focus sidebar |
| `⌘K` | Command palette | `⌘\` | Toggle sidebar |
| `Esc` | Close / clear | `⌘,` | Settings |
| `i` | Subscriptions index | `r` | Reload Web Preview |
| `?` | Keyboard shortcuts help | | |

## Tech Stack

Tauri 2 (Rust) · React 19 · TypeScript · SQLite (rusqlite + FTS5) · Tailwind CSS v4 · Zustand + TanStack Query

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full architecture, development modes, and verification commands.

## Roadmap

Linux packaging is available as an opt-in `build_linux` input on the release workflow (off by default), which produces `.deb` / `.AppImage` on demand. There is no published Linux install path yet, so the install table above stays macOS and Windows. Feedly sync is not planned.

## Contributing

Contributions are welcome. See [Getting Started](CONTRIBUTING.md#getting-started) for setup and the [verification matrix](CONTRIBUTING.md#verification-matrix) for quality gates. Operational docs live under [docs/](docs/README.md). See [PRIVACY.md](PRIVACY.md) for the privacy policy.

## License

[MIT](LICENSE)
