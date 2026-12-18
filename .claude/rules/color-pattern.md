---
paths:
  - "src/components/**/*.{ts,tsx}"
  - "src/styles/**/*.css"
---

# インタラクティブ要素のカラーパターン

実際の色値（light / dark / `prefers-contrast: more` / `forced-colors: active`）は `src/styles/global.css`、設計原則は [DESIGN.md](../../DESIGN.md) を source of truth とする。

## フォーカスリング

- キーボードフォーカスリングは、`src/styles/global.css` で定義された落ち着いたブルーグレー系の不透明トークン `--focus-ring`（`@theme inline` の `--color-focus-ring`、Tailwind では `ring-focus-ring`）で描く。半透明の `--ring`（`--color-ring`）は枠線の強調（`border-ring`）用で、リングの色には使わない
- 彩度の高い `primary`（ブランド CTA 色）は、通常の入力欄やコントロールのフォーカスリングに使わない
- コントラスト設定（`prefers-contrast: more` / `forced-colors: active`）での上書きが効くよう、色リテラルを直書きせずトークン経由で参照する

## ON / OFF 状態（トグル・チェックボックス）

- **設定トグル（`GradientSwitch`）**
  - ON: `var(--gradient-switch-track-on)`（暖色セカンダリの `var(--control-active-warm)`）
  - OFF: `var(--gradient-switch-track-off)`（`var(--color-input)`）
- **Base UI の `Switch` / `Checkbox`（`src/components/ui/`）**
  - ON / チェック済み: `bg-state-success-surface` / `text-state-success-foreground`（`Checkbox` はさらに `border-state-success-border`）
  - OFF / 未チェック: `Switch` は `bg-input`、`Checkbox` は `border-border bg-surface-1`

## 注意

- `primary` はブランド CTA や主要な強調アクション用。トグルのトラックや通常のフォーカスリングには使わない
- ローディング表示は `--tone-loading` の役割であり、フォーカスリング（`--focus-ring`）や枠線の強調（`--ring`）とは分離して扱う
- 新しいトグル系コンポーネント（Checkbox、Radio など）を追加する際も、生の Tailwind パレット（`gray-600` など）や色リテラルを直書きせず、`src/styles/global.css` のセマンティックトークンを優先する
