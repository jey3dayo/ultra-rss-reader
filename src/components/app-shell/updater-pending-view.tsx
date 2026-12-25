import type { TFunction } from "i18next";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AppToastView } from "@/design-system";
import { cancelPendingUpdate, retryPendingUpdate } from "@/hooks/updater/updater-pending-coordinator";
import { type PendingState, useUpdaterPendingStore } from "@/hooks/updater/updater-pending-store";
import { releaseNotesToastAction } from "@/hooks/updater/updater-toasts";
import {
  isLocalizableUserVisibleAppErrorMessage,
  localizeUserVisibleAppErrorMessage,
} from "@/lib/ui/localize-app-error-message";

function getPendingMessage(pending: Exclude<PendingState, { status: "idle" }>, t: TFunction<"common">): string {
  if (pending.status === "failed") {
    return isLocalizableUserVisibleAppErrorMessage(pending.reason)
      ? localizeUserVisibleAppErrorMessage(pending.reason)
      : t(pending.kind === "restart" ? "updater.restart_failed_ready" : "updater.download_failed_keep_current");
  }
  if (pending.status === "attempting") {
    return t("updater.restarting");
  }
  return t(pending.kind === "restart" ? "updater.restart_pending_after_sync" : "updater.download_pending_after_sync");
}

export function UpdaterPendingLiveRegion() {
  const pending = useUpdaterPendingStore((state) => state.pending);
  const { t } = useTranslation("common");
  const announcement = useRef<HTMLOutputElement>(null);
  const announcedWaiting = useRef(false);
  const announcedFailureRequestId = useRef<number | null>(null);
  useEffect(() => {
    const region = announcement.current;
    if (!region) return;
    if (pending.status === "idle") {
      announcedWaiting.current = false;
      announcedFailureRequestId.current = null;
      region.textContent = "";
      return;
    }
    // Announce entering the waiting state once per request (fallback retries cycle
    // through attempting/waiting) and every transition into a failure.
    if (pending.status === "waiting" && !announcedWaiting.current) {
      region.textContent = getPendingMessage(pending, t);
      announcedWaiting.current = true;
    } else if (pending.status === "failed" && announcedFailureRequestId.current !== pending.requestId) {
      region.textContent = getPendingMessage(pending, t);
      announcedFailureRequestId.current = pending.requestId;
      announcedWaiting.current = false;
    }
  }, [pending, t]);
  // Keep the live region mounted at a stable position so announcements are not
  // lost when the visible surface appears or disappears.
  return (
    <output
      ref={announcement}
      aria-live="polite"
      className="sr-only"
      data-testid="updater-pending-live-region"
      data-dialog-inert-exempt=""
    />
  );
}

export function UpdaterPendingView() {
  const pending = useUpdaterPendingStore((state) => state.pending);
  const { t } = useTranslation("common");
  if (pending.status === "idle" || (pending.status === "attempting" && pending.kind === "download")) {
    return null;
  }
  const failed = pending.status === "failed";
  const message = getPendingMessage(pending, t);
  const actions = failed
    ? [
        {
          label: t(pending.kind === "restart" ? "updater.restart_again" : "updater.check_again"),
          onClick: retryPendingUpdate,
        },
        { label: t("updater.later"), onClick: cancelPendingUpdate },
      ]
    : pending.status === "waiting"
      ? [{ label: t("updater.cancel_restart_pending"), onClick: cancelPendingUpdate }]
      : [];
  const linkAction = pending.kind === "download" ? releaseNotesToastAction(pending.version) : undefined;
  return (
    <div className="pointer-events-auto shrink-0">
      <AppToastView
        position="static"
        testId="updater-pending"
        hideClose={pending.status === "attempting"}
        onClose={cancelPendingUpdate}
        toastMessage={{ message, actions, linkAction, variant: "update", severity: failed ? "error" : undefined }}
      />
    </div>
  );
}

function isInteractivePendingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("button, a, input, textarea, select, [role='button'], [role='menuitem'], [tabindex]") !== null
  );
}

export function UpdaterPendingSlot({ standalone, afterToasts }: { standalone: boolean; afterToasts: boolean }) {
  const pending = useUpdaterPendingStore((state) => state.pending);
  const slotRef = useRef<HTMLDivElement>(null);
  const focusedControlRef = useRef<HTMLElement | null>(null);
  const previousAfterToastsRef = useRef(afterToasts);

  useEffect(() => {
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && slotRef.current?.contains(target)) {
        focusedControlRef.current = target;
      } else {
        focusedControlRef.current = null;
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || !slotRef.current?.contains(target) || !isInteractivePendingTarget(target)) {
        focusedControlRef.current = null;
      }
    };
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, []);

  useLayoutEffect(() => {
    const placementChanged = previousAfterToastsRef.current !== afterToasts;
    previousAfterToastsRef.current = afterToasts;
    if (!placementChanged) return;
    const focused = focusedControlRef.current;
    if (!focused?.isConnected) return;
    if (!slotRef.current?.contains(focused)) return;
    const active = document.activeElement;
    if (active === focused) return;
    if (active === document.body || active === null) {
      focused.focus({ preventScroll: true });
    }
  });

  if (pending.status === "idle" || (pending.status === "attempting" && pending.kind === "download")) {
    return null;
  }
  return (
    <div
      ref={slotRef}
      data-toast-pending-stack={standalone ? "" : undefined}
      className={
        standalone
          ? "toast-pending-stack pointer-events-none flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] shrink-0 flex-col items-end gap-2 overflow-y-auto overscroll-contain p-1 pr-2 [&>*]:shrink-0"
          : "toast-pending-slot pointer-events-none flex min-w-0 max-w-full shrink-0 flex-col items-end"
      }
    >
      <UpdaterPendingView />
    </div>
  );
}
