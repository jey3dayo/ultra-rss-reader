import { cva } from "class-variance-authority";
import { cn } from "cn";
import { RotateCcw } from "lucide-react";
import { type ComponentPropsWithoutRef, type ReactNode, type Ref, useEffect, useId, useRef } from "react";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsEditorGrid } from "@/components/settings/shared/settings-editor-grid";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_CONTROL_SURFACE_CLASS,
  SETTINGS_LIST_ROW_CLASS,
  SETTINGS_SECTION_PADDING_CLASS,
} from "@/components/settings/shared/settings-surface";
import { Kbd } from "@/design-system";
import { bindWindowEvents, createKeyboardEventListener } from "@/lib/window/window-events";

type ShortcutsSettingsItem = {
  id: string;
  label: string;
  displayKey: string;
  isRecording: boolean;
  isLocked?: boolean;
  resetDisabled?: boolean;
  resetAriaLabel?: string;
  conflictLabel?: string | null;
  onReset?: () => void;
  onStartRecording?: () => void;
  onKeyDown?: (event: globalThis.KeyboardEvent) => void;
};

type ShortcutsSettingsCategory = {
  id: string;
  heading: string;
  items: ShortcutsSettingsItem[];
};

export type ShortcutsSettingsViewProps = {
  title: string;
  categories: ShortcutsSettingsCategory[];
  conflictMessage: { id: string; message: string } | null;
  pressAKeyLabel: string;
  resetAllLabel: string;
  resetDisabled: boolean;
  showLockedReset?: boolean;
  onResetAll: () => void;
};

type ShortcutKeyBadgeProps = {
  item: ShortcutsSettingsItem;
  pressAKeyLabel: string;
  rejection?: string;
  resetDisabled?: boolean;
};

type ShortcutKeyButtonProps = ComponentPropsWithoutRef<"button"> & {
  children: ReactNode;
  conflict?: boolean;
  ref?: Ref<HTMLButtonElement>;
  recording?: boolean;
};

function ShortcutResetButton({
  item,
  disabled = false,
  hidden = false,
  describedBy,
}: {
  item: ShortcutsSettingsItem;
  disabled?: boolean;
  hidden?: boolean;
  describedBy?: string;
}) {
  const unavailable = disabled || item.resetDisabled !== false || !item.onReset;
  const hiddenFromAssistiveTech = hidden || !item.resetAriaLabel;

  return (
    <SettingsActionButton
      type="button"
      size="icon"
      tone="subtle"
      disabled={unavailable}
      onClick={item.onReset}
      aria-label={item.resetAriaLabel}
      aria-hidden={hiddenFromAssistiveTech || undefined}
      tabIndex={hiddenFromAssistiveTech ? -1 : undefined}
      aria-describedby={describedBy}
      data-shortcut-reset-slot="true"
    >
      <RotateCcw className="size-3.5" aria-hidden="true" />
    </SettingsActionButton>
  );
}

const shortcutKeyButtonVariants = cva(
  [
    "min-h-8 min-w-10 rounded-md border px-2.5 py-1 text-center font-mono text-(length:--font-size-xs) leading-none font-medium tracking-[0.02em] transition-colors duration-150 ease-standard motion-reduce:transition-none",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
    "touch:relative touch:after:absolute touch:after:top-1/2 touch:after:left-1/2 touch:after:size-11 touch:after:-translate-1/2",
  ],
  {
    variants: {
      state: {
        default: [
          "cursor-pointer bg-surface-1 text-foreground-soft hover:border-border-strong hover:bg-surface-2 hover:text-foreground active:border-border-strong active:bg-surface-3 active:text-foreground",
          SETTINGS_CONTROL_SURFACE_CLASS,
        ],
        recording: "border-focus-ring bg-ring/14 text-foreground shadow-[inset_0_0_0_1px_var(--focus-ring)]",
        conflict: "border-state-danger-border bg-state-danger-surface text-state-danger-foreground",
      },
    },
  },
);

export function ShortcutKeyButton({
  children,
  className,
  conflict = false,
  ref,
  recording = false,
  type = "button",
  ...props
}: ShortcutKeyButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      data-recording={recording ? "true" : undefined}
      className={cn(
        shortcutKeyButtonVariants({ state: recording ? "recording" : conflict ? "conflict" : "default" }),
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

function revealRejection(message: HTMLParagraphElement | null) {
  message?.scrollIntoView?.({ block: "nearest" });
}

function ShortcutKeyBadge({ item, pressAKeyLabel, rejection, resetDisabled }: ShortcutKeyBadgeProps) {
  const badgeRef = useRef<HTMLButtonElement>(null);
  const messageId = useId();
  const keyLabel = item.isRecording ? pressAKeyLabel : item.displayKey;
  const conflict = !item.isRecording && item.conflictLabel;
  const describedBy = rejection || conflict ? messageId : undefined;

  useEffect(() => {
    if (!item.isRecording) return;

    badgeRef.current?.focus();

    const handler = createKeyboardEventListener((event) => {
      item.onKeyDown?.(event);
    });

    return bindWindowEvents([{ type: "keydown", listener: handler, options: true }]);
  }, [item.isRecording, item.onKeyDown]);

  return (
    <>
      <div className="flex min-w-0 items-center justify-end gap-1">
        <ShortcutResetButton item={item} disabled={resetDisabled} describedBy={describedBy} />
        <ShortcutKeyButton
          ref={badgeRef}
          aria-label={`${item.label}: ${keyLabel}`}
          aria-describedby={describedBy}
          data-testid={`shortcut-badge-${item.id}`}
          onClick={item.onStartRecording}
          recording={item.isRecording}
          conflict={Boolean(item.conflictLabel)}
        >
          {keyLabel}
        </ShortcutKeyButton>
      </div>
      {describedBy && (
        <div id={messageId} className="col-span-full mt-1 grid gap-1 text-xs text-state-danger-foreground">
          {conflict && <span className="break-words">{conflict}</span>}
          {rejection && (
            <p
              ref={revealRejection}
              role="alert"
              className="scroll-mb-8 rounded-md border border-state-danger-border bg-state-danger-surface px-3 py-2 leading-normal text-state-danger-foreground"
            >
              {rejection}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function ShortcutSettingRow({ children, item }: { children: ReactNode; item: ShortcutsSettingsItem }) {
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_fit-content(60%)] items-center gap-x-3 border-b border-border/55 last:border-b-0",
        SETTINGS_LIST_ROW_CLASS,
      )}
    >
      <span className="min-w-0 wrap-anywhere text-balance font-sans text-(length:--font-size-sm) leading-[1.35] font-medium text-[color:var(--form-row-label)]">
        {item.label}
      </span>
      {children}
    </div>
  );
}

export function ShortcutsSettingsView({
  title,
  categories,
  conflictMessage,
  pressAKeyLabel,
  resetAllLabel,
  resetDisabled,
  showLockedReset = false,
  onResetAll,
}: ShortcutsSettingsViewProps) {
  const hasRecordingShortcut = categories.some((category) => category.items.some((item) => item.isRecording));
  const [firstCategory, secondCategory, ...remainingCategories] = categories;

  const renderCategory = (category: ShortcutsSettingsCategory) => (
    <SettingsSection
      key={category.id}
      heading={category.heading}
      surface="flat"
      className={SETTINGS_SECTION_PADDING_CLASS}
      headingClassName="mb-2"
    >
      {category.items.map((item) => (
        <ShortcutSettingRow key={item.id} item={item}>
          {item.isLocked ? (
            <div className="flex items-center justify-end gap-1">
              <ShortcutResetButton item={item} disabled={true} hidden={!showLockedReset} />
              <Kbd
                data-testid={`shortcut-badge-${item.id}`}
                className={cn(
                  "min-h-8 min-w-10 px-2.5 py-1 text-(length:--font-size-xs)",
                  SETTINGS_CONTROL_SURFACE_CLASS,
                )}
              >
                {item.displayKey}
              </Kbd>
            </div>
          ) : (
            <ShortcutKeyBadge
              item={item}
              pressAKeyLabel={pressAKeyLabel}
              rejection={conflictMessage?.id === item.id ? conflictMessage.message : undefined}
              resetDisabled={hasRecordingShortcut || item.resetDisabled}
            />
          )}
        </ShortcutSettingRow>
      ))}
    </SettingsSection>
  );

  const primaryCategories = [firstCategory, ...remainingCategories].filter(
    (category): category is ShortcutsSettingsCategory => category !== undefined,
  );
  const gridColumns = [
    {
      key: "primary",
      content: primaryCategories.length > 0 ? primaryCategories.map(renderCategory) : null,
    },
    {
      key: "secondary",
      content: secondCategory ? renderCategory(secondCategory) : null,
    },
  ];

  return (
    <SettingsContentLayout
      title={title}
      outerTestId="shortcuts-settings-root"
      headerSummary={
        <div className="flex justify-end">
          <SettingsActionButton
            tone="header"
            size="standalone"
            onClick={onResetAll}
            disabled={resetDisabled || hasRecordingShortcut}
          >
            {resetAllLabel}
          </SettingsActionButton>
        </div>
      }
    >
      <SettingsEditorGrid
        columns={gridColumns}
        containerTestId="shortcuts-settings-grid-container"
        gridTestId="shortcuts-settings-grid"
        columnTestId="shortcuts-settings-column"
      />
    </SettingsContentLayout>
  );
}
