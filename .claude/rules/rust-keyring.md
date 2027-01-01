---
paths:
  - "src-tauri/src/**/*.rs"
---

# OS Keyring による認証情報管理

## 制約

- パスワード・トークンなどの認証情報は SQLite に保存せず、OS keyring（`infra/keyring_store/`）を使う
- keyring 操作は `keyring_store::set_password` / `get_password` / `delete_password` を経由する
- keyring 保存は DB 保存より先に行う（fail fast: keyring が使えない環境で不整合を防ぐ）
- アカウント削除時は keyring エントリも削除する（`delete_password` は NotFound を無視する）
- keyring のパスワード操作（get / set / delete）の失敗は `DomainError::CredentialStore` に、それ以外（ロック取得、保存モード、OS keyring バックエンド、移行など）は `DomainError::Keychain` にマッピングする
- `infra/keyring_store/raindrop.rs` も共有境界（guard / dev バイパス / diagnostics / readback 検証）を経由して Raindrop.io personal token を扱う

## Dev モード（OS keyring バイパス）

環境変数 `DEV_CREDENTIALS=1`（エイリアス: `ULTRA_RSS_DEV_CREDENTIALS`）がセットされている場合、開発ビルドでは OS keyring の代わりにファイルベースの dev ストア（`infra/keyring_store/dev_store_path.rs` が解決する OS 別のデータディレクトリ配下の `dev-credentials.json`）へ保存する。

- `mise run app:dev` は `mise.toml` で `DEV_CREDENTIALS=1` を設定するため自動的に有効
- `mise run app:dev:native-keyring`、`mise run app:dev:signed`、および本番ビルド（`mise run app:build`）では無効（設定で選択されたストレージモードを使用）
- dev credentials ファイルはリポジトリ外に保存されるため `.gitignore` 不要
- この場合の Raindrop.io personal token は名前空間キー `raindrop:personal-token` で同じ dev ストアに保存される

## ローカルファイルモード

設定で「ローカルファイル」を選ぶと、FreshRSS パスワードと Cloudflare Access 資格情報は OS keyring ではなくアプリのデータフォルダ内の `credentials.json` に平文で保存される（Unix では 0600）。既定は OS keyring のまま。選択状態は `credential-storage.json` のマーカーで保持する（`infra/keyring_store/storage_mode.rs`）。

Raindrop.io personal token は例外で、[PRIVACY.md](../../PRIVACY.md) の契約によりローカルファイルモードでも `credentials.json` には移さず OS keyring に固定する。`DEV_CREDENTIALS=1` の開発ビルドでは上記の dev ストアへバイパスする。

## 根拠

認証情報を SQLite に平文保存すると、DB ファイルのコピーで漏洩する。OS keyring は macOS Keychain / Windows Credential Manager / Linux Secret Service を使い、OS レベルの暗号化で保護される。
dev モードでは、開発用コード署名の問題（[macos-dev-codesign.md](./macos-dev-codesign.md) が正本）で Keychain 許可ダイアログが繰り返し表示されるため、ファイルベースストアでこれを回避する。

## 例

### 正しい

```rust
// アカウント作成: keyring を先に保存
if account.kind == ProviderKind::FreshRss {
    if let Some(ref pw) = password {
        keyring_store::set_password(account.id.as_ref(), pw)?;
    }
}
// その後 DB に保存
repo.save(&account)?;

// アカウント削除: DB を先に削除し、その後 keyring をクリーンアップ
// （keyring 削除の失敗で削除済みアカウントを復活させない）
repo.delete(&AccountId(account_id))?;
if let Err(e) = keyring_store::delete_password(&account_id) {
    warn!("Failed to clean up keyring for account {account_id}: {e}");
}
```

### 不正

```rust
// DB にパスワードを保存
repo.save_with_password(&account, &password)?;

// keyring エラーを完全に無視
let _ = keyring_store::delete_password(&account_id);
```

## 強制

- [x] 手動レビュー

## 関連ルール

- `rust-async-mutex.md`: keyring 操作は同期関数なので Mutex 制約とは独立
