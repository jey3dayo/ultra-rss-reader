import type { TFunction } from "i18next";
import type { ComponentProps } from "react";
import type { AccountDangerZoneView } from "@/components/settings/account-detail/danger-zone-view";
import type { AccountDetailAccount } from "@/components/settings/account-detail/types";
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
    deleteLabel: t("account.delete_account"),
    onRequestDelete: controller.handleRequestDelete,
    disabled: isSetupActive,
    dataNotice: isQuarantined ? undefined : t("account.data_moved_notice"),
    openSyncLabel: isQuarantined ? undefined : t("sync.open_settings"),
    onOpenSync: isQuarantined ? undefined : onOpenSync,
    focusOpmlAccountId: account.id,
  };
}
