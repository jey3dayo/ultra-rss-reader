import type { ComponentProps, ReactNode } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DestructiveDialogFooter } from "@/components/shared/destructive-dialog-footer";
import { SurfaceCard } from "@/components/shared/surface-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getRestorableActiveElement, restoreFocusOnMicrotask } from "@/lib/dom/focus-restore";

export type DestructiveConfirmDialogViewProps = {
  open: boolean;
  modal?: boolean;
  portalContainer?: ComponentProps<typeof DialogContent>["portalContainer"];
  title: string;
  description: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  confirmAccessibleLabel?: string;
  confirmDisabled?: boolean;
  confirmDisabledReason?: string;
  retryLabel?: string;
  retryPending?: boolean;
  onRetry?: () => void;
  errorMessage?: string | null;
  pending?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void | Promise<void>;
};

export function DestructiveConfirmDialogView({
  open,
  modal = true,
  portalContainer,
  title,
  description,
  cancelLabel,
  confirmLabel,
  confirmAccessibleLabel,
  confirmDisabled = false,
  confirmDisabledReason,
  retryLabel,
  retryPending = false,
  onRetry,
  errorMessage,
  pending = false,
  onOpenChange,
  onConfirm,
}: DestructiveConfirmDialogViewProps) {
  const [confirmInFlight, setConfirmInFlight] = useState(false);
  const confirmInFlightRef = useRef(false);
  const restoreFocusElementRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const actionPending = pending || confirmInFlight;
  const confirmDisabledReasonId = useId();
  const confirmDescriptionId = confirmDisabled && confirmDisabledReason ? confirmDisabledReasonId : undefined;
  // Enter must confirm, not dismiss; a disabled button cannot take focus.
  // See .claude/rules/dialog-keyboard-confirm.md.
  const initialFocus = actionPending || confirmDisabled ? undefined : confirmButtonRef;

  // react-doctor-disable-next-line react-doctor/no-reset-all-state-on-prop-change -- accepted risk (focus-restore ref must survive close), docs/react-doctor-warning-classification-300.md#key-remedy-forbidden-reset
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      restoreFocusElementRef.current = getRestorableActiveElement();
    }

    if (!open) {
      confirmInFlightRef.current = false;
      // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- accepted risk (close resets in-flight confirm), docs/react-doctor-warning-classification-249.md#adjust-state-verdict（判定）
      setConfirmInFlight(false);

      if (wasOpenRef.current) {
        restoreFocusOnMicrotask(restoreFocusElementRef.current);
      }
    }

    wasOpenRef.current = open;
  }, [open]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (actionPending && !nextOpen) {
        return;
      }
      onOpenChange(nextOpen);
    },
    [actionPending, onOpenChange],
  );

  const handleConfirm = useCallback(async () => {
    if (confirmInFlightRef.current || pending || confirmDisabled) {
      return;
    }

    confirmInFlightRef.current = true;
    setConfirmInFlight(true);

    try {
      await onConfirm();
    } catch (error) {
      console.error("Failed to run destructive confirm dialog action.", error);
    } finally {
      confirmInFlightRef.current = false;
      setConfirmInFlight(false);
    }
  }, [confirmDisabled, onConfirm, pending]);

  return (
    <Dialog modal={modal} open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        portalContainer={portalContainer}
        initialFocus={initialFocus}
        className="sm:max-w-md"
        aria-busy={actionPending}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogDescription>{description}</DialogDescription>
        {confirmDescriptionId ? (
          <p id={confirmDescriptionId} className="text-sm text-state-danger-foreground">
            {confirmDisabledReason}
          </p>
        ) : null}
        {confirmDisabled && onRetry && retryLabel ? (
          <div>
            <Button
              variant="outline"
              onClick={onRetry}
              disabled={retryPending}
              aria-busy={retryPending}
              className="min-h-11"
            >
              {retryLabel}
            </Button>
          </div>
        ) : null}
        {errorMessage ? (
          <SurfaceCard variant="info" tone="danger" padding="compact" role="alert">
            <p className="text-sm leading-[1.5]">{errorMessage}</p>
          </SurfaceCard>
        ) : null}
        <DestructiveDialogFooter
          cancelLabel={cancelLabel}
          confirmLabel={confirmLabel}
          confirmAccessibleLabel={confirmAccessibleLabel}
          confirmDescriptionId={confirmDescriptionId}
          confirmDisabled={confirmDisabled}
          pending={actionPending}
          confirmRef={confirmButtonRef}
          onCancel={() => handleOpenChange(false)}
          onConfirm={handleConfirm}
        />
      </DialogContent>
    </Dialog>
  );
}
