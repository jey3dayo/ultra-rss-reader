# Design System Inspired by Cursor

## Visual Theme & Atmosphere

This design system aims for warm editorial software rather than cold utility UI. The core mood is calm, crafted, and slightly premium: warm cream canvases, warm near-black text, restrained accent usage, and diffused depth that feels atmospheric instead of glossy. It should read like a thoughtfully designed reading tool, not a generic admin dashboard.

The visual density should feel intentional. Typography carries most of the hierarchy, especially through compressed display text, the platform sans stack for body copy, and monospace for technical moments. Surfaces should separate through tonal shifts, borders, and spacing more often than through heavy chromatic contrast.

When no exact token applies, prefer these defaults:

- Warm over cool
- Cream and brown over pure white and pure black
- Tonal separation over loud contrast
- Diffused depth over hard-edged shadow
- Editorial calm over dashboard aggressiveness

## Colors

The base palette names in this section are for Stitch-style design system description and are not a 1:1 mapping to the current CSS token names in `src/styles/global.css`.

- Primary (`#f54e00`): CTAs, active states, brand-highlight moments, key interactive emphasis
- Secondary (`#c08532`): Supporting highlights, premium accents, secondary emphasis; implemented as `--control-active-warm`. The `--secondary` token is a different color (`--card`)
- Tertiary (`#cf2d56`): Hover emphasis, destructive/error-adjacent accents, expressive interaction feedback
- Neutral (`#26251e`): Text anchor, dark surfaces, border base, tonal reference for the whole system
- Text selection (`#ead2bc` light / `#765435` dark): Native selected text highlight. Keep this softer than primary so input editing does not flash as a CTA-colored block.

Derived roles used across the product:

- Canvas (`#f2f1ed`): Default page background and primary warm cream surface
- Surface 100 (`#f7f7f4`): Lightest surface for popovers and subtle controls
- Surface 300 (`#ebeae5`): Muted interactive surface, default button background, list emphasis
- Surface 400 (`#e6e5e0`): Card background and secondary surface; implemented as `--card` / `--theme-card`. `--surface-4` is a different, darker surface
- Surface 500 (`#e1e0db`): Selected surface, tertiary emphasis, deeper muted surface; implemented as `--surface-selected` / `--theme-surface-selected`
- Text / Foreground (`#26251e`): Primary text and icon color
- Muted Foreground (`rgba(38, 37, 30, 0.74)`): Secondary text and helper copy
- Soft Foreground (`rgba(38, 37, 30, 0.72)` light / `rgba(243, 239, 230, 0.7)` dark): Secondary labels and metadata; implemented as `--foreground-soft`. See Body text tiers
- Muted Foreground Tier (foreground 70% light / 60% dark): Lowest-emphasis body text; implemented as `--foreground-muted`. Not the same as `--muted-foreground`
- Border (`rgba(38, 37, 30, 0.12)`): Default border and divider tone
- Border Strong (`rgba(38, 37, 30, 0.2)`): Focused, active, or emphasized border
- Browser Overlay Loading Halo (`rgba(247, 247, 244, 0.8)` in light mode): Ambient glow behind embedded-browser loading feedback
- Browser Overlay Detail Surface (`rgba(247, 247, 244, 0.85)` in light mode): Inset support surface for technical detail inside browser overlay issue cards
- Success (`rgb(6, 95, 70)` on `rgba(16, 185, 129, 0.08)` in light mode): Positive state and successful completion messaging
- Unread (`#9fbbe0`): Fixed semantic accent for unread state, unread markers, and reading-context navigation
- Loading (`#9fbbe0`): Fixed semantic accent for indeterminate loading, startup progress, settings loading, and sync-progress bars; implemented as `--tone-loading`. Keep it separate from focus rings (`--focus-ring`) and border emphasis (`--ring`)
- Starred (`#facc15`): Fixed semantic accent for starred state, starred markers, and star-focused navigation

Unread and loading intentionally share `#9fbbe0`, but they must stay separate semantic roles. Use the role name, not the hue, to decide where the color appears.

Reserved feature accents (not used in core RSS screens; `Thinking` appears as a reference specimen in `UI Reference/Foundations Canvas`):

- Thinking (`#dfa88f`): Background processing or AI state in special components
- Grep (`#9fc9a2`): Search and indexing state
- Edit (`#c0a8dd`): Edit and mutation state

Color governance:

- If an existing semantic token can express a color, use the token instead of a literal value in code.
- If a repeated UI meaning needs a new color role, add it here and to the token layer before spreading literals in code.
- Unread and starred UI are fixed semantic roles. Define them in `DESIGN.md` and the shared token layer before using them in multiple components.
- Loading is a fixed semantic role for indeterminate progress feedback. Keep it separate from the focus ring token (`--focus-ring`), the border emphasis token (`--ring`), and from unread-reading context.
- Tag palettes and provider brand colors are exceptions and should be managed as central palettes, not mixed into the base theme colors.

Body text tiers:

Text on body surfaces (article list, article content, settings, dialogs, chips) uses these tiers instead of a hand-picked `text-foreground/NN` opacity.

- Contrast floor: every body text tier keeps at least 4.5:1 against every body surface it can sit on: `--theme-canvas`, `--theme-surface-1` to `--theme-surface-4`, `--theme-card` and `--theme-surface-selected`. Large or bold text gets no lower floor here. In light mode, 68% foreground is the lowest alpha that clears the floor on `--theme-surface-4`, so there is no tier between `--foreground-soft` and `--foreground-muted` worth defining.
- Non-text glyphs (icons, borders, decorative rules) are outside this floor and may keep a lighter opacity.
- Read rows are dimmed through the tiers, never through row-level opacity. In the article list, unread titles use `text-foreground`, read titles `text-foreground-soft`, and read rows that are dimmed (recently read, or archived with the dim preference on) drop their title and supporting copy to `text-foreground-muted`. Opacity (`opacity-50`) applies only to non-text parts of a dimmed row: the star glyph and the thumbnail. Selected rows are never dimmed and use `text-foreground-soft` for supporting copy.
- Define a new body text role here and in `src/styles/global.css` before using an opacity utility for it. When a body surface changes, re-measure every tier against it.

Link color:

- Links on body surfaces use one role: `--link` / `text-link` (primary mixed 60% into `--foreground`), with `--link-hover` / `text-link-hover` (50%) on hover. It keeps at least 4.5:1 on every body surface listed above (light 4.6:1, dark 5.5:1 at the lowest; hover 5.4:1 / 6.2:1). Raw `--primary` (3.1:1 on the canvas) is for fills, borders and the CTA, not for link text.
- Article body links (`--tw-prose-links`) and the `link` Button variant both use this role, so a link looks and reacts the same wherever it appears. Hover steps the color toward `--foreground`; the `link` Button also underlines on hover, and article links keep their resting underline.
- In forced-colors mode both tokens map to `LinkText`.

| Tier | Token / utility | Light | Dark | Lowest contrast across body surfaces (light / dark) | Use |
| --- | --- | --- | --- | --- | --- |
| Primary | `--foreground` / `text-foreground` | `#26251e` | `#f3efe6` | 10.8:1 / 11.4:1 | Titles, body copy and sample reading text |
| Soft | `--foreground-soft` / `text-foreground-soft` | foreground 72% | foreground 70% | 5.1:1 / 6.4:1 | Secondary labels, descriptions and metadata |
| Muted | `--foreground-muted` / `text-foreground-muted` | foreground 70% | foreground 60% | 4.8:1 / 5.2:1 | Lowest-emphasis captions such as specimen section labels |

Sidebar text tiers:

Sidebar surfaces (reader sidebar, account pane, account switcher, settings navigation rail) use their own text tiers instead of the body tiers (`--foreground-soft` / `--foreground-muted`) or a hand-picked `text-sidebar-foreground/NN` opacity. The body tiers are measured against body surfaces, not sidebar surfaces.

- Contrast floor: every sidebar text tier keeps at least 4.5:1 against every sidebar background it can sit on: the idle sidebar, hover, pressed, focus, selected (`--sidebar-accent`, `--sidebar-selection-gradient`, `--surface-selected`), and the settings rail with its hover. Large or bold text gets no lower floor here.
- Non-text glyphs (disclosure chevrons, folder icons, drag handles, icon-only rail buttons) are outside this text floor and may keep a lighter opacity.
- Selected rows use `--sidebar-selection-muted` for secondary text; the tiers below are for idle rows and section chrome.

| Tier | Token | Light | Dark | Lowest contrast across sidebar backgrounds (light / dark) | Use |
| --- | --- | --- | --- | --- | --- |
| Primary | `--sidebar-foreground` | `#26251e` | `#efe8db` | 10.8:1 / 10.7:1 | Row titles and labels |
| Tertiary | `--sidebar-foreground-tertiary` | sidebar foreground 80% | sidebar foreground 74% | 6.4:1 / 6.6:1 | Section labels, row metadata, unread counts, account kind and last-synced time |
| Muted strong | `--sidebar-foreground-muted-strong` | `--foreground-soft` (72%) | `--foreground-soft` (70%) | 5.1:1 / 6.4:1 | Footer actions and sidebar nav counts |
| Muted | `--sidebar-foreground-muted` | sidebar foreground 70% | sidebar foreground 60% | 4.8:1 / 4.9:1 | Lowest-emphasis labels such as the unfoldered section label and empty-state copy |

Define a new sidebar text role here and in `src/styles/global.css` before using an opacity utility for it. When a sidebar background changes, re-measure every tier against it and keep the floor above.

## Typography

- Headline Font: platform-native sans UI stack, with `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI Variable Text, Segoe UI, Hiragino Sans, Hiragino Kaku Gothic ProN, Yu Gothic UI, Meiryo`
- Body Font: platform-native sans UI stack everywhere, including reading surfaces. Do not hard-code serif (`font-serif`, Mincho, Georgia) in components. The font-style preference offers only sans (default) and monospace
- Label Font: platform-native sans UI stack matching the headline stack
- Code Font: platform-native monospace stack, with `ui-monospace, SFMono-Regular, SF Mono, Cascadia Mono, Cascadia Code, Consolas, Menlo, Monaco, Liberation Mono, Courier New`

Role guidance:

- Headlines should feel compressed and engineered, using negative tracking at larger sizes.
- Body copy should feel calm and readable, using the sans stack with generous line height for longer reading.
- Labels should stay compact and restrained, using lighter weight and spacing rather than bold saturation.
- Technical moments should switch clearly into monospace.

App UI & reading hierarchy (desktop and mobile app surfaces):

| Role            | Font           | Size              | Weight  | Line Height    | Letter Spacing | Notes                                |
| --------------- | -------------- | ----------------- | ------- | -------------- | -------------- | ------------------------------------ |
| Body Reading    | System UI Sans | 19.2px (1.20rem)  | 500     | 1.50           | normal         | Reference reading scale              |
| Body Reading SM | System UI Sans | 17.28px (1.08rem) | 400     | 1.35           | normal         | Standard body text, descriptions     |
| Body Sans       | System UI Sans | 16px (1.00rem)    | 400     | 1.50           | normal/0.08px  | UI body text                         |
| Button Label    | System UI Sans | 14px (0.88rem)    | 500     | 1.00 (tight)   | normal         | Primary button text                  |
| Button Caption  | System UI Sans | 14px (0.88rem)    | 400     | 1.50           | 0.14px         | Secondary button label               |
| Caption         | System UI Sans | 11px (0.69rem)    | 400-500 | 1.50           | normal         | Small captions, metadata             |
| System Heading  | system-ui      | 20px (1.25rem)    | 700     | 1.55           | normal         | System UI headings                   |
| System Caption  | system-ui      | 13px (0.81rem)    | 500-600 | 1.33           | normal         | System UI labels                     |
| System Compact  | system-ui      | 12px (0.75rem)    | 400-500 | 1.33           | normal         | Chips, tags, notes, shortcut keys    |
| System Micro    | system-ui      | 11px (0.69rem)    | 500     | 1.27 (tight)   | 0.048px        | Uppercase micro labels               |
| Mono Body       | System Mono    | 12px (0.75rem)    | 400     | 1.67 (relaxed) | normal         | Code blocks                          |
| Mono Small      | System Mono    | 11px (0.69rem)    | 400     | 1.33           | -0.275px       | Inline code, terminal                |

Editorial / landing page display hierarchy (for `site/` and marketing-style surfaces, not desktop app chrome):

| Role            | Font           | Size             | Weight | Line Height  | Letter Spacing | Notes                                |
| --------------- | -------------- | ---------------- | ------ | ------------ | -------------- | ------------------------------------ |
| Display Hero    | System UI Sans | 72px (4.50rem)   | 500    | 1.10 (tight) | -2.16px        | Maximum compression, hero statements |
| Section Heading | System UI Sans | 36px (2.25rem)   | 500    | 1.20 (tight) | -0.72px        | Feature sections, CTA headlines      |
| Sub-heading     | System UI Sans | 26px (1.63rem)   | 500    | 1.25 (tight) | -0.325px       | Card headings, sub-sections          |
| Title Small     | System UI Sans | 22px (1.38rem)   | 500    | 1.30 (tight) | -0.11px        | Smaller titles, list headings        |

The reader's article body is the exception to Body Reading: `article-content-view.tsx` sets it to 1.02rem (16.32px), weight 400, line height 2rem, and it scales with the `font_size` preference. Raising it to Body Reading would enlarge every article by about 18% at the default size, so change it only after comparing real articles on screen. The values live in the reader typography tokens `--reader-article-body-size`, `--reader-article-line-height`, `--reader-article-measure` (72ch), and `--reader-article-media-measure` (56rem) in `src/styles/global.css`.

Implementation tokens: System Caption (13px) is `--font-size-sm`, System Compact (12px) is `--font-size-xs`, and System Micro (11px) is `--font-size-2xs`, all defined in `src/styles/global.css`.
Use them as `text-(length:--font-size-sm)` / `text-(length:--font-size-xs)` / `text-(length:--font-size-2xs)`; a `text-` prefixed custom name is treated as a color by `cn`.

Row title exception: the subscriptions list row title (`src/components/subscriptions-index/subscriptions-list-row.tsx`) uses `text-[0.95rem]` (15.2px). No `--font-size-base` token exists between System Caption (`--font-size-sm`, 13px) and Body Sans (16px), and the smaller token would drop the row title below its hierarchy. Keep the literal there until a base token is defined.

Typography principles:

- Desktop-app UI should prefer platform-native font rendering for settings, navigation, forms, dialogs, and dense controls.
- Do not use serif in app UI or reading surfaces by default. Validation, error, metadata, and descriptions all use the sans stack. There is no serif font-style preference; saved `serif` values migrate to `sans_serif`.
- If a custom brand font is needed, bundle it explicitly and limit it to large headings or marketing-like moments instead of core app chrome.

## Elevation

This system is low-elevation by default. Depth comes first from tonal surface shifts and warm borders, then from large-blur atmospheric shadows when emphasis is necessary.

Shadow philosophy:

- Borders should feel organic and warm, ideally using oklab-derived or warm-brown alpha values.
- Elevated surfaces should blur broadly and softly instead of casting short, sharp shadows.
- Flat and border-led surfaces are preferred for most reading and settings interfaces.

Elevation scale:

The shadow values are owned by `--shadow-elevation-1` through `--shadow-elevation-3` in `src/styles/global.css` (light, dark, and `none` under forced colors). The table names the role of each token, not its value.

| Level         | Token                  | Use                                                                            |
| ------------- | ---------------------- | ------------------------------------------------------------------------------ |
| Flat          | None                   | Page background, text blocks                                                   |
| Border        | `--border`             | Standard card/container border                                                 |
| Border Strong | `--border-strong`      | Emphasized borders, active states                                              |
| Elevation 1   | `--shadow-elevation-1` | Resting buttons, inputs, and select triggers; tooltips; passive cards          |
| Elevation 2   | `--shadow-elevation-2` | Floating surfaces such as select popups, the account switcher menu, and toasts |
| Elevation 3   | `--shadow-elevation-3` | Dialogs, the command palette, context menus, and the settings shell            |

## Components

### Primitives and Actions

- Primitive Ownership: Use Base UI as the runtime primitive layer for shared UI wrappers. Keep shadcn as recipe, CLI, style preset, and registry infrastructure rather than as the runtime owner. Keep `cmdk` as the dedicated command palette and accessible command UI library; transitive Radix packages that remain through `cmdk` are an accepted dependency residue, not a removal target for Base UI runtime cleanup.
- Buttons: Primary buttons use a warm surface fill with dark text; secondary and tertiary actions rely on surface tone, border contrast, or transparent warm overlays. Shared action buttons use `rounded-md` so input, select, and button controls read as one family inside forms and settings panels. Form action pairs share height, minimum inline size, padding, radius, and group rhythm; on desktop the secondary cancel action precedes the trailing primary submit action. A shared family does not require identical fill: the cancel action stays outline or otherwise quiet while submit carries the primary surface. Hover states often shift text toward the tertiary accent (`#cf2d56`) rather than increasing fill saturation.
- Copy Actions: When copy is embedded in or directly attached to an editable input, keep the action large enough to feel like part of the field control. When copy is a standalone support action beside read-only text, keep the visual button compact and quiet while preserving the parent row's control rail and vertical rhythm.
- Utility Icon Actions: Compact icon-only support actions in desktop chrome should rest in a borderless, transparent ghost state. In sidebar headers, article toolbars, browser-overlay rails, and similar utility-action strips, express affordance through hit area, icon contrast, and hover text/icon tone rather than a hover background wash. Do not make ghost buttons "float up" by revealing a filled rounded rectangle on pointer hover. Selected or toggled states should step up through semantic icon/text tint first; add tonal fill only when the active state is a meaningful emphasis that must compete with nearby content. Do not turn a baseline state such as read/default/closed into a filled selected surface just because the control has `aria-pressed`. Use semantic icon tint only when the state itself is semantic, such as starred or unread. Keep focus as a separate layer so keyboard emphasis is clearer than selected state.
- Mobile Toolbar Actions: On small screens, top-toolbar support actions should not let a persistent outline become the dominant visual signal. Default to borderless or `border-transparent` icon buttons, keep the tap area at or above the mobile minimum, and express state through tone, state-layer fill, text contrast, and focus treatment before introducing a visible border. If a selected or focused state needs an edge, keep it quiet and temporary rather than treating it as the resting style.
- Inline Action Progress: For short actions such as "Sync now", express progress on the triggering button itself (spinner plus in-progress label while running, then a brief success check) instead of adding a separate progress card or indeterminate bar that cannot report real progress. Reserve progress bars for long operations that can report measurable progress.

### Inputs, Filters, and Selection

- Inputs and Forms: Inputs should stay neutral and legible, with warm borders and a restrained focus treatment. Prefer border emphasis (`--ring`) and the muted blue-gray focus ring (`--focus-ring`) over saturated primary-orange rings; primary is too CTA-like for routine text-editing focus. Text selection should use the dedicated softer selection token (`--text-selection`) rather than `primary`. Shared input-like primitives use `rounded-md`; switches remain `rounded-full`.
- Chips and Tags: Secondary and filter chips should read as pill elements by default. Use full-pill radius, muted warm surfaces, and restrained text contrast. Selected chips deepen through surface tone before introducing stronger chroma. In dense workspace toolbars and cleanup-style filter clusters, compact filter chips may step down to `rounded-md`, and their count badges may step down again to `rounded-sm` so the controls feel more editorial and less soft.
- Mobile Filter Controls: On small screens, filter and segmented controls should usually keep their resting state transparent or only lightly surfaced. Keep the outer hit target comfortably sized, but let the visible selected surface live on a smaller inner label pill when the control sits in compact reader or toolbar chrome. Use tonal fill, text emphasis, and semantic accenting for the selected state, and avoid making every option look like a boxed button at rest. Desktop treatments with stronger borders, shadows, or label density should not be mechanically scaled down into mobile chrome.
- Article List Filter Selection: Move only the selected background between filter buttons, resizing it to the destination pill while keeping the existing selected surface color and radius. Keep labels and icons fixed in place and update their selected semantic colors immediately; retain keyboard activation and switch the background instantly under reduced motion.
- Dense Names: User-created feed, folder, account, and tag names in dense lists should live inside a `min-w-0` row region, cap at the available row width, and truncate with ellipsis instead of pushing action controls. Use `dir="auto"` on the visible name. Pointer tooltip/title may expose the full display name when the value is a user-created name; do not use that policy for URLs, tokens, paths, or other privacy-sensitive values.

### Containers, Navigation, and Media

- Cards and Containers: Use warm cream surfaces, a warm border ring, and border-led separation by default. Shared section and info containers use `rounded-md` so structural surfaces stay on the same baseline as settings-form controls unless a shell role explicitly needs a larger frame. Elevated cards may use `--shadow-elevation-3`.
- Lists and Navigation: Lists should separate items through tone and dividers rather than heavy blocks of accent color. Navigation and tab treatments should feel clean, compact, and editorial rather than dashboard-like. Smart views, context strips, filter chips, and article state icons may use the fixed unread/starred semantic colors, but the color should usually appear as icon tint or a light surface wash rather than a solid block.
- Media and Preview Surfaces: Code or browser previews may use darker surfaces, but they should still feel framed by warm borders and integrated into the cream-based system rather than floating as disconnected black panels. Embedded browser/WebView chrome should keep app-owned header height, safe lanes, and icon centering consistent across browser preview and native runtime; platform titlebar or traffic-light reserves should not leak into browser-mode mock geometry.
- Feed Favicons: Respect the appearance setting that disables favicon display before rendering. When enabled, try the feed's own `icon_url` first, then the external favicon lookup when eligible, and fall back to the first grapheme of the feed title when no image resolves or offline; apply grayscale only to successfully resolved images. Network and privacy constraints (private/local host exclusion, `referrerPolicy="no-referrer"`, no custom user-agent, and failure caching) are owned by [docs/feed-content-privacy.md](docs/feed-content-privacy.md).

### Article Body Image Preview

- Only images embedded in the article body open the preview; the decorative hero thumbnail is not an interactive trigger. Body images keep their accessible names and privacy attributes, and focusable images use the standard focus-ring token without changing article block order or text fingerprints.
- Pointer click and keyboard activation open an in-app modal preview from the image's source rectangle. A linked body image uses the same plain click and Enter path for the preview; modifier-click and middle-click keep the existing link routing, and the preview provides an explicit action that opens the original link through the reader's link routing.
- The preview preserves the image aspect ratio, fits within the viewport, closes from its close button or Escape, and returns focus and the article scroll position to the source. Its enter and exit animation uses the source rectangle as the origin, keeps motion subtle, and returns to that rectangle on close.
- Under `prefers-reduced-motion`, the image preview removes source-to-center movement, scale, and tilt and keeps only a short opacity cross-fade using the popup motion tokens, without changing the global popup rule.

### Settings and Workspace Panels

- Settings Forms: Treat settings pages as desktop-app settings panels, not generic web forms. The canonical row is a stable left label column plus a stable right control column. Controls in one dialog or form group should share a single visible start and end rail across composite input-and-action controls, selects, and conditional follow-up inputs. Invisible button padding or local margin compensation may enlarge a hit area, but must not shift those visible content edges. Long controls may cap their width instead of stretching edge-to-edge, but compact controls must still live on the same control rail rather than floating at arbitrary intermediate positions. Do not let compact controls such as switches force natural one-line setting labels to wrap while there is unused horizontal space in the row; keep those desktop labels on one line unless the available content lane is genuinely too narrow. Explanatory or safety copy inside settings should not sit as a centered prose block between controls. Treat it as part of the same row-group language: a short lead line followed by compact divided rows, numbered confirmations, or label/detail rows when the content asks the user to verify steps. The desired rhythm is: section gap first, then heading-to-first-row gap, then a consistent row cadence, with a fixed label-to-control column gap.
- Entity Edit Dialogs: Order content by user intent: mutable settings first, quieter read-only reference information second, and destructive actions last. Keep reference information available through a compact disclosure group when it would otherwise compete with editable controls. Separate destructive actions with spacing or a divider, pair them with concise consequence copy, and keep the action visually compact rather than stretching it across the control rail. Destructive actions that remove user data must open a focused confirmation step instead of executing directly from the editor.
- Settings Borders and Shadows: Settings should follow a low-wire desktop preferences model, closer to Inoreader-style grouped preferences than card-heavy web forms. The outer modal shell may carry the visible frame and ambient shadow, but the content pane should avoid repeated card outlines. Right-pane settings should read as section label plus a quiet rounded row group: group separation comes from surface tone, row cadence, and subtle internal dividers, not from heavy outer borders around every section. Use `--settings-shell-divider-border` for shell/header/nav and row dividers, `--settings-shell-section-border` only as a nearly invisible group edge, and `--settings-shell-control-border` for controls that still need a boxed affordance. Use `--settings-shell-shadow` for the outer modal shell; keep `--settings-shell-section-shadow` and `--settings-shell-control-shadow` very quiet or none so sections, selects, shortcut key badges, and content/header action buttons do not compete with the shell. Settings scroll affordances must not create a per-page shadow mismatch: do not add a top fade or header drop shadow only when content overflows. If scrolling needs an affordance, keep it at the trailing edge or use the existing divider so tag, shortcut, and account pages share the same header depth. Avoid arbitrary per-section shadows or stacking multiple adjacent borders where a single divider or tonal group can carry the separation.
- Settings and Review Hierarchy: In settings and feed-cleanup style workspaces, the outer shell should read as framing, account/status subsections should sit one tonal step quieter than the active editing surface, and only the primary next action should get the strongest emphasis. Avoid letting navigation rows, passive summary cards, or repeated outline buttons compete with the main review action.
- Low-Wire Detail Panels: Subscription review and other dense detail panes should share the same low-wire language as settings. The pane frame may define the region, but inner detail content should avoid nested card outlines around every fact. Prefer a quiet grouped surface using `--workspace-low-wire-group-surface`, near-invisible section edges with `--workspace-low-wire-section-border`, and row dividers with `--workspace-low-wire-divider`. Metrics should read as a row group or divided grid instead of separate mini cards. Action bars should use `--workspace-low-wire-action-surface` and no extra shadow unless they are floating above scrollable content.
- Dense Workspace Hover: In subscriptions, cleanup, settings, and other high-density workspace panels, hover feedback should stay geometrically stable. Prefer tone, border, text, and shadow changes over hover lift so repeated rows do not shimmer, feel nauseating, or clip against nearby edges.
- Settings Unsaved Changes: While a settings editor holds unsaved edits, show a bar pinned to the bottom of the settings content pane (outside the scroll region) with a short status line ("You have unsaved changes") and the form action pair: the quiet discard action precedes the trailing primary "Save & test connection" action. The bar appears only while edits exist and stays reachable regardless of scroll position. A FreshRSS account pane keeps its own bar in the same position at all times instead: with no edits it offers only "Check connection", and with edits it switches to the status line and action pair; the mode stays fixed while a check is in flight so buttons do not jump under the pointer. Do not lock navigation or show a separate lock message for dirty state; only a save that is actually in flight may disable leaving.
- Changed Field Highlight: Mark each edited input with the changed-field border token (`--settings-field-changed-border`) plus a small dot indicator with an accessible "Changed" label beside the field label. Clear both as soon as the value returns to its saved state, so the highlight always reflects the real diff rather than "touched" state.
- Leave Confirmation: Leaving settings with unsaved edits (close button, Escape, outside click, switching category or account, add account) opens a confirmation dialog titled "Save your changes?" with Cancel, Discard, and the trailing Save, in that source and Tab order, following the Confirmation Dialogs and Confirmation Actions rules. Save uses the default (primary) button variant and appears only when every edited entry has a save action. When Save is shown, initial focus goes to Save. When it is not, the dialog shows only Cancel and Discard, and initial focus goes to Discard. Escape or outside click inside the confirmation means Cancel and returns to the editor with the edits intact. If saving or its connection test fails, close the confirmation and keep the user on the edited screen with the error visible instead of navigating away.

### Dialogs and Toasts

- Dialog and Popup Shells: Dialogs, command palettes, and other popup shells should use named scrim roles from the token layer instead of ad hoc alpha literals. Use the standard dialog scrim for modal separation and the readable scrim only when the content behind the popup needs to stay legible as a softened surface instead of falling into darkness.
- Confirmation Dialogs: Build the hierarchy from a compact semantic icon badge beside a visible left-aligned title, followed by one visible secondary description. Do not duplicate visible copy with hidden or `aria-hidden` text; the title and description remain the dialog's accessible name and description.
- Confirmation Actions: Keep cancel first in source and Tab order, styled with the outline variant like form cancel actions, then place the compact tonal confirmation action at the trailing edge. Use the shared multiline Button size for both controls, keep an 8px gap, and allow labels to wrap and the group to reflow in narrow viewports without stretching desktop actions to full width. Place hold-to-confirm guidance below the action group.
- Confirmation Semantics: Warning and destructive badges and actions use their existing semantic state tokens, with icon or text communicating meaning in addition to color. Confirmation dialogs use the readable scrim when background context should remain legible; do not change the global dialog preset for this local need.
- Toast and Banner Actions: Informational toasts with a single optional action may align the action label optically with the message text edge, using tone (primary text vs soft text) for hierarchy. Toasts that present a decision (two actions, e.g. restart now / later) use the form action-pair pattern instead: actions sit right-aligned in a trailing row, share height, minimum inline size, and `rounded-md`, with the quiet secondary (outline) preceding the trailing primary. Offer exactly one dismiss affordance: when a secondary action already dismisses (e.g. "Later"), omit the corner ×; keep the × only for toasts without an explicit dismiss action. Reserve primary orange fill for the single CTA in the toast. In `ToastData.actions`, list the primary action first and the dismissing action last; the view handles visual ordering.
- Toast Severity: Error and warning toasts mark their severity with a state-token border and a leading icon, so the meaning never rests on color alone; the primary orange is not used for severity. Info, success, and unspecified toasts keep the neutral border and no icon. Severity changes only the look: screen-reader announcement stays polite. Where a failure may appear is set in Failure and Status Messages.

## Layout Principles

### Spacing System

- Base unit: 8px
- Fine scale: 1.5px, 2px, 2.5px, 3px, 4px, 5px, 6px for micro-adjustments
- Standard scale: 8px, 10px, 12px, 14px
- Extended scale: 16px, 24px, 32px, 48px, 64px, 96px

### Grid and Container

- Landing/documentation surfaces (`site/`): max content width approximately 1200px, centered single-column hero sections with generous vertical space, and 2–3 column feature grids
- Desktop app layouts: sidebar and settings surfaces keep warm section separation without harsh visual breaks
- Settings content pane. Use the full width of the content pane for categories, nested lists, account details, and both steps of account creation. Keep the same outer edges as users switch pages or reveal sections. Use 1.25rem of horizontal padding, increasing to 1.5rem at the small breakpoint. Keep any width cap for an individual field or explanatory text inside its group.
- Settings page heading. Keep one left-aligned page heading above the scrolling body. Align it with the outer edge of the first group or ungrouped field. Card density changes only the spacing inside the card. Keep the heading row at least 4rem tall. Use a medium-weight 22px title, increasing to 24px at the small breakpoint. Let long names wrap. Place explanatory text at the start of the scrolling body.
- Settings section columns. Keep lists, sequential forms, and detail editors in one column. Independent groups may use two equal columns with a 1rem gap when the body has at least 45rem available after padding and scrollbar space. Below that width, stack the groups. Decide the label and control layout separately for each row.
- Settings actions. Place page-wide actions at the trailing edge of the heading row. When space runs out, wrap them onto a second line aligned to the same edge. Put Back and Add at the start and end of the first body row when present. Keep row actions with their controls. Align a pinned page footer with the outer content edges and a detail footer with its group's controls. Reserve matching scrollbar space for the header, body, and footer, even when the list is short.
- Desktop settings forms should use a stable two-column grid: a fixed or semifixed label column on the left and a right control column with a shared endpoint.
- In settings-style forms, the control column should feel like one rail. Wide controls may stop short with a max width, but compact controls should still align to that same rail.
- Settings form rows should switch to the two-column label/control rail only when the row's container has enough room. Narrow settings cards and constrained Storybook fixtures should keep controls stacked instead of forcing a desktop rail from viewport width alone.
- In settings rows, place an info control immediately after its label on the same title line, keep a short summary visible below, and reserve the trailing rail for the setting control. Put longer static help in a portal popover so opening it does not move form fields or action footers.
- When several toolbar settings share one explanation, show that label once in the trailing column or group heading instead of repeating it beside every switch.
- Icon-led action rows in settings should use the shared settings row primitive for label, icon, divider, and control alignment. Destructive compact actions should use a labeled icon-only danger button rather than a local text button when adjacent settings surfaces already use icon actions.

### Failure and Status Messages

- An important failure is one that needs the user's action or affects the state of saved data.
- Keep errors, status, validation, and essential irreversible-action or security warnings visible in the form even when a help popover explains them in more detail.
- Show a message next to the operation or target it describes. Put input errors directly under the field, and keep an error that needs the user's action in its section instead of auto-dismissing it. When a failure has a place on screen, a toast is a supplementary notice and must never be the only place an important failure appears.
- Put supplementary explanation in the info popover, but keep the current state, the required action, and important warnings in the form.
- Write a failure so it separates what happened, what it means for saved data, and what the user can do next, and offer the next action that fits the cause beside the message. Treat a user cancellation as distinct from a failure: say it was canceled and never retry it automatically.
- When the next action is a retry, a failure that has a place on screen carries it in a callback on the banner inside that section, or an existing action on the same row serves as the retry. Only a failure with no place on screen gets the retry as a toast action button. Never offer both for the same failure.
- Name the cause instead of one generic "failed": a read failure, a write failure, a user cancellation, an OS denial, and a result that could not be verified each get their own wording, because the cause, the state of saved data, or the next step may differ. Say only what the cause supports, and do not imply a different outcome for saved data when the state is the same. In new or reworked copy, state the cause first. Embed the redacted detail string only for errors that cannot be classified and for validation errors, and do not rewrite existing copy in bulk; align it when its screen is next touched.
- Give a failure with no place on screen (a global action, an app restart) a persistent error toast that does not auto-dismiss, since the toast is then the only place it can appear. Every other error toast keeps the default auto-dismiss. An existing no-place error toast that still auto-dismisses (the Tauri event listener failure toast, for example) is aligned the next time its code is touched, not in bulk.
- In the settings Data screen, show a failure of a row operation in that row's banner. Information kept only for classification and logs is not a place to show a failure. If a startup-blocking path later needs a screen, decide its recovery presentation again then.
- Name the credential store the way the active platform does: "Keychain" (ja: キーチェーン) on macOS, "Windows Credential Manager" on Windows, "the OS credential store" on Linux and unknown platforms, and "the local credentials file" in local-file mode (the `credential_store_name` locale keys own the exact wording). The credentials are the data; the store is where they live, so write "credentials" (ja: 認証情報) only for the data, never as the name of the store. The one exception is the English local-file name above, which the locale defines with that word.
- Keep an unresolved problem reviewable by returning to the screen it belongs to. Never show secret values or raw diagnostic logs in a message.

### Whitespace Philosophy

- Warm negative space should feel cozy rather than sterile
- Dense typography should be balanced by generous surrounding margins
- Section separation should usually come from tone and space rather than hard dividers

### Layout Stability

- Important workspace layouts should keep their geometry stable as state changes. Selection, filtering, loading, and bulk-action states should usually swap content within an existing rail instead of inserting a new structural row that pushes the main list or detail view.
- In navigation rails and settings sidebars, selected and focused rows should keep the same outer geometry as idle rows. Prefer inset strokes, inner shadows, or overlaid indicators over borders or rings that change the row's occupied size.
- When a screen needs contextual controls such as bulk actions, filter summaries, or status messaging, prefer a persistent control rail with quieter empty or disabled states over a panel that appears and disappears. The user should feel that the interface is changing emphasis, not reflowing underneath them.
- Distinguish the content edge from the scroll edge. The right edge of cards, list rows, headers, and control rails should align to one shared content endpoint, while scrollbar gutter and overflow clearance should be handled as a separate lane rather than by ad hoc padding nudges.
- Border and divider responsibility should live in one place. Avoid combining a section border, an inner scroll lane, and last-mile padding adjustments in a way that creates double lines or drifting endpoints.
- Numeric badges, counters, and rapidly changing labels should avoid jitter. Reserve enough width, use tabular figures when repeated values update in place, and keep local state changes from changing surrounding alignment. In navigation rails, counters should right-align within a shared trailing rail so the last digit defines the column.
- Section disclosure chevrons that visually pair with navigation counters should align to the counter column by its right edge, not merely by the surrounding element box. First align section headers and row containers to the same right content endpoint across densities (including the scrollbar lane), then align the chevron glyph's visual right edge with the final digit's right edge. The icon-only translate that compensates for SVG internal padding (for example `translate-x-[3px]` in `SidebarSectionToggle`) is the only allowed optical correction; do not tune container padding per icon to compensate.
- Search, filter, and empty-state cards should reserve stable text areas when an action sits directly below variable copy. Prefer minimum heights that cover common two-line titles and descriptions so nearby actions stay aligned as queries, filters, and localized text change.
- Reader passive cards that serve the same "nothing selected / nothing matched / selection summary" role should share one surface treatment instead of mixing local gradients and detail-panel fills. Keep their background, border strength, radius, and shadow aligned through a shared component or shared class before adding feature-local decoration.
- Motion and feedback should reinforce continuity. Prefer opacity, tone, border, and transform changes over height or position changes that cause reflow, especially in dense workspace panels and two-pane review layouts.
- In dense workspace panels, avoid compound hover motion. Do not stack row lift, card lift, and icon scale on the same interaction unless a component is intentionally special and documented as such.
- Quiet empty states and selection-summary cards use optical centering rather than mathematical centering, owned by shared shell rules rather than feature-local nudges:
  - On desktop layouts (`wide` and `compact`), the default list-empty card and the selection-summary card share one computed top anchor derived from the visible list/content body viewports, so neither pane's anchor depends on the other pane's item count or on either card's content height. When a card cannot fit under that shared anchor, only that pane falls back to a top-flush position so scrolling still reaches the rest of the content (an intentional per-pane exception to strict geometry stability).
  - Other passive cards (setup, hidden, search-empty detail states) keep shared named translate-based offsets calibrated for surrounding chrome (for example, a smaller upward offset in the list pane to account for its sticky search header) so visible top edges align when cards sit side by side.
  - Mobile (`mobile` `layoutMode`) keeps its centered/offset presentation.
- Reader passive cards and empty states share their entrance as well as their surface. The list pane's empty states (including the first-run state) and the detail pane's empty and selection-summary states arrive through the shared content-swap motion (`motion-content-swap`) instead of feature-local animations, so moving between states reads as one surface swapping its content.

### Border Radius Scale

Radius comes from the Tailwind `rounded-*` utilities, whose values are owned by `--radius` and `--radius-sm` through `--radius-4xl` in the `@theme` block of `src/styles/global.css`. Do not copy the values here.

| Utility                  | Use                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `rounded-sm`             | Compact details inside a control, such as select items, skeleton placeholders, and compact filter count badges         |
| `rounded-md`             | Shared controls, buttons, inputs, selects, checkboxes, icon toolbar buttons, section/info containers, and dialog icons |
| `rounded-lg`             | Sidebar rows (feed, folder, tag, smart-view rows, section toggles) and standalone framed icon toolbar wrappers         |
| `rounded-xl`             | Dialog, form dialog, and settings modal shells; the account switcher menu                                              |
| `rounded-2xl` and larger | Confirmation dialogs, the command palette, and context menus                                                           |
| `rounded-full`           | Pills and switches                                                                                                     |

The scrollbar thumb in `src/styles/global.css` (`3px`) is the only production stylesheet exception using a small px radius literal. Production UI components use Tailwind radius utilities rather than px literals (the dev-only debug HUD frame is an accepted non-production exception).

Surface governance:

- Reusable surfaces should go through shared primitives before introducing feature-local radius rules.
- Shared segmented controls, toggle groups, and radio-like choice chips use `rounded-md` in settings-form contexts unless a pill treatment is explicitly documented for that component family.
- Dense workspace filter chips may use `rounded-md` (with `rounded-sm` inline count badges) when a full pill feels too soft for the surrounding UI.
- `rounded-xl` and larger are reserved for distinct shell roles, not standard cards or section containers.

### Shell Roles

- Shell roles are the app-level outer frames that contain the inner section containers.
- Use them for left rail shells, main content shells, dialog shells, context menus, command palettes, and other workspace-level surfaces that frame a screen.
- Shell roles may use `rounded-xl` and larger radii and slightly stronger ambient separation than section containers, but they should keep the same warm surface language.
- Section containers remain the inner structural units. Keep their `rounded-md` baseline and do not reuse shell-level framing language on them.
- In Storybook shell examples, treat the outer frame as the reusable shell pattern; the inner dialog or menu body may still use a smaller radius and should not be copied as the shell.

## Interaction and Motion

### Hover States

- Ghost utility buttons shift icon/text tone on hover without adding a hover background.
- Filled and bordered buttons may shift text toward the tertiary accent (`#cf2d56`) on hover when the action needs more emphasis.
- Links step from `--link` to `--link-hover` (toward foreground, keeping the contrast floor) and may add underline emphasis; see Link color
- Cards intensify shadow or border contrast subtly rather than jumping in scale
- Dense workspace rows and summary cards should default to non-lifting hover treatments. If hover needs stronger emphasis, increase border or surface contrast before adding translate or scale.
- Semantic state buttons (warning / danger / success surfaces) must still give hover feedback: keep the semantic hue and step the surface up via the paired `--state-*-surface-hover` token (border mixed into surface). Never pin hover to the resting surface color, and never swap to a neutral hover tone that loses the semantic meaning.

### Focus States

- Keyboard focus is drawn by one specification: `focus-visible:ring-2 focus-visible:ring-focus-ring`. The ring is 2px wide and uses the opaque `--focus-ring` token (`#61758b` light, `#8fa5bb` dark), a restrained muted blue-gray. Do not apply an opacity modifier to it and do not vary the width (`ring-3`, `ring-[3px]`). A translucent ring composites down to about 1.2:1 against the page; the opaque token keeps at least 3:1 (WCAG 1.4.11 non-text contrast) on every surface it sits on.
- `--ring` stays a soft, translucent token for border emphasis (`focus-visible:border-ring`) on bordered fields. Where the control has a border, pair the ring with that border emphasis.
- The same rule applies to `has-[:focus-visible]:` (wrapper surfaces), `peer-focus-visible:` and `outline` focus on scroll regions (`outline-focus-ring`). The destructive button and destructive actions use `ring-destructive`, opaque, as their deliberate semantic variant.
- Components use the tokens and do not hard-code a focus color. A control that shows focus through background and text color instead of a ring is a deliberate exception: sidebar footer actions, account switcher menu rows and the borderless icon-toolbar variant set `focus-visible:ring-0` and carry their own indicator, and the dev-only debug HUD keeps its own on-dark treatment.
- Do not choose the primary orange as a component's own focus color, and do not leave the browser's default vivid blue ring in place.
- Loading (the progress blue) and ring (focus) are different roles. Do not borrow one for the other.
- High-contrast and forced-colors modes redefine the same tokens in `src/styles/global.css` (a primary-tinted ring, or the system highlight color). Components keep using the tokens and do not special-case those modes.

### Accessibility Baseline Checklist

Use this checklist for reader, settings, and subscriptions manual/a11y smoke before changing implementation. If a check fails, split the implementation fix into a separate task instead of broadening the review pass.

Reader:

- Landmark structure: the sidebar owns one labeled navigation landmark; the article list and article content remain distinguishable panes with stable headings or accessible labels.
- Focus visible: sidebar rows, article rows, footer tabs, toolbar buttons, and reader controls must show keyboard focus without changing row geometry. Selected state and focused state must remain visually distinct.
- Status and progress: loading, sync, read/unread, starred, account retry, and browser-preview warning states must include text or accessible labels. Do not rely on hue alone.

Settings:

- Landmark/dialog structure: the settings modal keeps one clear dialog title, a navigation rail for categories/accounts, and one active content heading.
- Focus visible: close, nav rows, account rows, form controls, selects, switches, destructive actions, and compact utility actions must expose a visible keyboard focus treatment.
- Status and progress: loading bars, lock messages, database/export state, account connection/sync state, and validation/error states must have text labels or descriptions in addition to tone.

Subscriptions:

- Landmark structure: the workspace header, summary filters, subscription inventory, and detail pane must each have a clear heading or accessible label that identifies the current region.
- Focus visible: summary cards, group disclosure buttons, subscription rows, decision actions, and management actions must expose keyboard focus without layout shift.
- Status and progress: review/stale/no-unread/no-star statuses, unread counts, latest-article metadata, reason tooltips, and empty states must include visible text or accessible labels. Color-only status is not allowed.

Manual/a11y smoke:

- Keyboard through each screen with `Tab`, `Shift+Tab`, and the screen's documented arrow-key behavior. Confirm every reachable control has visible focus and hidden panes do not receive focus.
- Inspect landmarks/headings with the browser accessibility tree or a screen reader rotor/landmark list. Confirm region names are understandable without visual context.
- Check status states in light/dark, `prefers-contrast: more`, and `forced-colors: active`. Token-owned roles for focus rings, borders, selected rows, disabled controls, semantic state surfaces, and browser-overlay chrome must stay distinguishable without component-local color literals. Any state that becomes color-only should be filed as a separate implementation task.
- Smoke dense reader/settings surfaces at narrow width with 125%, 150%, and 200% text scaling or browser zoom. Article toolbar labels, sidebar/feed rows, tag chips, settings rails, form labels, and action buttons should truncate, wrap, or scroll inside their content lane instead of overlapping adjacent controls.
- Inventory compact pointer targets before changing density. Reader toolbar icon actions should keep a larger mobile hit area and a compact desktop hit area; feed tree rows and leading row controls should use the sidebar density tokens; tag chip remove controls are compact inline dismiss affordances and need visible focus plus adjacent chip padding if they stay below the full row target.

### Transitions

- Color transitions: 150ms ease
- Shadow transitions: 200ms ease
- Transform feedback should remain subtle

### Easing Selection

- The shared easing tokens are not interchangeable. Pick by what the motion has to communicate, not by whichever token is nearest.
- `--motion-ease-standard` and `--motion-ease-emphasized` are entrance curves: both spend most of their progress in the opening moments so an arriving element lands quickly and settles. Measured on a 36px row over 180ms, the two are effectively the same curve — 14.5px and 14.2px remaining at 30ms — so swapping one for the other is not a way to change how a transition reads.
- A collapse or fold of an element that leaves the tree needs a curve that starts slowly, otherwise the element is perceptually gone before the fold is legible and the motion reads as the same abrupt removal it was meant to replace. `--motion-ease-collapse` exists for that case; the same measurement leaves 32.9px at 30ms. A disclosure section that opens and closes in place is not that case: it keeps the standard curve in both directions, as the disclosure rules below describe.
- Introduce a new easing token only when an existing one cannot express the intent, and record the intent at the token rather than at one call site. Do not inline a `cubic-bezier()` in a component.
- Keep a departing element's opacity on the same curve as its size. Fading faster than the fold hides the motion that explains where the element went.

### Compact Action Feedback

- Small icon-only actions should acknowledge accepted clicks with a short, restrained motion cue instead of feeling silent.
- Prefer a compact single-turn icon spin for accepted refresh-like actions where text feedback would otherwise be easy to miss.
- Differentiate intent by duration:
  - Accepted action: approximately 0.8-1.0s
  - Cooldown or temporarily unavailable retry: shorter acknowledgement, approximately 0.35-0.5s
  - In-progress state: continuous spin only while work is actually active
- These cues should feel mechanical and calm, not celebratory. They are confirmation, not decoration.
- Use this pattern for compact refresh and navigation controls such as sidebar sync and in-app-browser reload, back, and forward actions.

### Popup Enter and Exit

- Dialogs, overlays, menus, and popovers arrive a little more deliberately than they leave: use a longer enter duration and a shorter exit duration from the token layer rather than one symmetric value. Dismissal follows a decision the user already made, so it should clear the view quickly.
- Keep the enter and exit paths themselves symmetric. Only the duration differs; a surface must not leave along a different direction or origin than it arrived from.
- Under `prefers-reduced-motion`, pin translation and scale but keep a short opacity cross-fade. Reduced motion means a gentler transition, not an instant swap with no feedback.

### Destructive Hold-to-Confirm

- Destructive confirmation dialogs gate the pointer action behind a press-and-hold of about 2 seconds instead of a single click. Keyboard activation stays immediate so the gate never depends on key-repeat behavior.
- Progress feedback is a linear fill inside the action button that sweeps over the hold duration; an early release retracts quickly (about 200ms) from the current progress instead of snapping.
- Pair the gated action with a short static hint line under the button (for example "Press and hold to confirm") so the affordance is discoverable without motion.
- Under `prefers-reduced-motion`, keep the same hold duration but soften the fill into an opacity ramp; the gate itself is behavior, not flourish, and must not be removed.
- The hold timer and its CSS duration token must stay one value defined in the token layer, not duplicated literals.

### Loading Skeletons

- List surfaces that load asynchronously should show skeleton rows that match the real row geometry (leading dot, title line, meta line) instead of a centered loading card, so the loaded list does not reflow against the placeholder.
- Skeleton groups carry one accessible status label for the whole region; individual placeholder shapes stay `aria-hidden`.
- Skeleton fills use quiet warm surface tones from the token layer, one step apart for primary and meta lines, never saturated accents.

### Expandable Sections

- Section and sidebar disclosure patterns should feel calm and mechanical, not springy or theatrical.
- Use `--motion-ease-standard` for disclosure UI in both directions, with `--motion-duration-disclosure`, through the `motion-disclosure-*` classes in `src/styles/motion.css`. Do not inline a curve in a component.
- A disclosure section stays mounted and opens and closes in place, so it uses that standard curve both ways. A row that leaves the tree, such as a sidebar feed or folder row that is removed, collapses with `--motion-ease-collapse` and `--motion-duration-contextual` for both height and opacity (`motion-sidebar-row-collapse`).
- Chevron rotation, section header emphasis, and body reveal should complete together within the disclosure duration.
- Expandable content should prefer layout-safe reveal patterns such as `grid-template-rows`, opacity, and a small vertical translate instead of abrupt mount/unmount swaps when the component family benefits from continuity.
- Chevron icons should rotate to communicate state, but the motion should stay compact. A quarter-turn is preferred for collapsed side-rail toggles and folder rows.
- Revealed content should move only slightly. A small upward offset while collapsing is preferred over large slide distances.
- Hover lift on expandable headers or rows may use a 1px translate at most. Disclosure UI should suggest responsiveness, not float dramatically.
- Keep disclosure surfaces interactive only when visible. Collapsed content stays mounted for continuity but must be fully inert: pair `aria-hidden` with the `inert` attribute so hidden panels are excluded from pointer interaction, focus order, and the accessibility tree.
- Preserve semantic state while animating. Header buttons should continue to own `aria-expanded`, and the controlled region should be addressable via `aria-controls`.
- Respect `prefers-reduced-motion`: keep state changes functional, but remove or minimize transform and timing-based flourish.

### Theme Transition

- Theme changes should feel soft and atmospheric rather than flashy or theatrical.
- Manual theme changes from the sidebar footer toggle, Settings > Appearance, and the command palette theme actions (`set-theme-light`, `set-theme-dark`, `set-theme-system`) all use the same app-shell-level theme transition, in both light-to-dark and dark-to-light directions.
- Treat theme switching as one consistent, app-shell-level tonal shift across surfaces.
- The vertical wipe uses `--motion-duration-theme-wipe` (500ms) with `ease-in-out` so the new palette descends from the top over the old one; keep that slow, even descent rather than shortening it.
- The fallback paint transition uses the shared `--motion-duration-theme` value (180ms) with `--motion-ease-standard`; use smooth easing that feels editorial and restrained rather than playful or bouncy.
- When `document.startViewTransition` is available, mask the change with the vertical wipe (`vertical-wipe-transition` and the `vertical-wipe` keyframes) across the app. The built-in browser overlay keeps its separate theme-wipe behavior and uses the same `--motion-duration-theme-wipe` duration.
- When the View Transition API is unavailable or `startViewTransition` throws, fall back to a paint transition (`theme-transitioning`) for the shared `--motion-duration-theme` duration (180ms) on `color`, `background-color`, `border-color`, `fill`, `stroke`, `text-decoration-color`, and `outline-color` (not `box-shadow`). The fallback must not leave transition classes or timers behind.
- Switch immediately with no transition class or timer when `prefers-reduced-motion: reduce` is active, and when applying the persisted theme during initial load (startup or load fallback). Reduced motion applies even when the View Transition API is available.
- Rapid theme toggles resolve to the last selected theme; cleanup must not remove the class of a newer transition or leave a stale wipe/overlay.
- Avoid layout shifts, content movement, large transforms, blurs, zooms, or multi-stage reveals during theme switching; article and list scroll position and keyboard focus must stay unchanged.

## Responsive Behavior

### Breakpoints

The reader screen's responsive layout is chosen as a `layoutMode` by `resolveResponsiveLayoutMode` in `src/hooks/use-layout.ts`. The boundaries are `MOBILE_LAYOUT_BREAKPOINT_PX` and `COMPACT_LAYOUT_BREAKPOINT_PX` in `src/constants/ui-layout.ts`; do not copy the pixel values here. At or above the compact boundary, the `layout` preference chooses between `wide` and `compact`; `automatic` and `wide` resolve to `wide`. The subscriptions workspace is the exception: it shows only its content pane in every `layoutMode`.

| layoutMode | Selected when                                                                                    | Key Changes                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mobile`   | The viewport is narrower than `MOBILE_LAYOUT_BREAKPOINT_PX`                                      | One pane (sidebar, list, or content) fills the width and the panes slide between each other; no account pane                                        |
| `compact`  | Between the two boundaries, or at or above the compact boundary when the preference is `compact` | Sliding panes: sidebar with list, or list with content once the content pane is focused; sidebar and list keep fixed widths; account pane available |
| `wide`     | At or above `COMPACT_LAYOUT_BREAKPOINT_PX` unless the preference is `compact`                    | Sidebar, list, and content side by side (list and content only in browser mode); the sidebar and account pane open and close in place               |

### Touch Targets

- Buttons should maintain comfortable touch sizing
- Control heights follow one scale on fine pointers: text fields, selects, and buttons sharing their row are 32px, wide list-header search rows 36px, and compact settings actions 28px; menu and command rows are at least 32px under a 40px command search frame. Coarse pointers and the mobile layout raise these targets to 44px through the `touch` variant (`fieldControlSizeVariants`, `iconControlSizeVariants`). Confirmation actions use the standard button height as a minimum and grow for wrapped labels.
- Pill buttons should preserve tap-friendly proportions
- Navigation labels should stay readable at mobile sizes

### Collapsing Strategy

- Horizontal navigation may collapse to compact controls on mobile.
- Multi-column cards and preview panes collapse cleanly to a single stacked column in narrow viewports.
- Anchored help popovers cap their height to the positioner's available viewport space and scroll internally. Keep the scroll region keyboard reachable so users can read final instructions on short displays.
- Mobile settings navigation may collapse into more compact controls, but settings content should keep priority over navigation chrome so the first editable rows remain visible without excessive scrolling.
- Settings navigation density should preserve readable labels without stretching the rail. Keep selected, idle, and focused rows on the same outer geometry, and tune gaps or inset emphasis before increasing row padding.

## Do's and Don'ts

- Do keep the entire system warm-toned, using cream, brown, orange, gold, and muted semantic accents as the default language.
- Do use the existing semantic token layer when a background, border, text, or elevation role already exists.
- Do introduce new meaning-based color roles in the design system before duplicating literals in multiple components.
- Do keep corner language consistent: pills for chips and filters, `rounded-md` defaults for shared info cards, section containers, and buttons, and smaller radii only for compact utility details.
- Do treat mobile chrome separately from desktop chrome when density changes. Small-screen toolbar actions should usually become quieter, more icon-led, and less border-dependent than their desktop equivalents.
- Do maintain accessible contrast, especially for body text and interactive labels.
- Don't use pure white or pure black as primary surfaces unless a component explicitly needs a true contrast moment.
- Don't overuse the primary accent; reserve it for the most important action or highlight on a surface.
- Don't mix warm editorial surfaces with arbitrary cool gray or utility palette colors unless they are an approved semantic or exception palette.
- Don't treat tag colors or provider brand colors as theme colors; manage them as exception palettes.

## UI Reference Mapping

- `Typography` -> `UI Reference/Foundations Canvas`
- `Colors`, semantic surfaces, and feature accents -> `UI Reference/Foundations Canvas`
- `Inputs and Forms` -> `UI Reference/Input Controls Canvas`
- `Buttons`, `Utility Icon Actions`, `Mobile Toolbar Actions` -> `UI Reference/Button Controls Canvas`
- `Cards and Containers`, `Shell Roles` -> `UI Reference/Shell & Overlay Canvas`
- `Lists and Navigation` -> `UI Reference/Navigation & Collections Canvas`
- Dense workspace filters, action clusters, detail panels, and two-pane composition -> `UI Reference/View Specimens Canvas`
- Settings shell, category navigation, preference rows, and unsaved-changes footer -> `UI Reference/Settings Workspace Canvas`

## Appendix

### Exception Palettes

#### Tag Palette

Tags use a shared data palette rather than theme-base colors. These values are intentionally warm or muted so they sit inside the product without becoming competing brand accents.

- `#cf7868`: warm coral
- `#c88d62`: warm ochre
- `#b59a64`: muted gold
- `#5f9670`: muted green
- `#5f9695`: muted teal
- `#6f8eb8`: muted blue
- `#8c79b2`: muted lavender
- `#b97a90`: muted rose
- `#726d66`: warm gray

These colors currently appear in tag settings, tag rename flows, and the migration palette refresh. They should stay centrally managed and must not be mixed into the base `Colors` section.

#### Provider and Service Brand Accents

Provider and service icon backgrounds may use brand or near-brand colors as explicit exceptions:

- Local feeds: warm orange accent (`bg-orange-500` in current implementation)
- FreshRSS: `#0062BE`

`PROVIDER_ICON_BG_CLASS` in `src/components/shared/exception-palettes.ts` owns these colors (and currently retains legacy disabled-service entries for compatibility), while `ProviderKind` in `src-tauri/src/domain/provider.rs` is the source of truth for active providers (`Local`, `FreshRss`). Do not add colors for new providers unless `ProviderKind` adds them.

### Agent Prompt Guide

#### Color Reference

Take literals from the `## Colors` section above rather than from a second copy here. Only
Primary, Secondary, Unread, Loading, and Starred are pinned against `src/styles/global.css` by
`src/__tests__/config/repo-contracts.node.test.ts`; every other literal in that section is
prose that nothing re-checks, so confirm it against `src/styles/global.css` before relying on
it. For Success, use the `--state-success-*` token family, which is emerald.

#### Example Prompt Framing

- Describe warm cream surfaces, not generic white UI
- Mention typography roles explicitly when a screen needs strong hierarchy
- If a component needs darker media or preview framing, keep the surrounding shell warm and integrated
- Prefer semantic roles and interaction intent over listing many arbitrary literals
