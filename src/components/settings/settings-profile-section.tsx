import { type ChangeEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "@/components/settings/shared/settings-surface";
import { LabeledControlRow, SettingsInfoPopover, SurfaceCard } from "@/design-system";
import type { SettingsProfileActionFailures } from "./hooks/settings-profile-actions";

type SettingsProfileSectionProps = {
  exporting: boolean;
  importing: boolean;
  actionFailures: SettingsProfileActionFailures;
  onExport: () => void;
  onImport: (file: File) => void;
};

const SETTINGS_PROFILE_ROW_CLASS_NAME =
  "lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6 [&>div:last-child]:lg:justify-end";

function SettingsProfileErrorAlert({ message }: { message?: string | null }) {
  if (!message) {
    return null;
  }

  return (
    <SurfaceCard variant="info" tone="danger" padding="compact" role="alert" className="mt-2.5">
      <p className="text-sm leading-[1.5]">{message}</p>
    </SurfaceCard>
  );
}

export function SettingsProfileSection({
  exporting,
  importing,
  actionFailures,
  onExport,
  onImport,
}: SettingsProfileSectionProps) {
  const { t } = useTranslation("settings");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const unavailable = exporting || importing;

  const handleImportClick = () => {
    if (unavailable) {
      return;
    }
    fileInputRef.current?.click();
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (file && !unavailable) {
      onImport(file);
    }
  };

  return (
    <SettingsSection
      heading={t("data.settings_profile")}
      headingControlId="settings-profile"
      surface="flat"
      className={SETTINGS_SECTION_PADDING_CLASS}
    >
      <LabeledControlRow
        label={t("data.settings_profile_export")}
        description={t("data.settings_profile_privacy_warning")}
        labelAccessory={
          <SettingsInfoPopover
            title={t("data.settings_profile_export")}
            content={t("data.settings_profile_description")}
            ariaLabel={t("data.settings_profile_info_aria_label")}
          />
        }
        className={SETTINGS_PROFILE_ROW_CLASS_NAME}
      >
        <SettingsLoadingActionButton
          size="standalone"
          disabled={unavailable}
          loading={exporting}
          loadingLabel={t("data.settings_profile_exporting")}
          onClick={onExport}
        >
          {exporting ? t("data.settings_profile_exporting") : t("data.settings_profile_export")}
        </SettingsLoadingActionButton>
      </LabeledControlRow>
      <SettingsProfileErrorAlert message={actionFailures.exportProfile} />
      <LabeledControlRow
        label={t("data.settings_profile_import")}
        description={t("data.settings_profile_file_input")}
        className={SETTINGS_PROFILE_ROW_CLASS_NAME}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          aria-label={t("data.settings_profile_file_input")}
          disabled={unavailable}
          onChange={handleImportFileChange}
        />
        <SettingsLoadingActionButton
          size="standalone"
          disabled={unavailable}
          loading={importing}
          loadingLabel={t("data.settings_profile_importing")}
          onClick={handleImportClick}
        >
          {importing ? t("data.settings_profile_importing") : t("data.settings_profile_import")}
        </SettingsLoadingActionButton>
      </LabeledControlRow>
      <SettingsProfileErrorAlert message={actionFailures.importProfile} />
    </SettingsSection>
  );
}
