---
paths:
  - "src/**/*.{ts,tsx}"
---

# Tauri IPC エラーハンドリング

## 制約

- すべての Tauri invoke 呼び出しは `safeInvoke` 経由で行う（`src/api/tauri-commands.ts` / `src/api/tauri-commands/` に集約）
- 呼び出し元では `Result.pipe` + `Result.inspectError` でエラーを処理する
- fire-and-forget（戻り値を待たない）パターンでも最低限 `console.error` でログを残す
- ユーザーに見せるべきエラーは、表示先がある場合はその場（フィールド直下、セクション内のバナーなど）に出し、表示先がない場合は自動消去しない `showToast`（persistent error toast）で通知する。表示先がある失敗を toast だけにしない（`DESIGN.md` の「Failure and Status Messages」を参照）
- 設定の Data 画面（`src/components/settings/hooks/`）では、行の操作の失敗を行ごとの `actionFailures` のバナーに出す。`recoverySurface`（`classifyDatabaseRuntimeRecoverySurface` の分類結果）は分類とログ専用で、Data 画面には表示しない。起動が止まる経路で画面が必要になったら、Database recovery panel として表示を改めて決める
- 既存の IPC エラーオブジェクトには、既存キーの名前・型・意味を維持したまま、省略可能な `kind` を追加できる。TypeScript は Valibot の `picklist` から `kind` の型を導出し、欠落時や未知の値を受け取ったときも既存フィールドを保持して互換フォールバックを使う
- IPC エラーの分類に文言一致を新規追加しない。分類を増やすときは `kind` を使う。`credential_failure` などの既存の構造化フィールドは、その分類に引き続き使う
- 永続化済みの同期エラーは文字列として扱い、`Network error:` など既存の接頭辞による分類を維持する。この形式には `kind` を適用しない

## 根拠

Tauri IPC はプロセス間通信のため、ネットワークエラーや DB ロックエラーなど予期せぬ失敗が起こりうる。エラーを無視すると原因特定が困難になる。`@praha/byethrow` の Result 型で型安全にエラーをハンドリングする。

## 例

### 正しい

```typescript
// 結果を使う場合
Result.pipe(
  await triggerSync(),
  Result.inspect((data) => {
    /* 成功処理 */
  }),
  Result.inspectError((e) => console.error("Sync failed:", e)),
);

// fire-and-forget でもエラーをログ
setPreference(key, value).then((result) =>
  Result.pipe(
    result,
    Result.inspectError((e) => {
      console.error(`Failed to persist preference ${key}:`, e);
      useUiStore.getState().showToast(`Failed to save setting: ${e.message}`);
    }),
  ),
);
```

### 不正

```typescript
// エラーを完全に無視
await triggerSync();

// Result を unwrap して例外を投げる（React Query 内部以外では非推奨）
const data = Result.unwrap(await listFeeds(accountId));
```

## 例外

- React Query の `queryFn` 内では `.then(Result.unwrap())` で例外を投げてよい（React Query がエラーステートを管理するため）

## 強制

- [x] 手動レビュー

## 関連ルール

- `preferences-pattern.md`: preferences の書き込みは fire-and-forget パターンを使用
