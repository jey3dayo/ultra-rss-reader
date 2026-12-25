import { useTranslation } from "react-i18next";
import { useOpenSyncFolder } from "@/components/settings/hooks/use-open-sync-folder";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsErrorCard } from "./settings-error-card";

type SyncFolderLocationProps = {
  accountId: string;
  folderName?: string | null;
  folderPath?: string | null;
  disabled?: boolean;
};

export function SyncFolderLocation({ accountId, folderName, folderPath, disabled = false }: SyncFolderLocationProps) {
  const { t } = useTranslation("settings");
  const { opening, failed, open } = useOpenSyncFolder(accountId);
  const displayPath = folderPath ?? folderName;
  if (!displayPath) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-1/60 px-3 py-2">
        <div className="min-w-0">
          <p className="text-xs text-foreground-soft">{t("sync.folder_location")}</p>
          <p className="break-all text-sm font-medium text-foreground select-text">{displayPath}</p>
        </div>
        <SettingsLoadingActionButton
          size="compact"
          disabled={disabled}
          loading={opening}
          loadingLabel={t("sync.opening_folder")}
          onClick={() => void open()}
        >
          {t("sync.open_folder")}
        </SettingsLoadingActionButton>
      </div>
      {failed ? <SettingsErrorCard message={t("sync.open_folder_failed")} /> : null}
    </div>
  );
}
