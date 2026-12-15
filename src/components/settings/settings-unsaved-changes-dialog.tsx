import { useRef } from "react";
import { Button, ConfirmDialogContent, Dialog, LoadingActionContent } from "@/design-system";

type SettingsUnsavedChangesDialogProps = {
  open: boolean;
  canSave: boolean;
  title: string;
  message: string;
  saveLabel: string;
  savingLabel: string;
  discardLabel: string;
  cancelLabel: string;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
};

export function SettingsUnsavedChangesDialog({
  open,
  canSave,
  title,
  message,
  saveLabel,
  savingLabel,
  discardLabel,
  cancelLabel,
  saving,
  onSave,
  onDiscard,
  onCancel,
}: SettingsUnsavedChangesDialogProps) {
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const discardButtonRef = useRef<HTMLButtonElement>(null);
  const initialFocusRef = canSave ? saveButtonRef : discardButtonRef;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) {
          onCancel();
        }
      }}
    >
      <ConfirmDialogContent
        title={title}
        message={message}
        variant="warning"
        iconTestId="settings-unsaved-changes-dialog-icon"
        initialFocus={initialFocusRef}
      >
        <Button variant="outline" onClick={onCancel} disabled={saving} size="multiline">
          <span className="min-w-0">{cancelLabel}</span>
        </Button>
        <Button ref={discardButtonRef} variant="outline" onClick={onDiscard} disabled={saving} size="multiline">
          <span className="min-w-0">{discardLabel}</span>
        </Button>
        {canSave ? (
          <Button
            ref={saveButtonRef}
            onClick={onSave}
            disabled={saving}
            aria-busy={saving || undefined}
            size="multiline"
          >
            <LoadingActionContent loading={saving} loadingLabel={savingLabel}>
              {saveLabel}
            </LoadingActionContent>
          </Button>
        ) : null}
      </ConfirmDialogContent>
    </Dialog>
  );
}
