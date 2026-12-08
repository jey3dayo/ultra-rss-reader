---
name: design-system-review
description: Review Ultra RSS Reader UI changes for design-system compliance, reusable component routing, token usage, and interaction consistency.
---

# Design System Review

Use this skill after UI or component changes in Ultra RSS Reader.

## Review Inputs

1. Read `AGENTS.md`, `DESIGN.md`, and `DESIGN_REVIEW.md`.
2. Inspect the diff for files under `src/design-system`, `src/components`, `src/styles`, Storybook canvases, and UI tests.
3. Treat `src/design-system/index.ts` as the public component-library API.

## Checklist

- Public UI imports in feature, app, Storybook, and test code go through `@/design-system`.
- `src/components/ui` and `src/components/shared` stay implementation owners for primitives and shared building blocks.
- Repeated controls, rows, chips, shell surfaces, toolbar actions, empty states, and progress/status patterns use design-system exports instead of feature-local clones.
- New colors, radius choices, shadows, motion timings, and semantic state styles use `src/styles/global.css` tokens or documented exception palettes.
- Button, utility action, form row, shell, dialog, list, and navigation behavior follows `DESIGN.md`.
- Keyboard focus, `aria-*` state, disabled behavior, tooltips, and loading/status labels stay intact after refactors.
- Storybook UI Reference canvases continue to represent the shared components rather than feature-only copies.

## Verification

Run the narrowest relevant checks first, then the repository gate before completion:

```bash
mise run test:unit:dom
mise exec -- pnpm exec playwright test e2e/app.spec.ts
mise run check
```

`mise run test:e2e` also collects `e2e/storybook/`, whose specs need the Storybook server; use the `e2e/app.spec.ts` command above for the app flow only, and `mise run test:storybook:e2e` after Storybook changes.

For browser-visible changes, also run `mise run app:dev:browser` and exercise the reader, settings modal, command palette, and subscriptions workspace with click and keyboard flows.

## Report Format

Record per-viewpoint pass / finding / N/A with a short reason for each (`.claude/rules/ui-design-review-loop.md`): DESIGN.md consistency, information hierarchy, spacing and eye flow, state clarity and operation flow, copy, responsive breakage, and accessibility related to the change. Never mark an unconfirmed viewpoint as pass.

```markdown
観点ごとの判定: pass / finding / N/A（根拠付き）

必須修正:
1. ...

Accepted risk（理由・owner・追跡先付き）:
1. ...
```
