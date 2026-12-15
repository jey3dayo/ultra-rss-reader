import type { RefObject } from "react";
import { DeleteButton } from "@/components/shared/delete-button";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";

type DestructiveDialogFooterProps = {
  cancelLabel: string;
  confirmLabel: string;
  confirmAccessibleLabel?: string;
  confirmDescriptionId?: string;
  confirmDisabled?: boolean;
  pending?: boolean;
  confirmRef?: RefObject<HTMLButtonElement | null>;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DestructiveDialogFooter({
  cancelLabel,
  confirmLabel,
  confirmAccessibleLabel,
  confirmDescriptionId,
  confirmDisabled = false,
  pending = false,
  confirmRef,
  onCancel,
  onConfirm,
}: DestructiveDialogFooterProps) {
  const actionDisabled = pending || confirmDisabled;

  return (
    <DialogFooter className="sm:flex-wrap">
      <Button variant="outline" onClick={onCancel} disabled={pending} size="multiline">
        {cancelLabel}
      </Button>
      <DeleteButton
        ref={confirmRef}
        onClick={onConfirm}
        disabled={actionDisabled}
        aria-label={confirmAccessibleLabel}
        aria-describedby={confirmDescriptionId}
        aria-busy={pending}
        size="multiline"
      >
        {confirmLabel}
      </DeleteButton>
    </DialogFooter>
  );
}
