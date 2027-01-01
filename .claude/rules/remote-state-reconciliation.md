---
paths:
  - "src-tauri/src/**/*.rs"
---

# Remote State Reconciliation

リモート状態（既読・スター等）をローカル DB へ一括反映する reconciliation 処理の順序ルール。

## 制約

- `apply_remote_state` のような「リモート状態でローカルを上書きする」処理に渡す保護リスト（pending mutations 等）は、**apply と同一の DB ロック / トランザクション内で読み直す**
- ネットワーク越しの `pull_state()` など `.await` を含む処理の**前に**取ったスナップショットを apply に使い回さない
- push 済みでローカル queue から削除した mutation の ID は、リモートがまだ反映していない可能性があるため、同一 sync 内では保護リストへマージし続ける

## 根拠

`rust-async-mutex.md` に従い DB ロックを `.await` またぎで保持しないため、「保護リスト取得」と「apply」は別々のロックスコープになる。この間にネットワーク待ち（数秒）が挟まると、その間にユーザーが記事を既読化した場合に保護されず、古いリモート状態（未読）で巻き戻される TOCTOU 競合になる。

実例: 本番アプリで「記事を読んでも既読にならない」不具合。sync の `pull_state` 中に読んだ記事が `apply_remote_state` で未読へ戻されていた（2026-07 修正。`pending_remote_ids_by_axis()` の現行の定義は `service/sync/freshrss/account/remote_state.rs`）。

## 例

### 正しい

```rust
let remote_state = provider.pull_state().await?; // no lock held
// apply_remote_state_with_protection is the only sanctioned caller of
// apply_remote_state: it acquires the lock, re-reads the pending protection
// lists inside that same lock, then applies. Direct calls elsewhere are
// caught by the contract test below.
apply_remote_state_with_protection(
    db, &account.id, &state.read_ids, &state.starred_ids, &[], &[],
)?;
```

### 不正

```rust
// .await の前に保護リストをスナップショット — pull 中の既読化が巻き戻る
let (pending_read, pending_starred) = read_pending(db)?;
let remote_state = provider.pull_state().await?;
apply(db, &remote_state, &pending_read, &pending_starred)?;
```

## テスト方針

- リモート応答の生成中（mockito の `with_body_from_request` 等）にローカル状態変更を注入し、apply 後も新しいユーザー意図が保持されることを検証する
- 回帰テスト例: `repair_greader_remote_state_keeps_article_marked_read_during_pull_state`、
  `reconcile_greader_unread_state_keeps_article_marked_read_during_pull`（unread reconcile 経路）

## unread reconcile 経路

`service/sync/freshrss/unread/mod.rs` の `reconcile_greader_unread_state_for_feed` は、
単一 `lock_db` スコープ内で `pending_remote_ids_by_axis` を再利用して保護リストを読み直し、
`is_read` の UPDATE と commit までを同じスコープで行う。pending の読み取りと `is_read` の更新を別ロックに
分けると、`.await` を跨がなくても同型の TOCTOU 競合区間が生じる。

`reconcile_greader_unread_counts`（`service/sync/freshrss/unread/mod.rs`）のループ前カウント
snapshot は「どの feed を reconcile するか」の選定に使われる。カウント不一致の feed は
無条件に reconcile し、カウント一致の feed も 24 時間クールダウンのローテーションで
定期的に reconcile する（1 sync 最大 3 feed）。同一 sync 内でループ前 snapshot が古くなった
ことによる選定漏れは次回 sync で回収されるため許容するが、カウント一致を理由に永久に
未修正となる状態は許容しない。巻き戻り保護そのものは
per-feed の pending 保護と最終 recalculate が担う。drift check は同期の必須作業ではないため、
不完全 snapshot や取得エラーでもローテーションのチェック時刻を必ず進める。構造的な不完全や
一時的なエラーは即時再試行で解決しないためであり、記録しないと
慢性的に不完全な feed が毎回 3 枠のうち 1 枠を占有し続け、他の feed が飢餓状態（starvation）になり処理されなくなる。したがって、
慢性的に不完全な snapshot を返す feed は実質的に drift check されないままになるという
既知の限界がある。

## 強制

- [x] contract test（`src/__tests__/config/sync-remote-state-lock-contract.node.test.ts`）
  - `.apply_remote_state(` の呼び出しを `apply_remote_state_with_protection`（helper）と
    infra 実装のテストモジュール（`infra/db/sqlite_article/tests/`、trait 実装自体への
    テストコードからの呼び出しのみ許容）の 2 箇所に限定
  - `apply_remote_state_with_protection` の本体に `lock_db` と `pending_remote_ids_by_axis`
    が両方含まれることを検証
  - unread reconcile 本体で `lock_db` の取得が 1 回だけであることを検証
  - `pending_remote_ids_by_axis` の呼び出し元を helper と unread reconcile の 2 箇所に限定
  - `service/sync/**` の非テストコードにおける `lock_db(` 取得点を、名前付き単一ロック
    関数の allowlist で固定。async オーケストレーター本体（`sync_greader_feeds` 等）に
    無名 inline ロックスコープを書き足すと fail する。新しいロックスコープを足すときはこの
    allowlist を更新し、保護リストの読み直しと apply を同一ロック内で行う契約を確認すること
  - 名前ベースのスキャンであり、rename・trait 経由呼び出し・別の生 SQL 経路はすり抜けうる
    事故防止の回帰ガード（完全な強制ではない）
- [x] 手動レビュー

## 関連ルール

- `rust-async-mutex.md`: ロックスコープ分割がこの競合の前提条件
- `async-side-effect-policy.md`: フロント側の stale completion / latest-only 方針
