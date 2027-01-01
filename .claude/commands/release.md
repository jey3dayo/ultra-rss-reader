---
allowed-tools: Bash, Read, Edit, Glob, Grep
description: "Release: version bump, release notes, tag, push, trigger GitHub Release workflow, wait for build, publish"
---

# Release Command

バージョンを bump し、リリースノートを生成し、タグを作成して push する。
GitHub Actions の release workflow がクロスプラットフォームビルド + ドラフト GitHub Release を作成する。
ビルド完了を待ってアーティファクトを検証し、Release を publish するまでが既定の完了地点。

手順の正本は release skill（[`.codex/skills/release/SKILL.md`](../../.codex/skills/release/SKILL.md) と `references/` 配下）とし、このコマンドはその Claude Code 用エントリポイントとして、引数・承認モデル・各フェーズへの接続だけを持つ。フェーズ手順・分類表・検証コマンドは正本を参照し、ここには再掲しない。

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

## 経路選択

開始経路は Local CLI と GitHub Actions の2つ。正本は [SKILL.md の Route Selection](../../.codex/skills/release/SKILL.md) と [Actions runbook](../../docs/release-actions-start.md)。

- Local CLI 経路は以下の Phase 1–3 を使う
- Git / `gh` のローカル認証がない stable release は Actions 経路を使う。Actions 経路ではローカルフックの実行を仮定せず、ローカル tag / push を重複実行しないまま Phase 4 へ合流する
- connector や clone の成功を CLI 認証の証拠にせず、PAT の追加や認証情報の取り出し、必須チェックの回避をしない。親が dispatch・復旧・publish を管理し、補助の子エージェントは read-only に限定する。Local CLI 経路の実行は専用 worktree の release Worker（既定モデルは `.codex/skills/release/references/subagents.md` が正）へ委譲でき、手順・brief・報告項目の正本は [subagents.md](../../.codex/skills/release/references/subagents.md#release-worker)

## Phase 1: 事前条件＋バージョン決定

正本: [phase-1-prechecks.md](../../.codex/skills/release/references/phase-1-prechecks.md)（ブランチ、`origin/main` との一致、clean tree、`mise run check`、整形後の clean 再確認、現在バージョン、bump 決定）。

- Phase 1 の `mise run check` はリリースファイルの編集前に実行する必須ゲートで、省略しない
- Phase 3 の `release:preflight:local` は release commit と annotated tag を作った後の push 直前検証で、対象と時点が異なるため Phase 1 のゲートの代替にはならない
- 1つでも失敗したら中止して理由を報告する

## Phase 2: 変更生成＋リリースノート

正本: [phase-2-generate.md](../../.codex/skills/release/references/phase-2-generate.md)（`bump-version.ts` によるバージョン一括更新と対象ファイル、コミット分類表、リリースノート生成、`CHANGELOG.md` と `todo.txt` の更新）。

生成したリリースノートを表示し、確認を待たずに Phase 3 へ進む。

## Phase 3: コミット＋タグ＋push

正本: [phase-3-publish.md](../../.codex/skills/release/references/phase-3-publish.md)（release commit、未 push タグの保護、annotated タグ作成、`verify-tag` と preflight、atomic push、`verify-remote-tag`、GitHub Release ノート反映）。

- push で lefthook pre-push フックが走る（Rust 変更時の `test:rust` を macOS で自動実行）。フック失敗時は中止して報告する
- push 前に「旧→新バージョン、リリースノート、コミットハッシュ、タグ名」を表示し、確認を待たずに続行する
- push 後はコミット、タグ、一致を確認した workflow run URL、ドラフト Release URL を報告し、Phase 4 へ進む

## Phase 4: ビルド完了待ち＋publish

正本: [SKILL.md の Phase 4](../../.codex/skills/release/SKILL.md) と [Actions runbook の Verification and publication](../../docs/release-actions-start.md)。ドラフトの機械検証は [artifact-verification.md](../../.codex/skills/release/references/artifact-verification.md)、手動確認は [release-manual-verification.md](../../docs/release-manual-verification.md) の該当チェックを適用する。

- 対象 run は `headSha` が release commit hash、`headBranch` が release tag と一致する元の build run とし、単に最新の run を選ばない
- 検証を完了できなければ publish せず、ドラフトのまま止めて報告する。手動確認の例外はその release と項目に対する明示承認のみ有効で、次回へ持ち越さない
- publish は 4c 相当の検証で得た `draft_sha256` を `node scripts/release/publish-draft.ts v{new_version} {draft_sha256}` へ渡して行う。GitHub UI や直接の draft 解除で迂回しない
- 完了報告には publish 済み Release URL と `isDraft` / `isPrerelease`、ビルド run の結論と URL、添付アーティファクト件数と主要インストーラー名、updater 構成なら `latest.json` 公開により自動更新が有効になった旨を含める
