---
paths:
  - ".claude/rules/**"
---

# .claude/rules Index

このディレクトリにあるプロジェクト固有ルールの目次です。
`AGENTS.md` の入口とは別に、分野ごとの詳細ルールをここから辿れるようにしています。

## UI / Design

- [ui-browser-prep.md](./ui-browser-prep.md): UI 調整前後にブラウザ実画面で確認する手順
- [ui-design-review-loop.md](./ui-design-review-loop.md): UI 実装後に観点別の記録と必須修正の解消を条件にデザインレビューを反復するルール
- [motion-exit-animation.md](./motion-exit-animation.md): 退場アニメーションの常設 base クラス、収縮 owner、後始末、grid item 最小サイズの制約
- [dialog-keyboard-confirm.md](./dialog-keyboard-confirm.md): ダイアログの Enter 確定（初期フォーカス・`<form>` 内 submit・IME 除外・実ブラウザ確認）のルール
- [color-pattern.md](./color-pattern.md): インタラクティブ要素のフォーカスリングおよび ON / OFF 状態に使う色トークン方針
- [shadcn-ui.md](./shadcn-ui.md): `src/components/ui/` の扱いと shadcn/ui・Base UI の利用ルール

## Frontend / Tauri

- [tauri-ipc-error-handling.md](./tauri-ipc-error-handling.md): Tauri IPC のエラーハンドリング方針
- [result-boundary.md](./result-boundary.md): `@praha/byethrow` Result の配置境界と component 直 import 回避ルール
- [runtime-boundary.md](./runtime-boundary.md): Browser API / Tauri runtime / storage / platform globals の境界処理方針
- [async-side-effect-policy.md](./async-side-effect-policy.md): fire-and-forget、latest-only、unmount cleanup、optimistic update の方針
- [schema-boundary.md](./schema-boundary.md): DTO / preferences / localStorage schema の strictness と fallback 所有者
- [boundary-ownership.md](./boundary-ownership.md): リファクタリング時の owner 判定表と移動先ルール
- [contract-test-policy.md](./contract-test-policy.md): contract test の置き場所、TODO 化する境界値、ルール昇格の判断基準
- [code-policy.md](./code-policy.md): 依存 advisory・pnpm / TypeScript バージョン方針、React Compiler opt-in、ES2023 配列コピーメソッドの方針
- [quality-policy.md](./quality-policy.md): Knip ignore と unused export 分類、TODO 優先度と期限、React Doctor scan scope、similarity baseline の運用方針
- [similarity-false-positives.md](./similarity-false-positives.md): similarity report の false positive 判定と共有 helper 抽出の条件
- [react-doctor-triage.md](./react-doctor-triage.md): React Doctor finding の分類・inline suppression 記録・diff gate / `scanSha` 契約・供給網 hardening（path-scoped）
- [tauri-window-chrome.md](./tauri-window-chrome.md): OS ごとに異なる titlebar / header の扱いと現在の実装方針
- [preferences-pattern.md](./preferences-pattern.md): Preferences の読み書きパターンと allowlist 契約
- [dev-scenarios-command-palette.md](./dev-scenarios-command-palette.md): dev intent と command palette の共通 runner / 責務分離ルール

> ローカル品質ゲート（React Doctor / Knip / similarity）の実行コマンドとベースライン更新契約は [../../AGENTS.md](../../AGENTS.md)（Quality Gates / Task Tracking）および [quality-policy.md](./quality-policy.md) を参照してください。

## Repository Structure

- [repository-structure.md](./repository-structure.md): feature / shared / ui のディレクトリ配置、design-system barrel の import 境界、schema や test helper の置き場所

## Rust

- [rust-async-mutex.md](./rust-async-mutex.md): `std::sync::Mutex` と `async` を安全に併用する指針
- [rust-keyring.md](./rust-keyring.md): OS Keyring を使った認証情報管理の方針
- [rust-test-unwrap-policy.md](./rust-test-unwrap-policy.md): Rust テストの `unwrap` / `expect` を fixture boundary と production behavior boundary に分類する方針
- [rust-cfg-split-policy.md](./rust-cfg-split-policy.md): cfg ゲート付きコード分割時の import 制約と Linux / Windows CI 確認ルール
- [remote-state-reconciliation.md](./remote-state-reconciliation.md): リモート状態反映時に保護リストを apply と同一 DB ロック内で読み直す順序ルール（TOCTOU 防止）

## Release / Operations

- [release-workflow.md](./release-workflow.md): バージョン管理からリリース・署名鍵運用までのワークフロー
- [macos-dev-codesign.md](./macos-dev-codesign.md): macOS 開発用コード署名のセットアップと運用
- [macos-app-troubleshoot.md](./macos-app-troubleshoot.md): macOS ビルド済みアプリの起動トラブル対処
