# DESIGN_REVIEW.md

## Purpose

This document defines how to review UI and decide where design changes should live.

- [DESIGN.md](./DESIGN.md) is the visual source of truth.
- `DESIGN_REVIEW.md` is the operational guide for review, routing, and escalation.
- Keep visual rules in `DESIGN.md`. Keep review process and decision rules here.

## Scope

Use this document when:

- reviewing UI consistency or polish
- deciding whether a problem belongs in `DESIGN.md`
- deciding whether a fix should live in `shared`
- deciding whether a fix should stay feature-local
- reviewing settings-form alignment, control placement, or radius consistency

If the question is about color, typography, spacing, component appearance, or layout principles, read `DESIGN.md` first.
After reading `DESIGN.md`, consult the Storybook UI Reference catalog in this order before introducing new UI patterns:

1. `UI Reference/Foundations Canvas`
2. `UI Reference/Input Controls Canvas`
3. `UI Reference/Button Controls Canvas`
4. `UI Reference/Shell & Overlay Canvas`
5. `UI Reference/Navigation & Collections Canvas`
6. `UI Reference/View Specimens Canvas`
7. `UI Reference/Settings Workspace Canvas`

Routing rules:

- `@/design-system` is the public UI API for app, feature, Storybook, and test code
- `src/components/ui` owns primitive wrappers around headless UI dependencies
- `src/components/shared` owns reusable app-specific building blocks
- feature code should import shared UI through `@/design-system` instead of reaching into `src/components/ui` or `src/components/shared`
- `UI Reference/Foundations Canvas` owns typography, color roles, semantic surfaces, and elevation tokens
- `UI Reference/Input Controls Canvas` owns form rows, inputs, selects, switches, validation, and disabled states
- `UI Reference/Button Controls Canvas` owns button variants, decision/delete/form actions, settings actions, and utility icon action strips
- `UI Reference/Shell & Overlay Canvas` owns app-level outer frames, dialog shells, menu shells, runtime chrome frames, and overlay surfaces; compact action buttons inside overlays should still be checked against `UI Reference/Button Controls Canvas`
- `UI Reference/Navigation & Collections Canvas` owns sidebar rows, section toggles, feed/tag trees, lists, filter chips, and badges
- `UI Reference/View Specimens Canvas` owns feature-local display fragments and density specimens
- `UI Reference/Settings Workspace Canvas` owns the full settings modal shell, category navigation rail, grouped preference sections, and unsaved-changes footer composition
- settings-form row behavior, control rail alignment, and shared radius rules belong in `shared` once they repeat
- semantic state-surface button colors (warning / danger / success) must come from `stateSurfaceButtonVariants({ tone })` in `src/components/shared/state-surface-button.ts`; do not hand-write the `border/bg/text/hover` state-token recipe in components (the shadcn-managed `destructive` variant in `src/components/ui/button-variants.ts` is the one accepted duplicate)
- do not mix shell examples into section or form reference surfaces
- when adjusting radius in these reference canvases, prefer shared scale utilities such as `rounded-md` through `rounded-2xl` instead of pixel literals
- feature-local exceptions to shared form-row behavior require explicit review justification

## Review Flow

When a design concern appears, resolve it in this order:

1. `DESIGN.md`
2. `shared`
3. feature-local components

Before adding a feature-local alignment or action-spacing nudge, inspect the shared labeled-row or action-group owner and compare its sibling consumers.

### 1. `DESIGN.md`

Update `DESIGN.md` first when the issue comes from:

- missing design guidance
- weak or ambiguous design language
- contradictory rules
- repeated one-off decisions appearing across multiple screens

### 2. `shared`

Promote a fix into `shared` only when all of these are true:

- the semantic role is the same
- the state model is the same
- the accessibility behavior is the same
- the pattern is repeated or clearly reusable
- the row alignment rule or radius rule should stay consistent across multiple settings surfaces
- row or action geometry is promoted only when semantic role, state model, and accessibility behavior match; destructive dialog footers remain a separate semantic family even when they share dimensions with ordinary form actions
- compact utility-action chrome keeps the same borderless resting state, focus treatment, and tonal selected treatment across screens
- compact ghost utility actions that share the same semantic role and state model should reuse the same shared interaction class or shared primitive for hover, focus, active, disabled, and pressed behavior
- button families can preserve their semantic role names instead of collapsing into a generic `Button`

Do not promote a component into `shared` only because it looks similar.
Do not fold form buttons, primary CTAs, or label-led action buttons into the compact utility-action family just because they share an icon.

### 3. Feature-local components

Keep a fix local when it depends on:

- screen-specific information architecture
- content-specific hierarchy
- feature workflow or domain behavior
- an intentional exception that should not spread

## Review Format

Use the format below when reviewing `DESIGN.md` / `DESIGN_REVIEW.md` themselves — whether the
documents carry the right guidance in the right place. Its axes grade the documents, not a screen.

When reviewing a UI change, use the per-viewpoint pass / finding / N/A record in
[.claude/rules/ui-design-review-loop.md](./.claude/rules/ui-design-review-loop.md) instead.

```markdown
総合判定: OK | 調整推奨 | 大幅修正推奨

- 構造: OK | 要修正 | 不足
  理由: ...
- 雰囲気・トーンの記述: OK | 要修正 | 不足
  理由: ...
- 色: OK | 要修正 | 不足
  理由: ...
- タイポグラフィ: OK | 要修正 | 不足
  理由: ...
- コンポーネント: OK | 要修正 | 不足
  理由: ...
- レイアウト: OK | 要修正 | 不足
  理由: ...
- Stitch 再利用性: OK | 要修正 | 不足
  理由: ...

優先修正:

1. ...
2. ...
3. ...
```

## Review Criteria

Prioritize these questions during review:

1. Is the issue caused by missing or weak design guidance?
2. Is the pattern truly reusable across features?
3. Would shared extraction reduce duplication without weakening semantics?
4. Is the current component a valid local exception?
5. Will the result remain reusable for Stitch or agent-driven UI generation?

### Settings Workspace Checklist

Use [Grid and Container](./DESIGN.md#grid-and-container) for page geometry. Review the Settings Workspace Canvas alongside the real SettingsModalView at the same pane width.

- Switch between General, Feed Tags, Article Tags, Shortcuts, account details, and both add-account steps. Compare each page heading with the first group boundary or ungrouped field. Check the control edges inside each group separately.
- Toggle developer mode and compare an empty list with an overflowing one. Check that the heading and body stay aligned with both overlay and always-visible scrollbars.
- Resize the content pane across the section grid threshold. Check a narrow story inside a wide window, then check the row layout within each column. Try long Japanese and English labels and confirm that wrapped actions remain reachable.
- On a short screen, scroll to the final control with the keyboard. Check the fixed header, error banner, and footer together. Verify focus after returning from a nested list or canceling a leave confirmation.
- Record the viewport, available content width, state, and before-and-after evidence. Identify any intentional exception and its owner.

### Settings Form Checklist

When reviewing settings rows or input-control specimens, check these before suggesting a new pattern:

- label column is stable
- control column is stable
- controls resolve against one shared right-column endpoint
- breakpoint ownership is reviewed at the same breakpoint where the row grid changes, rather than relying on a different viewport or container threshold
- visible text and control edges align across composite controls, selects, and follow-up fields; outer hit-area boxes, invisible padding, and local margin compensation are not used as the alignment reference
- shared primitives use approved Tailwind radius tokens only
- compact controls do not invent one-off placement
- explanatory or safety copy is integrated into the settings row-group rhythm instead of becoming a centered prose block between controls
- entity editors prioritize mutable settings, keep read-only reference information quieter, and isolate destructive actions at the end with concise consequence copy and a confirmation step
- `DESIGN.md` and `UI Reference/Input Controls Canvas` were checked before proposing a feature-local fix

### Navigation Rail Alignment Checklist

When reviewing sidebar or navigation-rail rows with section toggles, folder rows, tag rows, or counters, check container alignment before adding icon nudges:

- section headers and row controls share the same outer content endpoints
- rows inside and outside a scrolling section (for example smart views above the scroll viewport) resolve their counters to the same right content endpoint; the scrollbar lane is reserved rather than shifting the content edge
- trailing counters use the shared right rail and right-align the final digit
- disclosure chevrons are compared against the final digit glyph center, not only against the rail box
- icon-only optical corrections stay on the chevron or icon, while numeric rail width and row container geometry remain shared
- component extraction is required only when semantic role, state model, and accessibility behavior match; otherwise share the rail/style primitive and keep distinct components

### Runtime Chrome Checklist

When reviewing browser previews, embedded WebView surfaces, or app-shell chrome, separate browser-mode evidence from native Tauri evidence before judging platform-specific layout:

- browser-mode screenshots can validate React layout, density, and visual rhythm, but not native child-webview bounds or desktop titlebar behavior
- browser-mode mocks must not reserve macOS traffic-light, titlebar, or platform-safe insets unless the real native runtime is active
- native Tauri checks own child-webview bounds, logical-vs-physical pixel behavior, platform titlebar reserves, and OS-specific window chrome
- header height, close/action button centering, and overlay rail density should stay app-owned and visually consistent across browser preview, macOS, and Windows unless a native platform constraint requires an explicit exception
- if browser-mode and native Tauri disagree, inspect the overlay root, host rect, and native bounds contract before adding local padding or per-platform offsets

### Utility Action Checklist

When reviewing compact icon-only action strips, check semantic state and visual emphasis separately:

- `aria-pressed` or equivalent state may be required for accessibility, but it should not automatically create a filled selected surface
- baseline states such as read, default, or closed should stay visually quiet unless the product meaning requires emphasis
- semantic states such as starred or unread may use tokenized icon tint or a quiet tonal surface, but avoid making every state look equally selected
- keyboard focus must remain visible even when the pressed surface is intentionally transparent
- hover, focus, active, disabled, and pressed behavior should come from a shared utility-action primitive or shared interaction class when the controls perform the same kind of action
- compare sidebar header, reader header, article toolbar, and browser-overlay action strips in `UI Reference/Button Controls Canvas` before adding a local button style

## Escalation

If the direction is unclear:

- audit `DESIGN.md` and the relevant Storybook `UI Reference/*` canvases first using the Review Format above
- verify the live rendering in browser mode following [.claude/rules/ui-browser-prep.md](./.claude/rules/ui-browser-prep.md) and record findings with [.claude/rules/ui-design-review-loop.md](./.claude/rules/ui-design-review-loop.md)
- flag unresolved visual or UX trade-offs explicitly for maintainer review rather than introducing silent one-off overrides

## Notes

- If a local exception is intentional, document the reason in review output.
- If a motion rule affects multiple screens or shell-level behavior, document it in `DESIGN.md` instead of leaving it feature-local.
- If a settings-form issue appears in multiple rows or multiple settings pages, treat it as a `DESIGN.md` plus `shared` concern before considering feature-local overrides.
- If a passive card or empty state looks visually low in a tall pane, treat optical-centering compensation as a reusable layout rule. Put the rule in `DESIGN.md` and keep the implementation in shared or repeated shell-level components instead of scattering per-screen nudges.
