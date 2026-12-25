import { useTranslation } from "react-i18next";
import { ConfirmDialogView } from "@/design-system";
import type { ToastAction } from "@/lib/ui/toast.types";
import { useSubscriptionReviewStore } from "@/stores/subscription-review-store";
import { useUiStore } from "@/stores/ui-store";

type ResetKeptDialogProps = {
  open: boolean;
  accountId: string | null;
  accountName: string;
  keptCount: number;
  onOpenChange: (open: boolean) => void;
  onReset: () => void;
};

export function ResetKeptDialog({
  open,
  accountId,
  accountName,
  keptCount,
  onOpenChange,
  onReset,
}: ResetKeptDialogProps) {
  const { t } = useTranslation("subscriptions");
  const { t: tc } = useTranslation("common");
  const showToast = useUiStore((state) => state.showToast);

  const confirmReset = () => {
    onOpenChange(false);
    if (accountId === null) {
      return;
    }
    const snapshot = useSubscriptionReviewStore.getState().clear(accountId);
    onReset();
    const action: ToastAction = {
      label: t("decision_undo_keep"),
      onClick: () => {
        useSubscriptionReviewStore.getState().restore(accountId, snapshot);
        useUiStore.getState().clearToastForAction(action);
      },
    };
    showToast({
      message: t("kept_reset_done", { count: keptCount }),
      actions: [action],
    });
  };

  return (
    <ConfirmDialogView
      open={open}
      title={t("kept_reset_dialog_title")}
      message={t("kept_reset_dialog_message", { account: accountName, count: keptCount })}
      actionLabel={t("kept_banner_reset")}
      cancelLabel={tc("cancel")}
      onOpenChange={onOpenChange}
      onConfirm={confirmReset}
      onCancel={() => onOpenChange(false)}
    />
  );
}
