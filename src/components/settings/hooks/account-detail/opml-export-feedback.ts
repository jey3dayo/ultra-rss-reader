import { Result } from "@praha/byethrow";
import type { TFunction } from "i18next";
import type { OpmlExportReceipt } from "@/api/schemas";
import { revealExportedOpml } from "@/api/tauri-commands";
import type { ToastAction, ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";
import { visibleToastSlot } from "@/stores/ui-store-dialog-actions";

export function announceOpmlExport(t: TFunction<"settings">, receipt: OpmlExportReceipt) {
  const action: ToastAction = {
    label: t("account.export_opml_open_location"),
    onClick: async () => {
      const started = useUiStore.getState();
      if (!visibleToastSlot(started, toast)) return;

      const pending: ToastData = {
        ...toast,
        message: t("account.export_opml_opening_location"),
        persistent: true,
        actions: [{ ...action, disabled: true, focusableWhenDisabled: true }],
      };
      started.showToast(pending, { replaceCurrent: toast });
      const result = await revealExportedOpml(receipt.export_id);
      const current = useUiStore.getState();
      if (!visibleToastSlot(current, pending)) return;

      if (!Result.isFailure(result)) {
        current.showToast(toast, { replaceCurrent: pending });
        return;
      }

      console.error("Could not open the OPML save location.");
      current.showToast(
        {
          message: t("account.export_opml_open_location_failed"),
          severity: "error",
          variant: "opml-export",
          persistent: true,
        },
        { replaceCurrent: pending },
      );
    },
  };
  const toast: ToastData = {
    message: t("account.export_opml_saved", { fileName: receipt.file_name }),
    variant: "opml-export",
    severity: "success",
    actions: [action],
  };
  useUiStore.getState().showToast(toast);
}
