import { useEffect, useLayoutEffect, useRef } from "react";

const TOAST_CONTROL_SELECTOR =
  "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

function getVisibleSurfaceControl(surface: Element): HTMLElement | null {
  if (!surface.isConnected || surface.closest("[inert], [aria-hidden='true']") !== null) return null;
  const control = surface.querySelector<HTMLElement>(TOAST_CONTROL_SELECTOR);
  if (control) return control;
  if (surface instanceof HTMLElement && surface.hasAttribute("tabindex")) return surface;
  return null;
}

function findVisibleToastControlIn(root: ParentNode): HTMLElement | null {
  for (const surface of Array.from(root.querySelectorAll("[data-toast-surface]"))) {
    const control = getVisibleSurfaceControl(surface);
    if (control) return control;
  }
  return null;
}

function findIntendedToastControl(previous: Element): HTMLElement | null {
  const sameStack = previous.closest("[data-toast-stack]");
  if (sameStack instanceof HTMLElement && sameStack.isConnected) {
    const control = findVisibleToastControlIn(sameStack);
    if (control) return control;
  }
  const sameProtectedGroup = previous.closest("[data-toast-protected-group]");
  if (sameProtectedGroup instanceof HTMLElement && sameProtectedGroup.isConnected) {
    const control = findVisibleToastControlIn(sameProtectedGroup);
    if (control) return control;
  }
  const primarySurface = document.querySelector<HTMLElement>('[data-toast-surface][data-testid="app-toast"]');
  if (primarySurface) {
    const control = getVisibleSurfaceControl(primarySurface);
    if (control) return control;
  }
  return findVisibleToastControlIn(document);
}

export function useToastFocusRestoration(): void {
  const lastFocusedRef = useRef<Element | null>(null);

  useEffect(() => {
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        lastFocusedRef.current = null;
        return;
      }
      lastFocusedRef.current = target.closest("[data-toast-surface]") ? target : null;
    };
    document.addEventListener("focusin", handleFocusIn);
    return () => document.removeEventListener("focusin", handleFocusIn);
  }, []);

  useLayoutEffect(() => {
    const previous = lastFocusedRef.current;
    if (!(previous instanceof Element)) return;
    const previousInvalid = !previous.isConnected || previous.closest("[inert], [aria-hidden='true']") !== null;
    const active = document.activeElement;
    const activeInvalid =
      active instanceof Element && active !== document.body && active.closest("[inert], [aria-hidden='true']") !== null;
    if (!previousInvalid && !activeInvalid) return;
    const target = findIntendedToastControl(previous);
    if (target) {
      lastFocusedRef.current = target;
      const stack = target.closest("[data-toast-stack]");
      stack?.setAttribute("data-focus-restoring", "true");
      target.focus();
      stack?.removeAttribute("data-focus-restoring");
    } else {
      lastFocusedRef.current = null;
    }
  });
}
