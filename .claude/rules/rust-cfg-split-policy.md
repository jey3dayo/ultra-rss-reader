---
paths:
  - "src-tauri/**/*.rs"
---

# Rust cfg ゲート付きコードの分割

`#[cfg(target_os = ...)]` や `#[cfg(test)]` でゲートされたコードを含むファイルを分割するときのルール。

## 制約

- ゲートされたアイテムを別ファイルへ移すとき、**その `use` にも同じ cfg を付ける**。使用箇所だけがゲートされ import が無条件だと、別ターゲットで未使用 import になる
- 分割後に `mise run check` が通っても、それは**開発機のターゲットで通っただけ**。cfg 分岐を含む分割は、CI の `Check: Rust Clippy (ubuntu-latest)` と `Check: Rust Clippy (windows-latest)` が両方通るまでマージしない
- clippy は CI で `-D warnings` のため、unused import は warning ではなく **error としてビルドを止める**

## 根拠

macOS の開発機では `#[cfg(target_os = "macos")]` のアイテムがコンパイルされるため、無条件 import も「使われている」と判定される。手元の実行（`mise run check`、pre-push の `test:rust`）も同じ環境で走るため通過してしまうが、Linux / Windows で初めて未使用になり CI の lint で落ちる。ローカル実行の成功だけをマージの根拠にすると、この問題を見落とす。

この失敗は過去に 2 回発生している（`browser_webview` 分割と `keyring_store` 分割）。いずれもローカルでは通ったまま Linux / Windows の lint で落ちた。

## 例

### 正しい

```rust
#[cfg(any(target_os = "macos", test))]
use super::redaction::redact_diagnostic_text;

#[cfg(any(target_os = "macos", test))]
fn spawn_security_cli() -> DomainResult<()> {
    redact_diagnostic_text(/* ... */);
    // ...
}
```

### 不正

```rust
// import が無条件。macOS 以外では未使用となり clippy -D warnings で error
use super::redaction::redact_diagnostic_text;

#[cfg(any(target_os = "macos", test))]
fn spawn_security_cli() -> DomainResult<()> { /* ... */ }
```

## 対処方針

未使用 import を**安易に消さない**。消すと開発機側のターゲットでビルドが壊れるため、使用箇所と同じ cfg を付けるのが正しい対処である。使用箇所そのものが分割で欠落しているケースもあるため、cfg を付ける前に「その関数が呼ばれるはずの場所が移動漏れしていないか」を先に確認する。

## 関連ルール

- `rust-test-unwrap-policy.md`: テストコードにおける `unwrap` / `expect` の扱い
- `react-doctor-triage.md`: React Doctor finding の分類と inline disable 記録の方針
