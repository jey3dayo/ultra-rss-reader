<div align="center">

<img src="assets/app-icon.png" alt="Ultra RSS Reader" width="128" height="128" />

# Ultra RSS Reader

**フィードは、あなたの手元に。** オフライン全文検索と FreshRSS 同期を備えた、キーボード操作中心のデスクトップ RSS リーダー。アカウント不要・クラウド不要・サブスク不要。

[![Latest release](https://img.shields.io/github/v/release/jey3dayo/ultra-rss-reader)](https://github.com/jey3dayo/ultra-rss-reader/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/jey3dayo/ultra-rss-reader/total)](https://github.com/jey3dayo/ultra-rss-reader/releases)
[![Microsoft Store から入手](https://get.microsoft.com/images/ja%20dark.svg)](https://apps.microsoft.com/detail/9N85DQ7XKQ20) — 有料アプリ
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)

[**ultra-rss.jey3dayo.net**](https://ultra-rss.jey3dayo.net/ja/) • [ダウンロード](#インストール) • [機能](#機能) • [キーボードショートカット](#キーボードショートカット) • [English](README.md)

</div>

![3ペインリーダー（ライトテーマ）](docs/assets/screenshots/ja/screenshot-reader-light-mac.jpg)

<details>
<summary>ダークテーマ</summary>

![3ペインリーダー（ダークテーマ）](docs/assets/screenshots/ja/screenshot-reader-dark-mac.jpg)

</details>

## Ultra RSS Reader の特徴

- **ローカルファースト、アカウント不要** — 取得した記事はすべて組み込みの SQLite に保存され、FTS5 による全文検索がオフラインで動作します。
- **本格的な FreshRSS 同期** — Google Reader API 経由で FreshRSS サーバーと連携できます。既読・スターは双方向で同期され、未送信のローカル変更が古いリモート状態で上書きされないよう保護します。
- **認証情報は既定で OS のキーリングへ保存** — FreshRSS のパスワードやトークン、任意の Cloudflare Access Service Token は Keychain / 資格情報マネージャー / Secret Service に保存し、データベースには書き込みません。環境設定からローカルファイル保存に切り替えることもできます（アカウント認証情報をアプリのデータフォルダへ暗号化せずに保存します）。ローカルファイル保存を選んだ場合も、任意の Raindrop.io パーソナルトークンは OS のキーリングに保存したままです。
- **キーボード中心の操作** — `j` / `k` での移動、1キーでの各種操作、任意のフィードへ直接ジャンプできる `⌘K` コマンドパレットを搭載しています。キー割り当ては環境設定からカスタマイズできます。
- **読む流れを止めずに元ページを閲覧** — Webプレビューで配信元ページをアプリ内にそのまま開き、専用のブラウザ操作で快適に閲覧できます。

## 他のリーダーとの違い

優れた RSS リーダーは他にもたくさんあり、何を重視するかで最適な選択は変わります。

Ultra RSS Reader は、記事のアーカイブを自分の手元に残したい人、そしてキーボードから手を離さずに読み進めたい人のためのアプリです。取得した記事はすべてローカルの SQLite に蓄積され、オフラインのまま全文検索できます。同期は任意で、自分の FreshRSS サーバーに接続して使うことも、アカウントなしでローカル専用として使うこともできます。ソースコードは MIT ライセンスで公開しています（Microsoft Store 版は有料です）。

Apple 環境で完成度の高いネイティブリーダーを求めるなら [NetNewsWire](https://netnewswire.com/) や [Reeder](https://reederapp.com/) が優れています。モバイルアプリや記事のおすすめ機能を備えたクラウド型サービスを使いたいなら [Feedly](https://feedly.com/) や [Inoreader](https://www.inoreader.com/) が向いています。Ultra RSS Reader では、こうしたクラウド型サービスの機能をあえて省いています。

## インストール

[GitHub Releases](https://github.com/jey3dayo/ultra-rss-reader/releases/latest) からお使いの OS に合うファイルをダウンロードします。

### macOS（Apple Silicon）

`.dmg` を開き、Ultra RSS Reader を「アプリケーション」にドラッグして、そこから起動します。

現在の配布版は ad-hoc 署名（Apple Developer ID なし）で、Apple の公証を受けていません。初回起動時に Gatekeeper が開発元を確認できないと警告することがあります。

この警告が出たら、公式の GitHub Releases から入手したことを確かめてから、次の手順で開きます。

- **macOS 13 以降** 「システム設定」→「プライバシーとセキュリティ」→「このまま開く」
- **macOS 11・12** 「システム環境設定」→「セキュリティとプライバシー」→「一般」→「このまま開く」

### Windows

`-setup.exe` で終わるファイルを実行します。SmartScreen に「Windows によって PC が保護されました」と表示されたら「詳細情報」でファイル名と発行元を確認します。発行元が「不明」と表示されることもあります。公式の GitHub Releases から入手したことを確認できた場合だけ「実行」を選びます。

[Microsoft Store 版](https://apps.microsoft.com/detail/9N85DQ7XKQ20)（有料）もあります。`.msi` は既存の MSI 版の更新用です。

### 初回起動

記事一覧が空で「使い方を選ぶ」と表示されたら、始め方を選びます。

- この端末だけで読むには「URLを追加」を選び、読みたいサイトやフィードの URL を入力します。サービスへの登録は不要です。購読リストがある場合は「購読リスト（OPML）を移す」から取り込めます。
- 同期するには「FreshRSS に接続」を選び、サーバー URL、ユーザー名、API パスワードを入力します。

再インストール時は以前のデータが残っていることがあります。

ソースからのビルド手順は [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

## 機能

- 📡 **複数プロバイダー対応** — ローカル RSS/Atom フィードと FreshRSS（Google Reader API）
- 🔍 **全文検索** — SQLite FTS5 による全記事の高速なオフライン検索
- 🔄 **同期** — バックグラウンドでの定期同期、スリープ復帰時同期、手動同期、既読・スターの双方向同期（未送信変更の保護付き）
- 🔐 **FreshRSS の Cloudflare Access 対応** — HTTPS サーバー向けに任意の Service Token 認証に対応しています。アカウントの追加・編集画面から Client ID と Client Secret を設定できます。
- 🗂️ **フォルダとフィードタグ** — フォルダによるフィード整理、フィードタグによる分類、ミュートキーワードに対応しています。[フォルダ同期とデータ移行](docs/feed-tag-folder-sync.md) で、環境設定「同期とデータ」からのフィードタグ同期、バックアップ、移行を確認できます。
- 🧭 **コマンドパレット** — `⌘K` / `Ctrl+K` で起動し、`@` 入力で購読フィードへすぐジャンプ
- 🌐 **Webプレビュー** — 配信元ページをアプリ内に埋め込み表示し、専用のブラウザ操作で快適に閲覧
- 🧹 **購読の見直し** — 長期間更新のないフィードや取得エラーを一覧で確認し、見直し対象からの除外や購読解除を判断できる購読一覧ワークスペース
- 🔗 **記事の共有** — URL・タイトルとリンク・Markdown リンクのコピー、メール共有、Safari リーディングリスト（macOS）への追加、任意の Raindrop.io への保存
- 📥 **OPML** — 購読リストのインポート・エクスポート
- 🎨 **テーマ** — システム設定に連動するライト / ダークテーマと CSS 変数ベースのカラー設計
- 🇯🇵 **自然な日本語 UI** — 機械翻訳に頼らず、細部まで丁寧に整えた日本語表記
- 🔐 **安全な既定設定** — 記事 HTML は Rust 側でサニタイズしてから描画し、認証情報は SQLite データベースに保存しません。

## キーボードショートカット

キー割り当ては環境設定からカスタマイズできます（`⌘,` / `Ctrl+,` を除く。`⌘R` / `Ctrl+R`、`F11`、`?` もネイティブメニューまたはヘルプ用に予約されています）。既定の割り当ては次のとおりです（Windows では `⌘` を `Ctrl` に読み替えてください）。

| キー | 動作 | キー | 動作 |
| --- | --- | --- | --- |
| `j` / `k` | 次 / 前の記事 | `m` | 既読 / 未読を切り替え |
| `h` / `l` | 前 / 次のフィード | `s` | スターを切り替え |
| `Space` / `Shift+Space` | 本文をスクロール | `a` | すべて既読にする |
| `v` | Webプレビューを開く | `b` | 外部ブラウザで開く |
| `/` | 検索 | `f` | フィルターを切り替え |
| `⌘1` / `⌘2` / `⌘3` | 未読 / すべて / スター | `u` | サイドバーにフォーカス |
| `⌘K` | コマンドパレット | `⌘\` | サイドバーの表示を切り替え |
| `Esc` | 閉じる / 選択解除 | `⌘,` | 環境設定を開く |
| `i` | 購読一覧を開く | `r` | Webプレビューを再読み込み |
| `?` | ショートカット一覧を表示 | | |

## 技術スタック

Tauri 2 (Rust) · React 19 · TypeScript · SQLite (rusqlite + FTS5) · Tailwind CSS v4 · Zustand + TanStack Query

アーキテクチャ、開発モード、検証コマンドの詳細は [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

## ロードマップ

Linux 向けのパッケージ生成は、リリースワークフローの手動オプション `build_linux`（既定オフ）で `.deb` / `.AppImage` を出力できる状態です。公式の配布経路はまだ整えていないため、上記のインストール一覧は macOS と Windows のみ記載しています。Feedly 同期への対応は予定していません。

## コントリビュート

コントリビューションを歓迎します。[開発環境のセットアップ](CONTRIBUTING.md#getting-started)と[変更内容ごとの確認項目](CONTRIBUTING.md#verification-matrix)をご覧ください。運用ドキュメントは [docs/](docs/README.md) にまとまっています。プライバシーポリシーは [PRIVACY.md](PRIVACY.md) を参照してください。

## ライセンス

[MIT](LICENSE)
