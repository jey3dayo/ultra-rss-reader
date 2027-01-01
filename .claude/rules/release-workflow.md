---
paths:
  - ".github/workflows/release.yml"
  - ".github/workflows/release-start.yml"
  - ".github/workflows/store-msix.yml"
  - "scripts/release/start-release.ts"
  - "scripts/release/guard-release-build.ts"
  - ".github/release.yml"
  - ".github/PULL_REQUEST_TEMPLATE.md"
  - "src-tauri/tauri.conf.json"
  - "src-tauri/Cargo.toml"
  - "src-tauri/Cargo.lock"
  - "msix/Package.appxmanifest"
  - "package.json"
  - "scripts/release/bump-version.ts"
  - "scripts/release/validate-release-config.ts"
  - ".codex/skills/release/**"
  - ".claude/commands/release.md"
---

# リリースワークフロー

## 制約

- 開始経路は Local CLI の annotated `v*` tag push、または `release-start.yml` の **Start Release**。Actions は reviewed exact-main SHA の CI 成功を確認し、annotated tag と draft を作って tag ref で release build を起動する。詳細・復旧の正本は `docs/release-actions-start.md`
- `tauri-apps/tauri-action`（版数は `.github/workflows/release.yml` が正）を使用してビルド・Release 作成・アーティファクト添付を行う
- tag push の既定ビルドマトリクスは macOS arm64（`macos-latest`）+ Windows（`windows-latest`）の 2 並列。`workflow_dispatch` の `build_linux=true` では updater 対象外の Ubuntu `.deb` / AppImage を追加する
- release workflow は Draft を維持する。両 entry point の Phase 4 が、元の build run・必須ゲート・アーティファクト・適用される手動確認と公開承認を確認し、認証済み CLI の `publish-draft.ts` で Publish する（GitHub UI で直接公開しない）
- `generateReleaseNotes` は `false`。Local CLI は `gh release edit/create`、Actions は reviewed `CHANGELOG.md` の version section から本文を管理する
- 失敗・再試行・dry run・asset 再利用の判断は [Actions runbook の Failure and recovery](../../docs/release-actions-start.md#failure-and-recovery) を正本にする。ここでは条件を重複定義しない
- GitHub Actions の action 参照は `.github/workflows/actions.lock` で固定する
  - `uses:` は完全なバージョンタグか同一リポジトリの `./` 参照、または lockfile が固定する `$/` 参照にし、lockfile は `mise run actions-lock:generate` で再生成する
  - コミット SHA の直接指定は、その commit を指す tag がない `dtolnay/rust-toolchain` と、lockfile が固定しない別リポジトリの reusable workflow 呼び出しだけに限定する
  - 例外の正本は `scripts/check-workflow-pins.mjs` の `bareShaActions`、検証は `mise run lint:workflow-pins`
  - `gh-actions-lock` は `dtolnay/rust-toolchain` に対して `sha-as-ref` の警告を出し続けるが、現行ピン（`mise.toml` が正）に抑制フラグがないため想定内として扱う
- GitHub Actions を手動で更新するときの手順
  - `pnpm update --include-github-actions` は使わない（`uses:` を SHA へ書き換え、`minimumReleaseAge` も無視するため。pnpm/pnpm#13923）
  - 更新候補は `mise run deps:outdated:actions`（read-only）で確認し、更新先バージョンは公開から 7 日以上経過したものに限る（公開日は `gh release view <tag> -R <owner>/<repo>` で確認）
  - 全 workflow の `uses:` タグを書き換えたあと `mise run actions-lock:generate` を実行し、`actions.lock` の diff を確認する（`--accept-moved` は使わない）
  - Dependabot の `github-actions` 更新（月次、`.github/dependabot.yml`）の PR を受けたときも、`mise run actions-lock:generate` で `actions.lock` を再生成してから merge する
- CI の `Check: Toolchain` は `mise run actions-lock:verify:online`（`gh-actions-lock --verify`、`GH_TOKEN: ${{ github.token }}`）で、lockfile の網羅性と各 commit の upstream 到達性を毎回検証する
  - ロック対象はすべて public である必要がある。private / internal の action を追加するときは `--verify-local` へ戻す（`GITHUB_TOKEN` は現在のリポジトリにしかアクセスできないため）
  - lefthook の pre-commit は offline の `actions-lock:verify` のまま維持する
- `fail-fast: false` で一部のプラットフォーム失敗が他に波及しないようにする
- macOS の署名・Gatekeeper の基準（Developer ID なしの ad-hoc signing、`codesign --verify --deep --strict` の必須検証、公証未設定時の `spctl` の扱い）は [release-manual-verification.md の macOS Signing Baseline](../../docs/release-manual-verification.md#macos-signing-baseline) を正本にする
- schema bump（`src-tauri/src/infra/db/migration/mod.rs` の `LATEST_VERSION` 変更）を含むリリースでは、リリースノートに「このバージョンへ更新後は旧バージョンへのダウングレード起動がブロックされる」旨を明記する

## バージョン管理

- バージョンの管理箇所（5 箇所）と bump 手順の正本は [phase-2-generate.md](../../.codex/skills/release/references/phase-2-generate.md)。バージョンを変更するときは `node scripts/release/bump-version.ts <new_version>` で一括更新する
- タグ作成・push 前のバージョン一致確認と preflight の正本は [phase-3-publish.md](../../.codex/skills/release/references/phase-3-publish.md) と [Actions runbook](../../docs/release-actions-start.md)。ここでは確認条件を重複定義しない
- Microsoft Store 版は tauri updater を使わず、Partner Center への再提出で更新する。提出条件と安全ガード（開始条件、pending submission、価格 tier、manifest 照合）の正本は [docs/microsoft-store-distribution.md](../../docs/microsoft-store-distribution.md)
- セマンティックバージョニング（semver）に従う

## 開発フロー（ラベル運用とリリースノート分類）

- feature branch → PR → merge の運用を徹底する
- main への直接コミットは避け、変更・レビュー・CI と release commit の対応を PR で追跡可能にする
- PR 作成時に種別に応じたラベルを付与する
- `.github/release.yml` はラベルごとのリリースノート分類定義を保持する（通常の release workflow では `generateReleaseNotes: false` のため、`CHANGELOG.md` や GitHub UI で手動生成する際の分類基準として利用する）
- `skip-changelog` ラベルで特定 PR をリリースノートから除外できる

## コミット・ラベルの対応

| コミット prefix              | PR ラベル      |
| ---------------------------- | -------------- |
| `feat:`                      | `feature`      |
| `fix:`                       | `fix`          |
| `docs:`                      | `docs`         |
| `chore:`/`refactor:`/`test:` | `chore`        |
| (依存更新)                   | `dependencies` |
| (breaking change)            | `breaking`     |

リリースノートの分類（GitHub Release / CHANGELOG のカテゴリ）の正本は [phase-2-generate.md の分類表](../../.codex/skills/release/references/phase-2-generate.md) とし、ここでは再掲しない。

## リリースコマンド構造

`/release` のフェーズ構成（Phase 1–4）と各フェーズの手順は [release skill](../../.codex/skills/release/SKILL.md) と [.claude/commands/release.md](../commands/release.md) を正本とし、ここでは再掲しない。Actions 経路は Phase 1–3 を version PR → exact-main CI → Start Release に置き換え、Phase 4 に合流する。

## 根拠

Tauri アプリのクロスプラットフォームビルドは OS 固有のツールチェーンが必要なため、GitHub Actions のマトリクスビルドで各プラットフォーム用 runner を使い分ける。`tauri-action` が Tauri CLI のインストールからビルド、Release 作成まで一括で行うため、手動構成より安全かつ簡潔。

## updater 署名鍵運用

### 鍵の所在と利用経路

- 署名方式: Ed25519 / minisign（`tauri-plugin-updater` 標準形式）
- 公開鍵: `src-tauri/tauri.conf.json` の `plugins.updater.pubkey` フィールドに base64 エンコードで焼き込み済み
- 秘密鍵・パスワード・公開鍵: 1Password に保管
- CI での利用: `tauri-apps/tauri-action` ステップが環境変数 `TAURI_SIGNING_PRIVATE_KEY` と `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` を受け取り、ビルド時に updater アーティファクトへ署名する
  - これらは GitHub Actions secrets `TAURI_SIGNING_PRIVATE_KEY` および `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` として登録されている
  - preflight ジョブが両 secrets の存在を確認し、未設定の場合はビルドを中断する

### 鍵ローテーション手順

> **前提（必ず最初に確認すること）**: 旧バージョンのアプリには旧公開鍵が焼き込まれているため、新リリースの署名検証に失敗し自動更新できなくなる。ローテーション後の最初のリリースでは、既存ユーザーへ手動再インストール案内を添えること。

1. `tauri signer generate -w <出力パス>` で新しい鍵ペアを生成する
2. GitHub Actions secrets `TAURI_SIGNING_PRIVATE_KEY` と `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` を新しい鍵で更新する
3. 1Password の保管内容を新しい鍵ペア（秘密鍵・パスワード・公開鍵）に更新する
4. `src-tauri/tauri.conf.json` の `plugins.updater.pubkey` を新しい公開鍵に差し替える。この変更は通常の feature branch → PR フローでマージし、マージ後の最初のリリースで反映される

### 鍵喪失・漏洩時の対応

#### 喪失時（秘密鍵が手元にない）

- 既存ユーザーへの自動更新配信が不可能になる
- 新しい鍵ペアで署名した新バージョンを GitHub Release に配布し、全ユーザーへ手動再インストールを案内する
- 再インストール後は新公開鍵が焼き込まれるため、以降のリリースで自動更新が再開する

#### 漏洩時（秘密鍵が第三者に知られた可能性がある）

- 直ちに上記のローテーション手順を実施して旧鍵を無効化する
- 漏洩した鍵で署名された不正アーティファクトが配布されるリスクがあるため、GitHub Release の整合性検証ログを確認し、不正なアーティファクトがないかチェックする
- 必要に応じて影響範囲のユーザーに注意喚起する

### staged rollout 不在の accepted-risk

現在の updater は `latest.json` を差し替えることで全ユーザーへ即時に更新を届ける構成であり、段階配信（staged rollout）は未実装である。これは以下の accepted-risk として明文化する:

- リリース後に重大不具合が見つかった場合は fix-forward で対応する（`docs/incident-runbook.md` の Schema Bump Release Regression 参照）

## スコープ外（将来追加可能）

- Developer ID / Apple notarization による macOS 配布
- Windows EV 証明書
- Linux updater と既定ユーザーへの配信。packaging 自体は `workflow_dispatch` の `build_linux=true` で optional job として実装済みだが、`latest.json` は macOS / Windows 限定のまま。updater 契約の正本は `docs/release-manual-verification.md` の `2g. Optional Linux Packaging Verification`
