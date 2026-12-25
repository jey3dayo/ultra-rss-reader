import { useTranslation } from "react-i18next";
import { useOpenLogDir } from "@/components/settings/hooks/use-open-log-dir";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { LabeledControlRow } from "@/design-system";
import { useUiStore } from "@/stores/ui-store";
import { SettingsSection } from "./settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "./settings-surface";

export function LogDirectorySection() {
  const { t } = useTranslation("settings");
  const showToast = useUiStore((s) => s.showToast);
  const setSettingsLoading = useUiStore((s) => s.setSettingsLoading);
  const { openingLogDir, openLogDirError, handleOpenLogDir } = useOpenLogDir({ t, showToast, setSettingsLoading });
  const actionLabel = openingLogDir ? t("history_and_logs.opening_log_dir") : t("history_and_logs.open_log_dir");

  return (
    <SettingsSection heading={t("history_and_logs.logs")} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
      <LabeledControlRow
        label={t("history_and_logs.open_log_dir")}
        description={t("history_and_logs.open_log_dir_description")}
      >
        <SettingsLoadingActionButton
          size="standalone"
          disabled={openingLogDir}
          loading={openingLogDir}
          loadingLabel={actionLabel}
          onClick={() => void handleOpenLogDir()}
        >
          {actionLabel}
        </SettingsLoadingActionButton>
      </LabeledControlRow>
      {openLogDirError ? (
        <p role="alert" className="mt-2.5 text-sm leading-[1.5] text-state-danger-foreground">
          {openLogDirError}
        </p>
      ) : null}
    </SettingsSection>
  );
}
