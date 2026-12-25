import { useEffect, useLayoutEffect, useRef } from "react";

function findFirstVisibleToastControl(): HTMLElement | null {
  const surfaces = Array.from(document.querySelectorAll("[data-toast-surface]"));
  for (const surface of surfaces) {
    if (!surface.isConnected || surface.closest("[inert], [aria-hidden='true']") !== null) continue;
    const control = surface.querySelector<HTMLElement>(
      "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
    );
    if (control) return control;
    if (surface instanceof HTMLElement && surface.hasAttribute("tabindex")) return surface;
  }
  return null;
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
    const target = findFirstVisibleToastControl();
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
