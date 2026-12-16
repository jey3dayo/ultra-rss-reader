import { Result } from "@praha/byethrow";
import type { TFunction } from "i18next";
import type { InferOutput } from "valibot";
import type { OpmlExportReceiptSchema } from "@/api/schemas";
import { revealExportedOpml } from "@/api/tauri-commands";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

export function announceOpmlExport(t: TFunction<"settings">, receipt: InferOutput<typeof OpmlExportReceiptSchema>) {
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

          Result.pipe(
            await revealExportedOpml(receipt.export_id),
            Result.inspectError(() => {
              const current = useUiStore.getState();
              if (current.toastMessage !== started.toastMessage || current.operationToast !== started.operationToast) {
                return;
              }
              console.error("Could not open the OPML save location.");
              current.showToast({
                message: t("account.export_opml_open_location_failed"),
                severity: "error",
                variant: "opml-export",
                persistent: current.toastMessage?.variant !== "sync-recovery",
              });
            }),
          );
        },
      },
    ],
  };
  useUiStore.getState().showToast(toast);
}
