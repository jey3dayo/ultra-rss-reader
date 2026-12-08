## 概要

<!-- 変更内容の概要を記載 -->

## 種別

- [ ] 🚀 feature (新機能)
- [ ] 🐛 fix (バグ修正)
- [ ] 📚 docs (ドキュメント)
- [ ] 🔧 chore (その他)
- [ ] 💥 breaking (破壊的変更)

## 影響範囲

<!-- 変更が影響する機能・サービスを記載 -->

- [ ] フロントエンド (React / TypeScript)
- [ ] バックエンド (Rust / Tauri)
- [ ] データベース (SQLite / rusqlite)
- [ ] API 連携 (FreshRSS / GReader)
- [ ] CI/CD
- [ ] ドキュメント

## 任意の注意メモ

該当する場合だけ、PR 本文または「確認済み」欄に短くメモしてください。

- release / updater / packaged app / keyring / startup: `mise run ci` だけで足りるか
- SQLite schema bump: 旧バージョンで起動できなくなる影響があるか
- startup bundle: app shell / design-system barrel / command palette 変更で初期 chunk が増えていないか

## 関連 Issue

<!-- fixes #123 形式で記載。複数ある場合は改行して記載してください -->

## 確認済み

DOM / CI / focused test は `mise run test:unit:dom` / `mise run ci` / focused test の確認を指します。

- [ ] 動作確認完了
- [ ] 型エラー 0 件 (`mise run check` の `lint:types`)
- [ ] リント違反 0 件 (`mise run check` の `lint`)
- [ ] 高速テスト成功 (`mise run check` の `test:unit:fast` / `test:rust`)
- [ ] Knip ゲート成功 (`mise run check` の `quality:knip`)
- [ ] CI planner テスト成功 (`mise run check` の `test:change-plan`)
- [ ] フォーマッター適用済み (`mise run check` の `format`)
- [ ] DOM / React rendering / Storybook / native / release 影響時や PR 引き渡し時: DOM / CI / focused test の実行結果を記録
- [ ] 環境変数の変更時: `.env` を暗号化 (`dotenvx encrypt`)

---

<!-- レビューボットの自動生成コメントはここに挿入されます -->
