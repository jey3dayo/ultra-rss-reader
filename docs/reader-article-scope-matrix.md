---
type: reference
title: Reader Article Scope Matrix
description: Reader article source, scope, filter, hook, and paging-order contract.
resource: urn:ultra-rss-reader:docs:reader-article-scope-matrix
tags: [category/reference, audience/developer, layer/frontend]
timestamp: 2026-11-30
audience: developer
owner: project-maintainers
---

# Reader Article Scope Matrix

記事一覧の表示対象は `resolveReaderQuery(selection, viewMode, selectedAccountId)` で `source / scope / filter` に正規化します。`ReaderQuery` は UX 上の表示意図だけを表し、ページング、ソート、API 最適化、表示ラベル、フォーカス制御は別レイヤーで扱います。

実装上のデバッグ単位は `ReaderSourcePlan` です。`ReaderQuery` に加えて、呼ぶ hook、`mode`、snapshot key、最近見た順を維持するかをまとめた読み取り専用の plan として扱います。

## ReaderQuery

| 項目     | 値         | 意味                                 |
| -------- | ---------- | ------------------------------------ |
| `source` | `articles` | 通常の記事集合                       |
| `source` | `recent`   | 最近見た記事集合。account scope 専用 |
| `scope`  | `account`  | 選択中アカウント全体                 |
| `scope`  | `folder`   | フォルダ配下                         |
| `scope`  | `feed`     | フィード配下                         |
| `scope`  | `tag`      | 記事タグ付き記事                     |
| `filter` | `unread`   | 現在未読の記事                       |
| `filter` | `all`      | 現在の母集合の全件                   |
| `filter` | `starred`  | 現在スター付きの記事                 |

なお `ReaderQuery` には任意フィールド `feedTagScope` があり、`source: "articles"` のときだけ付きます。`account` / `folder` の両 scope で選択から解決され、フィードタグが付いたフィードの記事へ母集合を絞る追加条件です。

`selectedAccountId === null` の場合は `{ source: "disabled", reason: "missing_account" }` を返し、hook 側は取得を無効化します。全アカウント横断ビューは現行仕様の対象外であり、将来必要になった場合だけ `{ type: "global" }` を追加します。

## UX Mapping

| 操作                           | ReaderQuery                     | 下部フィルター         | 備考                                                    |
| ------------------------------ | ------------------------------- | ---------------------- | ------------------------------------------------------- |
| 未読スマートビュー             | `articles + account + unread`   | 未読のみ               | 全購読の未読。`viewMode` よりスマートビューを優先します |
| スタースマートビュー           | `articles + account + starred`  | スターのみ             | スター記事だけを母集合にします                          |
| 最近見た記事                   | `recent + account + all`        | 未読 / すべて / スター | 最近見た順を維持します                                  |
| 最近見た + 未読                | `recent + account + unread`     | 未読 / すべて / スター | 最近見た集合を現在の未読状態で絞ります                  |
| 最近見た + スター              | `recent + account + starred`    | 未読 / すべて / スター | 最近見た集合を現在のスター状態で絞ります                |
| `selection: all`               | `articles + account + viewMode` | 未読 / すべて / スター | 下部フィルターをそのまま使います                        |
| 通常フォルダクリック           | `articles + folder + unread`    | 未読 / すべて / スター | `all` 表示中でも未読へ戻します                          |
| 通常フィードクリック           | `articles + feed + unread`      | 未読 / すべて / スター | `all` 表示中でも未読へ戻します                          |
| 通常の記事タグクリック         | `articles + tag + all`          | 未読 / すべて / スター | 記事タグを開くと「すべて」を選び、既読も表示します      |
| スター文脈からフォルダクリック | `articles + folder + starred`   | 未読 / すべて / スター | スター絞り込みを維持します                              |
| スター文脈からフィードクリック | `articles + feed + starred`     | 未読 / すべて / スター | スター絞り込みを維持します                              |
| スター文脈から記事タグクリック | `articles + tag + all`          | 未読 / すべて / スター | スター絞り込みを維持せず「すべて」を選びます            |

サイドバーのフィードタグは、現在のアカウントでそのフィードタグを付けた全購読の記事をフォルダ横断で表示します。表示条件はフォルダと同じです。中央にフィードタグの絞り込みは置きません。

## API Matrix

| ReaderQuery                              | ReaderSourcePlan                                                       | API / hook                                           | Filter timing | Paging order                            |
| ---------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------- | ------------- | --------------------------------------- |
| `articles + account + unread`            | `sourceKind: account`, `accountMode: unread`                           | `useAccountArticles(accountId, { mode: "unread" })`  | DB 側         | アカウント + 未読適用後                 |
| `articles + account + all`               | `sourceKind: account`, `accountMode: all`                              | `useAccountArticles(accountId, { mode: "all" })`     | DB 側         | アカウント適用後                        |
| `articles + account + starred`           | `sourceKind: account`, `accountMode: starred`                          | `useAccountArticles(accountId, { mode: "starred" })` | DB 側         | アカウント + スター適用後               |
| `articles + folder + unread/all/starred` | `sourceKind: folder`, `folderMode: mode`                               | `useFolderArticles(folderId, { mode })`              | DB 側         | フォルダ + mode 適用後                  |
| `articles + feed + unread/all/starred`   | `sourceKind: feed`, `feedMode: mode`                                   | `useArticles(feedId, { mode })`                      | DB 側         | フィード + mode 適用後                  |
| `articles + tag + unread/all/starred`    | `sourceKind: tag`, `tagMode: mode`                                     | `useArticlesByTag(tagId, accountId, { mode })`       | DB 側         | 記事タグ + account + mode 適用後        |
| `recent + account + unread/all/starred`  | `sourceKind: recent`, `recentMode: mode`, `preservesRecentOrder: true` | `useRecentArticles(accountId, { mode })`             | DB 側         | account + mode 適用後、`viewed_at DESC` |

`ReaderQuery -> API` は 1 対 1 にしません。`use-article-list-sources` は正規化されたクエリを、取得回数の削減や DB 側フィルターへ落とし込む最適化レイヤーとして扱います。

## Source Rules

- データ取得と表示対象決定は `ReaderQuery` を見ます。
- hook の選択、snapshot key、mode は `ReaderSourcePlan` を見ます。
- `useArticleListSources` は scope 検証、snapshot、retained article の復元を済ませた単一の `articles` と、その取得元の `isLoadingArticles` / paging controls を返します。一覧・本文 pane はこの結果を `useArticleListData` の `source` に渡し、取得元ごとの配列や loading flag を選び直しません。検索結果の scope 絞り込みと、本文 pane の全件 summary 用取得はそれぞれの用途に残します。
- UI 表示名、フォーカス、履歴キー、空状態ラベルなど UI 固有の処理は `selection` を見てもかまいません。
- `recent + unread/starred` は「最近見た時点」ではなく、現在の記事状態で判定します。
- `recent` は常に `viewed_at DESC` を維持し、通常記事側の sort 設定を適用しません。
- 記事タグは `articles` source の scope として扱い、下部フィルターを DB 側で適用します。
- フィード、フォルダ、記事タグでは、絞り込み前に account articles の先頭 50 件へ切り詰めません。
- フォルダは `sourceKind: folder` として扱います。`accountArticles` に混ぜて後段で folder filter しません。

## 読書位置の復元

直近に手動スクロールした 1 記事分の読書位置（段落アンカー）を端末の localStorage に保存し、その記事を開いたときに段落位置へスクロールを復元します。最近見た記事一覧から開いた場合も、アプリ再起動後も同様です。保存位置のない記事と、本文が変わって該当段落が見つからない記事は先頭から開き、エラーやトーストは出しません。

同一セッション内で `articleReaderScrollPositions` にスクロール位置がある記事は、そちらを優先して保存済みアンカーへ戻しません。保留中の保存は選択範囲・表示モードが変わると破棄され、アカウント削除と「最近見た記事」の履歴削除では保存済み位置も削除します。再開専用の一覧先頭への一時表示は持ちません。

## Search と Navigable List

- 記事一覧 pane（`useArticleListController` 系）は `showSearch` が true のとき、`ReaderQuery` による母集合ではなく検索結果（`searchResults` + `trimmedDebouncedQuery`）を優先して navigable list を組み立てます。検索状態（`showSearch` / debounce / フォーカス管理）は一覧 pane にローカルな UI state であり、グローバルには共有しません。
- navigable list の構築は `buildArticleListData`（production hook: `useArticleListData`）に一本化されています。テスト専用の並行実装は持ちません。一覧 pane が publish する `hasNextArticle` の prev/next 判定は `resolveArticleCursor` が担います。キーボード遷移そのもの（`useArticleListNavigation`）は境界到達時に現記事を再選択する挙動のため `getAdjacentArticleId` を直接使いますが、境界の clamp 規則は `resolveArticleCursor` と同一です。
- 本文 pane（`useArticleViewSelection`）は `showSearch: false` 固定で同じ `useArticleListData` を呼ぶため、検索結果は含まれません。これは本文 pane が記事本体解決の instant-render 用フォールバックにのみこの結果を使うためで、「次の記事があるか」の判定には使いません。
- 「次の記事があるか」（`hasNextArticle`）は、一覧 pane が `resolveArticleCursor` で計算した値を ui-store 経由で本文 pane に渡します。一覧 pane の unmount 時は cleanup が `false` を publish します。一覧 pane が一度もマウントされていない画面（content-only レイアウトでの直接記事表示など）では、ui-store の現在値（初期値、または直前の pane の cleanup 後の `false`）のままになります。これは**仕様として許容しています**（2026-08-21 判断）。この状態では `navigateArticle` のリスナー自体が一覧 pane と共に不在でナビゲーションが機能しないため、`hasNextArticle` が `false`（ボタン非表示）であることはむしろ一貫しています。値だけ補正すると「押しても反応しないボタン」になってしまいます。

## Article Action Recovery Copy

方針: 記事の既読・スター・記事タグ操作には、この契約の範囲では汎用的な undo スタックを必須としません。undo を導入しない限り、同じ記事操作を実行できるすべての画面で、元に戻す直接操作を一貫した文言で案内します。

リカバリー文言の契約:

- 既読・未読の切り替え文言は、行アクション、コマンドパレット、キーボードショートカットのフィードバック、トースト / ステータス表示で同じ戻し操作の表現を使います。
- スター付与・解除の文言では、undo が利用できるかのように書かず、逆操作を明示します。
- 記事タグ追加・削除の文言では、記事名と記事タグ名の両方を安全に表示できる場合はそれらを明示し、そうでない場合は操作種別ごとの戻し操作を案内します。
- 失敗時の文言は「変更が反映されなかった」のか、「変更は適用された可能性があるが再取得に失敗した」のかを区別します。
- 通常の既読・スター・記事タグの誤操作に対して、バックアップからの復元は案内しません。バックアップ復元は破壊的なデータ復旧専用とします。
- 「最近見た記事」履歴の移動は記事操作の undo 経路ではなく、状態復旧の手段として案内しません。

## Spoofable Label Handling

リーダーとサイドバーの表示ラベルは、`docs/feed-content-privacy.md` で定義したなりすまし可能な名称のポリシーに従います。

- 記事タイトル、フィード名、フォルダ名、タグ名、アカウント名は表示用ラベルであり、識別キーではありません。
- ラベル内の双方向制御文字（Bidi）やゼロ幅制御文字は、破壊的操作や対象確認の前に警告対象として扱います。
- 将来エンティティ固有の一意性契約を追加しない限り、NFKC や confusable 正規化でラベルを統合したり、意図的な表記差を隠したりしません。
- なりすましリスクを検知した場合の確認文言では、表示ラベルにアカウント・フィード・タグなどの安定したスコープ情報を併記します。

## Freshness And Stale Content Contract

リーダーの鮮度（freshness）表示は、アカウント・フィード・記事一覧のすべてで同じ sync result model を使います。表示対象が違っても、同じ状態を別の severity や別ラベルにはしません。

| Sync result      | アカウント表示                     | フィード表示                            | 記事一覧表示                                                    |
| ---------------- | ---------------------------------- | --------------------------------------- | --------------------------------------------------------------- |
| All success      | 最新として表示します               | 最新として表示します                    | stale warning なし                                              |
| Partial success  | 部分的に更新済みとして表示します   | 失敗したフィードだけ stale 表示にします | stale なフィードが含まれる場合だけ部分更新 warning を表示します |
| All failed       | 前回同期時点の内容として表示します | 前回同期時点の内容として表示します      | stale content banner を表示します                               |
| Offline detected | オフラインの可能性として表示します | オフラインの可能性として表示します      | stale content banner を表示します                               |

鮮度インジケーターの契約:

- 鮮度判定と共通の鮮度語彙は [feed-content-privacy.md の Partial freshness display contract](./feed-content-privacy.md#provider-sync-contract) を正とします。アカウント表示はアカウント全体の最終成功同期時刻と stale なフィード件数、フィード表示はそのフィードの最終成功同期時刻を示します。
- 記事一覧表示では、現在の `ReaderQuery` に含まれるフィードの中に stale なものがあるかを示します。
- 部分成功（Partial success）は成功トーストだけで終わらせず、stale なフィード件数をアカウント・フィード・記事一覧のいずれでも確認できる状態にします。
- 手動同期に失敗しても既存記事は消さず stale 状態を維持し、空状態へ置き換えません。

stale content banner のポリシー:

- バナーの表示スコープと非表示（dismiss）の保持範囲は [feed-content-privacy.md の Offline-First Stale Content Banner Policy](./feed-content-privacy.md#offline-first-stale-content-banner-policy) を正とします。リーダー固有の表示条件として、アカウントビューとフィードビューでは最終成功同期時刻が表示閾値を超えた場合も表示対象とします。
- エラートーストは一時的な失敗通知、stale content banner は閲覧中データの鮮度表示として役割を分けます。

## Transition Rules

| 経路                                | 通常文脈                                                            | スター文脈                                                           |
| ----------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| サイドバーのフィード                | `selectFeedFromCurrentContext` が `viewMode: unread` を設定します   | `selectFeedFromCurrentContext` が `viewMode: starred` を設定します   |
| サイドバーのフォルダ                | `selectFolderFromCurrentContext` が `viewMode: unread` を設定します | `selectFolderFromCurrentContext` が `viewMode: starred` を設定します |
| サイドバーの記事タグ                | `selectTagFromCurrentContext` が `viewMode: all` を設定します       | `selectTagFromCurrentContext` が `viewMode: all` を設定します        |
| フィードキーボード遷移              | サイドバー選択処理に従います                                        | サイドバー選択処理に従います                                         |
| コマンドパレットのフィード          | context-aware action に従います                                     | context-aware action に従います                                      |
| コマンドパレットの記事タグ          | `selectTagFromCurrentContext` が `viewMode: all` を設定します       | `selectTagFromCurrentContext` が `viewMode: all` を設定します        |
| 履歴の記事タグ復元                  | `restoreSelectionFromHistory` が `viewMode: all` を設定します       | `restoreSelectionFromHistory` が `viewMode: all` を設定します        |
| コマンドパレットの記事              | context-aware feed 遷移後に記事を選択します                         | context-aware feed 遷移後に記事を選択します                          |
| 記事本文 / 記事一覧からの feed 遷移 | context-aware action に従います                                     | context-aware action に従います                                      |

`selectFeed` / `selectFolder` / `selectTag` は互換用の通常選択 action として残します。ユーザー操作で現在文脈を引き継ぐ経路は `selectFeedFromCurrentContext` / `selectFolderFromCurrentContext` / `selectTagFromCurrentContext` を正規ルートにします。記事タグを開いた後は下部フィルターを手動で切り替えられ、記事一覧の更新で選択したフィルターを上書きしません。

## Debugging Checklist

- `resolveReaderQuery` / `ReaderSourcePlan` の結果と実際に呼ばれた hook の `mode` が一致していますか。
- folder / feed / tag / recent はフィルター適用後にページングされていますか。
- folder が `account` source に偽装されず、`folder` source として取得されていますか。
- recent は `viewed_at DESC` を維持していますか。
- starred / unread ビューで、選択中記事の retained article が画面遷移まで残りますか。
- `selectedAccountId === null` で API が呼ばれていませんか。
- partial sync success、all failed、offline detected でアカウント・フィード・記事一覧の鮮度表示が同じ状態分類を使っていますか。
- stale content banner と error toast が別の役割として表示され、古い記事一覧を空状態に置き換えていませんか。
- 既読・スター・記事タグ操作の文言が undo ではなく直接の戻し操作を案内していますか。
