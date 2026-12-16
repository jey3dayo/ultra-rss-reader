import { Result } from "@praha/byethrow";
import type { TFunction } from "i18next";
import type { OpmlExportReceipt } from "@/api/schemas";
import { revealExportedOpml } from "@/api/tauri-commands";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

export function announceOpmlExport(t: TFunction<"settings">, receipt: OpmlExportReceipt) {
  const toast: ToastData = {
    message: t("account.export_opml_saved", { fileName: receipt.file_name }),
    variant: "opml-export",
    severity: "success",
    actions: [
      {
        label: t("account.export_opml_open_location"),
        onClick: async () => {
          const started = useUiStore.getState();
          if (started.toastMessage !== toast && started.operationToast !== toast) return;

          const pending: ToastData = { ...toast, persistent: true, actions: undefined };
          started.showToast(pending, { replaceCurrent: toast });
          const result = await revealExportedOpml(receipt.export_id);
          const current = useUiStore.getState();
          if (current.toastMessage !== pending && current.operationToast !== pending) return;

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
              persistent: current.toastMessage === pending,
            },
            { replaceCurrent: pending },
          );
        },
      },
    ],
  };
  useUiStore.getState().showToast(toast);
}
