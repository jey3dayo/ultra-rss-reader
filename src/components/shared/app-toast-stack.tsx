import { cn } from "cn";
import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { BrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";
import type { ToastData } from "@/lib/ui/toast.types";
import { getToastIdentityId } from "@/lib/ui/toast-stack";
import { APP_TOAST_PLACEMENTS, type AppToastPlacement } from "./app-toast-placement";
import { AppToastView } from "./app-toast-view";

type AppToastStackProps = {
  toasts: readonly ToastData[];
  onClose: (toast: ToastData) => void;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  placement?: AppToastPlacement;
  railBounds?: BrowserRailToastBounds | null;
  testId?: string;
  hideClose?: boolean;
  expandOnHover?: boolean;
  className?: string;
};

function isInteractiveTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest("button, a, input, textarea, select, [role='button'], [role='menuitem']") !== null
  );
}

function findFirstVisibleToastControl(stack: HTMLElement, expanded: boolean): HTMLElement | null {
  const items = stack.querySelectorAll<HTMLElement>("[data-toast-stack-index]");
  for (const item of items) {
    if (!expanded && item.getAttribute("data-toast-stack-index") !== "0") continue;
    if (item.hasAttribute("inert") || item.getAttribute("aria-hidden") === "true") continue;
    const control = item.querySelector<HTMLElement>(
      "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
    );
    if (control) return control;
  }
  return null;
}

export function AppToastStack({
  toasts,
  onClose,
  expanded: expandedProp,
  onExpandedChange,
  placement = APP_TOAST_PLACEMENTS.bottomRight,
  railBounds = null,
  testId,
  hideClose = false,
  expandOnHover = true,
  className,
}: AppToastStackProps) {
  const { t } = useTranslation("common");
  const [uncontrolledExpanded, setUncontrolledExpanded] = useState(false);
  const pinnedRef = useRef(false);
  const stackRef = useRef<HTMLFieldSetElement>(null);
  const hoveredRef = useRef(false);
  const lastFocusedElementRef = useRef<Element | null>(null);
  const suppressFocusExpandRef = useRef(false);
  const expanded = expandedProp ?? uncontrolledExpanded;

  const setExpanded = useCallback(
    (next: boolean) => {
      if (!next) pinnedRef.current = false;
      if (expandedProp === undefined) setUncontrolledExpanded(next);
      onExpandedChange?.(next);
    },
    [expandedProp, onExpandedChange],
  );

  const focusWithin = useCallback((relatedTarget?: EventTarget | null) => {
    const stack = stackRef.current;
    if (!stack) return false;
    if (relatedTarget instanceof Node) return stack.contains(relatedTarget);
    const active = stack.ownerDocument.activeElement;
    return active instanceof Node && stack.contains(active);
  }, []);

  const collapseIfUnpinned = useCallback(
    (relatedTarget?: EventTarget | null) => {
      if (pinnedRef.current || hoveredRef.current || focusWithin(relatedTarget)) return;
      if (expanded) setExpanded(false);
    },
    [expanded, focusWithin, setExpanded],
  );

  useLayoutEffect(() => {
    const previous = lastFocusedElementRef.current;
    const stack = stackRef.current;
    if (!(previous instanceof Element) || !stack) return;
    const previousInvalid = !previous.isConnected || previous.closest("[inert], [aria-hidden='true']") !== null;
    const active = document.activeElement;
    const activeInvalid =
      active instanceof Element && active !== document.body && active.closest("[inert], [aria-hidden='true']") !== null;
    if (!previousInvalid && !activeInvalid) return;
    const target = findFirstVisibleToastControl(stack, expanded);
    if (target) {
      lastFocusedElementRef.current = target;
      suppressFocusExpandRef.current = true;
      target.focus();
      suppressFocusExpandRef.current = false;
    } else if (toasts.length > 0) {
      lastFocusedElementRef.current = stack;
      suppressFocusExpandRef.current = true;
      stack.focus();
      suppressFocusExpandRef.current = false;
    } else {
      lastFocusedElementRef.current = null;
    }
  }, [toasts, expanded]);

  if (toasts.length === 0) return null;

  const handlePointerEnter = () => {
    if (!expandOnHover || toasts.length <= 1) return;
    hoveredRef.current = true;
    if (!expanded) {
      pinnedRef.current = false;
      setExpanded(true);
    }
  };

  const handlePointerLeave = () => {
    hoveredRef.current = false;
    collapseIfUnpinned();
  };

  const handleFocusCapture = (event: FocusEvent<HTMLFieldSetElement>) => {
    if (event.target === stackRef.current) return;
    if (event.target instanceof Element) lastFocusedElementRef.current = event.target;
    if (suppressFocusExpandRef.current || stackRef.current?.getAttribute("data-focus-restoring") === "true") return;
    if (toasts.length <= 1) return;
    if (!expanded) {
      pinnedRef.current = false;
      setExpanded(true);
    }
  };

  const handleBlurCapture = (event: FocusEvent<HTMLFieldSetElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && stackRef.current?.contains(next)) return;
    if (next instanceof Node) lastFocusedElementRef.current = null;
    if (pinnedRef.current || hoveredRef.current) return;
    if (expanded) setExpanded(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLFieldSetElement>) => {
    if (event.key !== "Escape" || !expanded) return;
    event.stopPropagation();
    const stack = stackRef.current;
    const active = stack?.ownerDocument.activeElement;
    const activeItem = active instanceof Element ? active.closest("[data-toast-stack-index]") : null;
    if (activeItem && activeItem.getAttribute("data-toast-stack-index") !== "0") {
      stack?.querySelector<HTMLElement>('[data-toast-stack-index="0"] button, [data-toast-stack-index="0"] a')?.focus();
    }
    setExpanded(false);
  };

  const handleClickCapture = (event: MouseEvent<HTMLFieldSetElement>) => {
    if (toasts.length <= 1 || isInteractiveTarget(event.target)) return;
    if (!expanded) {
      pinnedRef.current = true;
      setExpanded(true);
      return;
    }
    if (!pinnedRef.current) {
      pinnedRef.current = true;
      return;
    }
    setExpanded(false);
  };

  return (
    <fieldset
      ref={stackRef}
      tabIndex={-1}
      aria-label={t("notifications_stack_label", { count: toasts.length })}
      data-toast-stack=""
      data-testid="app-toast-stack"
      data-expanded={expanded ? "true" : "false"}
      data-count={toasts.length}
      className={cn(
        "toast-stack pointer-events-auto m-0 min-w-0 shrink-0 border-0 p-0",
        toasts.length > 1 && !expanded && "toast-stack--collapsed-stack",
        expanded && "toast-stack--expanded",
        className,
      )}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      onKeyDown={handleKeyDown}
      onClickCapture={handleClickCapture}
    >
      {toasts.map((toast, index) => (
        <div
          key={getToastIdentityId(toast)}
          data-testid="app-toast-stack-item"
          data-toast-stack-index={index}
          aria-hidden={!expanded && index > 0 ? true : undefined}
          inert={!expanded && index > 0 ? true : undefined}
          className={cn("toast-stack-item", `toast-stack-item--${Math.min(index, 2)}`)}
        >
          <AppToastView
            toastMessage={toast}
            onClose={() => onClose(toast)}
            position="static"
            placement={placement}
            railBounds={railBounds}
            hideClose={hideClose}
            testId={index === 0 && testId ? testId : `app-toast-stack-item-${index}`}
          />
        </div>
      ))}
    </fieldset>
  );
}
