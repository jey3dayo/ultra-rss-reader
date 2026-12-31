import { cn } from "cn";
import { X } from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { useScrollOverflowState } from "@/components/settings/hooks/use-scroll-overflow-state";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentScrollBehaviorProvider } from "@/components/settings/shared/settings-content-layout";
import { SettingsShellSectionLabel } from "@/components/settings/shared/settings-shell-section-label";
import {
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_SECTION_BORDER_CLASS,
  SETTINGS_SHELL_SHADOW_CLASS,
} from "@/components/settings/shared/settings-surface";
import {
  MOTION_CONTENT_SWAP_CLASS_NAME,
  MOTION_DATA_PHASE_ATTRIBUTE,
  MOTION_PHASE_ENTERING,
  MOTION_SETTINGS_MODAL_CLASS_NAME,
} from "@/constants/motion";
import { Dialog, DialogContent, DialogHeader, DialogTitle, IndeterminateProgress, ScrollArea } from "@/design-system";
import type { SettingsControlFocusRequest } from "@/lib/settings/settings-search-catalog";

type SettingsModalContentScrollBehavior = "auto" | "always" | "never";
type SettingsModalOpenChangeHandler = (open: boolean) => void;

export type SettingsModalViewProps = {
  open: boolean;
  title: string;
  closeLabel: string;
  navigation: ReactNode;
  accountsHeading?: string;
  accountsNavigation: ReactNode;
  content: ReactNode;
  contentResetKey?: string;
  contentScrollBehavior?: SettingsModalContentScrollBehavior;
  footer?: ReactNode;
  notifications?: ReactNode;
  statusBanner?: ReactNode;
  leaveConfirmation?: ReactNode;
  isLoading?: boolean;
  loadingLabel?: string;
  isCloseDisabled?: boolean;
  lockMessage?: string;
  onClose: () => void;
  onOpenChange: SettingsModalOpenChangeHandler;
  focusRequest?: SettingsControlFocusRequest | null;
  onFocusResult?: (request: SettingsControlFocusRequest, focused: boolean) => void;
};

function findRequestedControl(root: HTMLElement | null, id: string): HTMLElement | null {
  const control = root?.querySelector<HTMLElement>(`[data-settings-control="${id}"]`);
  if (
    control == null ||
    control.matches(":disabled,[aria-disabled=true],[data-disabled]") ||
    control.closest("[hidden],[inert]")
  ) {
    return null;
  }
  const details = control.closest("details");
  if (details) details.open = true;
  return control.checkVisibility?.({ checkVisibilityCSS: true }) === false ? null : control;
}

const HIDDEN_SCROLLBAR_CLASS = "[&>[data-slot='scroll-area-scrollbar']]:hidden";
const MOBILE_ACCOUNTS_VIEWPORT_CLASS = "[&>[data-slot='scroll-area-viewport']]:max-h-[4.75rem]";

export function SettingsModalView({
  open,
  title,
  closeLabel,
  navigation,
  accountsHeading,
  accountsNavigation,
  content,
  contentResetKey = "",
  contentScrollBehavior = "auto",
  footer,
  notifications,
  statusBanner,
  leaveConfirmation,
  isLoading,
  loadingLabel,
  isCloseDisabled = false,
  lockMessage,
  onClose,
  onOpenChange,
  focusRequest,
  onFocusResult,
}: SettingsModalViewProps) {
  const navigationOverflow = useScrollOverflowState(navigation);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusExistingControl = useEffectEvent((request: SettingsControlFocusRequest) => {
    const control = findRequestedControl(contentRef.current, request.id);
    control?.focus();
    if (control === null) contentRef.current?.focus();
    onFocusResult?.(request, control !== null && document.activeElement === control);
  });

  useEffect(() => {
    if (!open || !focusRequest || focusRequest.initial) return;
    let cancelled = false;
    // The command palette returns focus to the previously focused control in a cleanup microtask;
    // focus the requested setting after it so the search target keeps focus.
    queueMicrotask(() => {
      if (!cancelled) focusExistingControl(focusRequest);
    });
    return () => {
      cancelled = true;
    };
  }, [open, focusRequest]);

  const initialFocus = focusRequest?.initial
    ? () => {
        const control = findRequestedControl(contentRef.current, focusRequest.id);
        onFocusResult?.(focusRequest, control !== null);
        return control ?? true;
      }
    : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="settings-modal-surface"
        className={cn(
          "flex h-[88vh] max-h-[860px] max-w-[1120px] flex-col gap-0 overflow-hidden rounded-xl border bg-popover p-0 sm:flex-row sm:max-w-[1120px]",
          MOTION_SETTINGS_MODAL_CLASS_NAME,
          SETTINGS_DIVIDER_CLASS,
          SETTINGS_SHELL_SHADOW_CLASS,
        )}
        overlayPreset="readable"
        showCloseButton={false}
        initialFocus={initialFocus}
      >
        {isLoading && (
          <IndeterminateProgress
            className="absolute inset-x-0 top-0 z-10"
            role="progressbar"
            aria-label={loadingLabel}
          />
        )}
        <div
          data-testid="settings-nav-shell"
          className={cn(
            "flex max-h-[min(18rem,40%)] w-full shrink-0 flex-col border-b sm:h-auto sm:max-h-none sm:w-[292px] sm:border-r sm:border-b-0",
            SETTINGS_DIVIDER_CLASS,
          )}
          style={{ backgroundColor: "var(--settings-shell-rail)" }}
        >
          <DialogHeader
            data-testid="settings-modal-header"
            className={cn(
              "relative flex min-h-[4rem] shrink-0 flex-row items-center justify-center px-5 py-0 backdrop-blur-sm",
              SETTINGS_DIVIDER_CLASS,
            )}
            style={{ backgroundColor: "var(--settings-shell-rail)" }}
          >
            <SettingsActionButton
              size="icon"
              tone="rail"
              onClick={onClose}
              disabled={isCloseDisabled}
              aria-label={closeLabel}
              className="absolute left-3 rounded-md"
            >
              <X className="size-4" />
            </SettingsActionButton>
            <DialogTitle className="min-w-0 truncate px-10 text-center font-sans text-[15px] font-medium tracking-[-0.01em] text-sidebar-foreground">
              {title}
            </DialogTitle>
          </DialogHeader>
          {lockMessage ? (
            <p
              role="status"
              className="mt-1 shrink-0 px-5 pb-3 text-center text-xs leading-[1.5] text-balance text-[var(--sidebar-foreground-tertiary)]"
              data-testid="settings-lock-message"
            >
              {lockMessage}
            </p>
          ) : null}

          <div className="relative min-h-0 flex-1">
            {navigationOverflow.hasOverflow ? (
              <div
                data-testid="settings-nav-fade-top"
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 z-10 h-4"
                style={{ backgroundImage: "var(--settings-shell-rail-fade)" }}
              />
            ) : null}
            <ScrollArea
              data-testid="settings-nav-scroll-area"
              viewportRef={navigationOverflow.viewportRef}
              contentClassName="pr-3"
              className={cn("h-full min-h-0", !navigationOverflow.hasOverflow && HIDDEN_SCROLLBAR_CLASS)}
            >
              {navigation}
              <div
                data-testid="settings-mobile-accounts-section"
                className={cn(
                  "mx-3 mb-3 overflow-hidden rounded-md border shadow-none sm:hidden",
                  SETTINGS_SECTION_BORDER_CLASS,
                )}
                style={{
                  backgroundColor: "var(--settings-shell-account-surface)",
                }}
              >
                <ScrollArea
                  data-testid="settings-mobile-accounts-scroll-area"
                  className={cn("min-h-0", MOBILE_ACCOUNTS_VIEWPORT_CLASS)}
                  contentClassName="flex w-max min-w-full gap-1.5 px-3 py-1.5 pr-5"
                >
                  {accountsHeading ? (
                    <SettingsShellSectionLabel className="sr-only">{accountsHeading}</SettingsShellSectionLabel>
                  ) : null}
                  {accountsNavigation}
                </ScrollArea>
              </div>
            </ScrollArea>
            {navigationOverflow.hasOverflow ? (
              <div
                data-testid="settings-nav-fade-bottom"
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6"
                style={{
                  backgroundImage: "var(--settings-shell-rail-fade-reverse)",
                }}
              />
            ) : null}
          </div>

          <div
            data-testid="settings-accounts-section"
            className={cn(
              "mx-3 mb-3 hidden min-h-0 max-h-[min(17.75rem,40%)] flex-col rounded-md border p-3 shadow-none sm:flex",
              SETTINGS_SECTION_BORDER_CLASS,
            )}
            style={{ backgroundColor: "var(--settings-shell-account-surface)" }}
          >
            {accountsHeading ? (
              <SettingsShellSectionLabel className="shrink-0">{accountsHeading}</SettingsShellSectionLabel>
            ) : null}
            <div className="relative min-h-0 flex-1">
              <ScrollArea
                data-testid="settings-accounts-scroll-area"
                className="h-full min-h-0"
                contentClassName="pr-2"
              >
                {accountsNavigation}
              </ScrollArea>
            </div>
          </div>
        </div>

        <div
          data-testid="settings-content-shell"
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          style={{ backgroundColor: "var(--settings-shell-content)" }}
        >
          {statusBanner}
          <div
            key={contentResetKey}
            ref={contentRef}
            tabIndex={-1}
            data-testid="settings-content-motion"
            {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
            className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", MOTION_CONTENT_SWAP_CLASS_NAME)}
          >
            <SettingsContentScrollBehaviorProvider value={contentScrollBehavior}>
              {content}
            </SettingsContentScrollBehaviorProvider>
          </div>
          {footer}
        </div>
        {notifications}
        {leaveConfirmation}
      </DialogContent>
    </Dialog>
  );
}
