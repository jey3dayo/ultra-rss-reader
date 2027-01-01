---
paths:
  - "src-tauri/**"
---

# macOS ビルド後のアプリ起動トラブルシューティング

## 対象

`pnpm tauri build` で生成したローカル `.app` や、GitHub Releases から取得した `.app` が macOS で開けない場合の対処。
`pnpm tauri dev` では不要。現行の macOS リリースビルドの署名基準（Developer ID なしの ad-hoc 署名）は [release-manual-verification.md の macOS Signing Baseline](../../docs/release-manual-verification.md#macos-signing-baseline) を正本とする。そのため、ダウンロードしたリリース版でも Gatekeeper の隔離属性除去が必要になる。

## 症状と対処

### 「壊れているため開けません」と表示される場合

署名が破損している、または未署名の場合は ad-hoc 再署名を行う:

```bash
codesign --force --deep --sign - "/Applications/Ultra RSS Reader.app"
```

### 「開発元が未確認」「悪質なソフトウェア」と表示される場合

ダウンロードやコピー時に付与される隔離属性（`com.apple.quarantine`）を除去する:

```bash
xattr -cr "/Applications/Ultra RSS Reader.app"
```

### 両方が必要な場合

隔離属性の除去を先に行い、その後に再署名する:

```bash
xattr -cr "/Applications/Ultra RSS Reader.app"
codesign --force --deep --sign - "/Applications/Ultra RSS Reader.app"
```
