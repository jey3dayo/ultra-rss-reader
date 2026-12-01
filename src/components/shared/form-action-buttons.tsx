import { LoadingActionContent } from "@/components/shared/loading-action-content";
import { Button } from "@/components/ui/button";

const FORM_ACTION_BUTTON_CLASS_NAME = "min-w-18 px-3 touch:h-11";

type FormActionButtonsProps = {
  cancelLabel: string;
  submitLabel: string;
  submittingLabel?: string;
  loading?: boolean;
  submitDisabled?: boolean;
  cancelDisabled?: boolean;
  onCancel: () => void;
  onSubmit?: () => void;
  cancelType?: "button" | "submit";
  submitType?: "button" | "submit";
};

export function FormActionButtons({
  cancelLabel,
  submitLabel,
  submittingLabel,
  loading = false,
  submitDisabled = false,
  cancelDisabled = false,
  onCancel,
  onSubmit,
  cancelType = "button",
  submitType = "button",
}: FormActionButtonsProps) {
  const submitBlocked = loading || submitDisabled;

  const handleSubmit = () => {
    if (submitBlocked) {
      return;
    }

    onSubmit?.();
  };

  return (
    <div
      data-slot="form-action-buttons"
      className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end"
    >
      <Button
        type={cancelType}
        variant="outline"
        onClick={onCancel}
        disabled={cancelDisabled}
        className={FORM_ACTION_BUTTON_CLASS_NAME}
      >
        {cancelLabel}
      </Button>
      <Button
        type={submitType}
        onClick={handleSubmit}
        disabled={submitBlocked}
        aria-busy={loading || undefined}
        className={FORM_ACTION_BUTTON_CLASS_NAME}
      >
        <LoadingActionContent loading={loading} loadingLabel={submittingLabel}>
          {submitLabel}
        </LoadingActionContent>
      </Button>
    </div>
  );
}
