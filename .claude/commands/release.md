---
allowed-tools: Bash, Read, Edit, Glob, Grep
description: "Release: version bump, release notes, tag, push, trigger GitHub Release workflow, wait for build, publish"
---

# Release Command

バージョンを bump し、リリースノートを生成し、タグを作成して push する。
GitHub Actions の release workflow がクロスプラットフォームビルド + ドラフト GitHub Release を作成する。
ビルド完了を待ってアーティファクトを検証し、Release を publish するまでが既定の完了地点。

事前条件の正本は `.codex/skills/release/references/phase-1-prechecks.md` とする（working tree の clean 要求、`mise run check` の必須化、bump 未指定時は質問して確認）。Phase 1 の `mise run check` はリリースファイルの編集前に実行する必須ゲートで、省略しない。`release:preflight:local` は Phase 3 で release commit と annotated tag を作った後に実行する push 直前の検証（version parity、release contamination、format:check / lint:types / test:unit:ci）で、対象と時点が異なるため Phase 1 のゲートの代替にはならない。`git push` 時の lefthook pre-push フックは Rust 変更時の `test:rust` だけを（macOS で）自動実行する。

## 引数

$ARGUMENTS（patch / minor / major。未指定の場合は、前回タグ以降のコミット分析と推奨 bump を提示して1回確認する。patch が適切な場合も確認を省かない）

## 承認モデル

- `/release` の実行自体を公開意図の承認とみなし、commit・push・publish まで途中確認なしで進める
- 停止して確認するのは次の場合のみ:
  - 必須チェック（事前条件、preflight、pre-push フック、ビルド）の失敗
  - 期待アーティファクトの欠落
  - semver prerelease タグ（`vX.Y.Z-alpha.1` 等）
  - ユーザーが「draft のみ」「publish しない」を明示した場合
  - bump 種別が未指定の場合（Phase 1 の確認。patch が適切な場合も含む）
- 引数で bump 種別が明示されていれば、コミット内容に関わらずそのまま使う
- 失敗時はその時点で停止して報告し、ユーザーの修正指示をまたいで承認を持ち越さない

## Hotfix 例外

公開済みバージョンの回帰修正に限り、`/release patch` の明示指定で開始してよい。この場合、手動検証は影響範囲のテストと該当 OS のパッケージ確認に絞ってよい。ただし次は例外でも維持する:

- clean tree と `origin/main` との同期（Phase 1 の事前条件）
- 必須の自動ゲート（Phase 1 の `mise run check`、Phase 3 の preflight、ビルドの必須チェック）
- 元のビルドにひもづくドラフト検証（Phase 4）

## Phase 1: 事前条件＋バージョン決定

以下の Phase 1–3 は Local CLI 経路。Git / `gh` のローカル認証がない stable release は `docs/release-actions-start.md` の Actions 経路を使う。repository connector で version / CHANGELOG の PR を準備し、承認された merge と exact-main CI を確認して、認証済み GitHub UI の **Start Release** を `main`、`release_tag`、`expected_sha` で実行する。

Actions 経路ではローカルフックの実行を仮定せず、同じ Phase 4 へ合流する。ローカル tag / push を重複実行しない。connector や clone の成功を CLI 認証の証拠にせず、PAT の追加や認証情報の取り出し、必須チェックの回避をしない。親が dispatch・復旧・publish を管理し、子エージェントは read-only に限定する。

1 つでも失敗したら中止して理由を報告する:

1. 現在のブランチが `main`（`git branch --show-current`）
2. `git fetch origin main` 後、ローカル HEAD が `origin/main` と一致（behind ならエラー終了）
3. uncommitted changes（`git status --porcelain`）:
   - 空なら続行
   - 空でなければ中止して内容を報告する（未コミット変更はリリースに含めない。先に別途コミットしてから再実行する）
4. `mise run check` を実行する。失敗したら中止して理由を報告する
5. `mise run check` は自動整形を含むため、実行後に `git status --porcelain` を再確認する。差分が出ていたらバージョン更新前に停止し、内容を報告する（整形差分はリリースに含めない。先に別途コミットしてから再実行する）
6. `package.json` から現在のバージョンを読み取る
7. bump 種別の決定: 引数指定があればそれを使う。未指定なら前回タグ以降のコミットを分析した結果を提示し、bump 種別を確認してから続行する（patch が適切な場合も確認を省かない）

## Phase 2: 変更生成＋リリースノート

以下を一括実行する:

### 2a. バージョン更新

手編集による取りこぼしを防ぐため、次のコマンドで 5 箇所を一括更新する。既存の 5 箇所が一致していない場合は、書き込み前にエラー終了する。

```bash
node scripts/release/bump-version.ts <new_version>
```

更新対象は次のとおり:

- `package.json`
- `src-tauri/Cargo.toml`（`[package]` の `version`）
- `src-tauri/Cargo.lock`（`ultra-rss-reader` package entry）
- `src-tauri/tauri.conf.json`
- `msix/Package.appxmanifest`（`Identity Version`、形式は `X.Y.Z.0`）

必要なら `node scripts/release/bump-version.ts <new_version> --check` で書き込み前の差分を確認する。更新後は `cd src-tauri && cargo check` で Cargo metadata も確認する。

### 2b. リリースノート生成

```bash
PREV_TAG=$(git describe --tags --abbrev=0 --match "v*" 2>/dev/null)
git log ${PREV_TAG:+${PREV_TAG}..}HEAD --oneline --no-merges
```

対象コミットが 0 件ならエラーとして中止する（バージョン bump は未コミットなので対象外で正しい）。

カテゴリ分類:

| prefix                                                | GitHub Release カテゴリ | CHANGELOG カテゴリ |
| ----------------------------------------------------- | ----------------------- | ------------------ |
| `feat:`                                               | 🚀 Features             | Features           |
| `fix:`                                                | 🐛 Bug Fixes            | Bug Fixes          |
| `docs:`                                               | 📚 Documentation        | Documentation      |
| `!` 付き（`feat!:` 等）                               | 💥 Breaking Changes     | Breaking Changes   |
| その他（`chore:`, `refactor:`, prefix なし等）        | 🔧 Maintenance          | Maintenance        |

- `release:` / `merge:` コミットは除外し、PR 番号（`(#N)`）はそのまま含める。空カテゴリは省略する

### 2c. CHANGELOG.md 更新

`## [Unreleased]` の直後に `## [{new_version}] - {YYYY-MM-DD}` セクション（絵文字なしカテゴリ）を挿入し、`[Unreleased]` の既存内容は空にする。`[Unreleased]` がなければヘッダー直後に両方を挿入する。

### 2d. todo.txt 更新

リリース内容に対応するタスクがあれば `tuxedo done` → `archive`（対応 GitHub issue はクローズ）。該当なしならスキップ。

生成したリリースノートを表示し、確認を待たずに Phase 3 へ進む。

## Phase 3: コミット＋タグ＋push

### 3a. コミット＋タグ＋preflight

1. 変更をステージして `release: v{new_version}` でコミットする
2. [未 push タグの保護手順](../../.codex/skills/release/references/phase-3-publish.md#protect-the-unpushed-tag)に従って、タグ作成前にこのリポジトリの保護状態を確認する
3. `git rev-parse HEAD` を記録し、`git tag -a v{new_version} -m "v{new_version}"` で annotated タグを作成する
4. push 前検証（失敗したら中止）:

```bash
python3 .codex/skills/release/scripts/release_checks.py verify-tag v{new_version} {release_commit_hash} {new_version}
RELEASE_TAG=v{new_version} mise run release:preflight:local
```

`verify-tag` は、タグ名の存在確認だけでなく、annotated tag が指すコミット（`git rev-list -n 1 v{new_version}`）が release commit hash と一致することと、タグ時点の5ファイル（`package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json`、`msix/Package.appxmanifest`）のバージョン一致まで照合する。

`release:preflight:local` は通常の commit hook ではなく、release commit と annotated tag を作った後、push 直前だけに実行する検証（version parity、release build contamination、format:check / lint:types / test:unit:ci）ゲート。pre-push フックが走らせるのは Rust 変更時の `test:rust` だけ。

push 前に「旧→新バージョン、リリースノート、コミットハッシュ、タグ名」を表示し、確認を待たずに続行する。

### 3b. push

```bash
git push --atomic origin main v{new_version}
```

この push で lefthook pre-push フックが走る。フック失敗時は中止して報告する。

`--atomic` が使えない環境では `git push origin main --follow-tags` にフォールバックする。push 後はタグ単独の確認ではなく、リモートのタグが指すコミットまで照合する:

```bash
python3 .codex/skills/release/scripts/release_checks.py verify-remote-tag v{new_version} {release_commit_hash}
```

`verify-remote-tag` は `refs/tags/v{new_version}`（タグオブジェクト）と `refs/tags/v{new_version}^{}`（peeled した release commit）の両方を確認し、peeled したコミットが release commit hash と一致することを照合する。タグが届いていない場合に限り、`git push origin v{new_version}` で明示 push し、再度 `verify-remote-tag` で照合する。

リモートのタグを確認できた場合やリリースを打ち切る場合は、[タグ prune の復元手順](../../.codex/skills/release/references/phase-3-publish.md#restore-tag-pruning)に従う。

### 3c. GitHub Release ノート反映

`gh release edit v{new_version} --notes "..."`（絵文字付きカテゴリ）。Release 未作成（Actions 未完了）なら `gh release create v{new_version} --draft --notes "..."` で先にドラフト作成する。

責務分担: Local CLI 経路の本文は `gh release edit/create` で管理する。Actions 経路は starter が reviewed `CHANGELOG.md` の対象 version section を本文にする。release workflow はノートを自動生成せず、draft を維持し、semver prerelease タグのみ `prerelease=true` にする。

### 3d. push 後報告

コミット、タグ、一致を確認した workflow run URL、ドラフト Release URL を報告し、Phase 4 へ進む。単に最新の run を選ばない。

## Phase 4: ビルド完了待ち＋publish

以下の `gh` コマンドは Local CLI 経路の例。Actions 経路では認証済み GitHub UI / connector で同じ run の完了待ち、結論、Release fields と assets を確認する。

### 4a. 対象 run の特定

```bash
gh run list --workflow=release.yml --limit=20 --json databaseId,url,headSha,headBranch,event,status,conclusion
```

`headSha` が release commit hash、`headBranch` が release tag と一致する元の build run を対象にする。Actions 経路では starter が返した run ID も記録する。UI / connector でも同じ情報を確認する。未表示なら登録遅延を考慮して再取得し、再 dispatch はしない。

### 4b. ビルド完了待ち

`gh run watch <run-id> --exit-status` で待つ（長時間なら分割監視可）。`conclusion` が `success` 以外なら publish せず中止し、失敗ジョブと URL を報告する。fix-forward はユーザー判断。

### 4c. アーティファクト検証

```bash
gh release view v{new_version} --json isDraft,isPrerelease,assets --jq '{isDraft,isPrerelease,assetCount:(.assets|length),assets:[.assets[].name]}'
```

- 各プラットフォームのインストーラー（macOS `.dmg` / `.app.tar.gz`、Windows `.exe` / `.msi`）を確認する
- updater 構成（`src-tauri/tauri.conf.json` に `plugins.updater`）なら `latest.json` と各 `.sig` も確認する
- ドラフト資産・署名・provenance は `node scripts/release/artifacts.ts verify-draft-release --expected-tag v{new_version} --source-sha <release-commit> --run-id <run-id> --attempt <n> --output-root tmp/release-verification/<unique-dir>` で機械検証する（詳細は `.codex/skills/release/references/artifact-verification.md`）
- `verify-draft-release` は認証済み `gh` を使う前提のため、Local CLI 経路は認証済み `gh` が使える環境で実行する。検証を完了できなければ publish せず、ドラフトのまま止めて報告する
- 欠落があれば publish せず報告する

### 4d. publish

両経路とも `docs/release-actions-start.md` の Verification and publication と `docs/release-manual-verification.md` に従い、元の build run、既存の必須ゲート、checksum / provenance / dependency 記録を確認する。asset 名の存在確認だけを署名の暗号学的検証と報告しない。手動確認の例外はその release と項目に対する明示承認のみ有効で、次回へ持ち越さない。

必須チェックが満たされ、公開承認があれば draft を解除する。Actions 経路は認証済み GitHub Release UI で同じ tag / draft / prerelease / latest 設定を確認して Publish し、公開状態を再取得する。CLI 経路は次を使う:

```bash
gh release edit v{new_version} --draft=false --latest
# semver prerelease の場合: gh release edit v{new_version} --draft=false --prerelease
gh release view v{new_version} --json isDraft,isPrerelease,publishedAt,url --jq '{isDraft,isPrerelease,publishedAt,url}'
```

### 4e. 完了報告

- publish 済み Release URL と `isDraft` / `isPrerelease`
- ビルド run の結論と URL
- 添付アーティファクト件数と主要インストーラー名
- updater 構成なら `latest.json` 公開により自動更新が有効になった旨
