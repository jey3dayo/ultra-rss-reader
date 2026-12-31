export const SETTINGS_SECTION_PADDING_CLASS = "px-3 py-2.5 sm:px-4 sm:py-3";

export const SETTINGS_DIVIDER_CLASS = "border-[var(--settings-shell-divider-border)]";

export const SETTINGS_SECTION_BORDER_CLASS = "border-[var(--settings-shell-section-border)]";

export const SETTINGS_CONTROL_SURFACE_CLASS =
  "border-[var(--settings-shell-control-border)] shadow-[var(--settings-shell-control-shadow)]";

export const SETTINGS_LIST_ROW_CLASS = "min-h-11 py-1.5";

export const SETTINGS_CHANGED_CONTROL_CLASS = "border-[var(--settings-field-changed-border)]";

export const SETTINGS_INFO_SURFACE_CLASS =
  "rounded-md border border-[var(--settings-shell-section-border)] bg-surface-1/72 shadow-[var(--settings-shell-section-shadow)]";

export const SETTINGS_SHELL_SHADOW_CLASS = "shadow-[var(--settings-shell-shadow)]";

export const SETTINGS_DETAIL_MAX_WIDTH_CLASS = "max-w-[640px]";

// Shared horizontal inset for the settings content pane: page header, scrolling body, and pane-level action bar.
export const SETTINGS_PANE_INSET_CLASS = "px-5 sm:px-6";

// Reserves the same symmetric scrollbar lane as the content viewport for non-scrolling fixed parts.
export const SETTINGS_PANE_SCROLLBAR_GUTTER_CLASS = "overflow-hidden [scrollbar-gutter:stable_both-edges]";

// Offset from the detail column edge to the content inside its cards: body padding (p-5 sm:p-6),
// card border (1px) and flat SettingsSection padding (px-4 sm:px-5).
export const SETTINGS_CARD_CONTENT_INSET_CLASS = "px-[calc(1.25rem+1px+1rem)] sm:px-[calc(1.5rem+1px+1.25rem)]";

// Same offset for flat sections using compact padding (SETTINGS_SECTION_PADDING_CLASS, px-3 sm:px-4).
export const SETTINGS_COMPACT_CARD_CONTENT_INSET_CLASS = "px-[calc(1.25rem+1px+0.75rem)] sm:px-[calc(1.5rem+1px+1rem)]";

// Same offset for SettingsPageView dense sections (px-3 py-2 sm:px-3 sm:py-2).
export const SETTINGS_DENSE_CARD_CONTENT_INSET_CLASS =
  "px-[calc(1.25rem+1px+0.75rem)] sm:px-[calc(1.5rem+1px+0.75rem)]";
