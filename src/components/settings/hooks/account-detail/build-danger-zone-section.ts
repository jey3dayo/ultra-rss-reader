import type { TFunction } from "i18next";
import type { ComponentProps } from "react";
import type { AccountDangerZoneView } from "@/components/settings/account-detail/danger-zone-view";
import type { AccountDetailAccount } from "@/components/settings/account-detail/types";
import { isLocalAccount } from "./account-kind";
import type { AccountDetailControllerResult } from "./use-account-detail-controller";

type DangerZoneProps = ComponentProps<typeof AccountDangerZoneView>;

type BuildDangerZoneSectionParams = {
  account: AccountDetailAccount;
  controller: AccountDetailControllerResult;
  t: TFunction<"settings">;
  isSetupActive: boolean;
  isQuarantined: boolean;
  onOpenSync: () => void;
};

export function buildDangerZoneSection({
  account,
  controller,
  t,
  isSetupActive,
  isQuarantined,
  onOpenSync,
}: BuildDangerZoneSectionParams): DangerZoneProps {
  return {
    dataHeading: t("account.data_section"),
    dangerHeading: t("account.danger_zone"),
    importLabel: t("account.import_opml"),
    importingLabel: t("account.importing_opml"),
    exportLabel: t("account.export_opml"),
    exportingLabel: t("account.exporting_opml"),
    deleteLabel: t("account.delete_account"),
    onImport: controller.handleImportOpml,
    onExport: controller.handleExportOpml,
    onRequestDelete: controller.handleRequestDelete,
    importing: controller.importingOpml,
    exporting: controller.exportingOpml,
    disabled: isSetupActive,
    dataSectionErrorMessage: controller.dataSectionErrorMessage,
    opmlImportSummary: controller.opmlImportSummary,
    localSyncNotice: isLocalAccount(account) && !isQuarantined ? t("account.local_sync_moved") : undefined,
    localSyncOpenLabel: isLocalAccount(account) && !isQuarantined ? t("sync.open_settings") : undefined,
    feedTagTransferNotice: isQuarantined ? undefined : t("account.feed_tag_transfer_moved"),
    openSyncLabel: isQuarantined ? undefined : t("tag_sync.open_settings"),
    onOpenSync: isQuarantined ? undefined : onOpenSync,
  };
}
