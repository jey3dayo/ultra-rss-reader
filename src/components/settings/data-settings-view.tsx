import { type ChangeEvent, type ReactNode, useRef } from "react";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "@/components/settings/shared/settings-surface";
import { LabeledControlRow, SettingsInfoPopover, SurfaceCard } from "@/design-system";
import type { DatabaseSizeStatus, DataSettingsActionFailures } from "./hooks/use-data-settings-controller";

type DataSettingsViewProps = {
  title: string;
  databaseHeading: string;
  credentialStorageSection?: ReactNode;
  databaseSizeLabel: string;
  databaseSizeStatus: DatabaseSizeStatus;
  databaseSizeValue: string;
  databaseSizeLoadingLabel: string;
  databaseSizeErrorLabel: string;
  safetyHeading: string;
  safetySummary: string;
  safetyDescription: string;
  safetyChecklist: readonly string[];
  safetyInfoAriaLabel: string;
  backupLabel: string;
  backupSummary: string;
  backupDescription: string;
  backupInfoAriaLabel: string;
  backupActionLabel?: string;
  backingUp: boolean;
  settingsProfileHeading: string;
  settingsProfileDescription: string;
  settingsProfilePrivacyWarning: string;
  settingsProfileInfoAriaLabel: string;
  settingsProfileImportLabel: string;
  settingsProfileImportActionLabel?: string;
  settingsProfileExportLabel: string;
  settingsProfileExportActionLabel?: string;
  settingsProfileFileInputLabel: string;
  importingSettingsProfile: boolean;
  exportingSettingsProfile: boolean;
  optimizationHeading: string;
  vacuumSummary: string;
  vacuumDescription: string;
  vacuumInfoAriaLabel: string;
  vacuumLabel: string;
  vacuumActionLabel?: string;
  vacuuming: boolean;
  logsHeading: string;
  openLogDirDescription: string;
  openLogDirLabel: string;
  openLogDirActionLabel?: string;
  openingLogDir: boolean;
  actionFailures?: DataSettingsActionFailures;
  onVacuum: () => void;
  onBackupDatabase: () => void;
  onOpenLogDir: () => void;
  onImportSettingsProfile: (file: File) => void;
  onExportSettingsProfile: () => void;
};

const DATA_ACTION_ROW_CLASS_NAME = "lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6 [&>div:last-child]:lg:justify-end";

function DataSettingsErrorAlert({ message }: { message?: string | null }) {
  if (!message) {
    return null;
  }

  return (
    <SurfaceCard variant="info" tone="danger" padding="compact" role="alert" className="mt-2.5">
      <p className="text-sm leading-[1.5]">{message}</p>
    </SurfaceCard>
  );
}

export function DataSettingsView({
  title,
  databaseHeading,
  credentialStorageSection,
  databaseSizeLabel,
  databaseSizeStatus,
  databaseSizeValue,
  databaseSizeLoadingLabel,
  databaseSizeErrorLabel,
  safetyHeading,
  safetySummary,
  safetyDescription,
  safetyChecklist,
  safetyInfoAriaLabel,
  backupLabel,
  backupSummary,
  backupDescription,
  backupInfoAriaLabel,
  backupActionLabel,
  backingUp,
  settingsProfileHeading,
  settingsProfileDescription,
  settingsProfilePrivacyWarning,
  settingsProfileInfoAriaLabel,
  settingsProfileImportLabel,
  settingsProfileImportActionLabel,
  settingsProfileExportLabel,
  settingsProfileExportActionLabel,
  settingsProfileFileInputLabel,
  importingSettingsProfile,
  exportingSettingsProfile,
  optimizationHeading: _optimizationHeading,
  vacuumSummary,
  vacuumDescription,
  vacuumInfoAriaLabel,
  vacuumLabel,
  vacuumActionLabel,
  vacuuming,
  logsHeading,
  openLogDirDescription,
  openLogDirLabel,
  openLogDirActionLabel,
  openingLogDir,
  actionFailures,
  onVacuum,
  onBackupDatabase,
  onOpenLogDir,
  onImportSettingsProfile,
  onExportSettingsProfile,
}: DataSettingsViewProps) {
  const settingsProfileFileInputRef = useRef<HTMLInputElement | null>(null);
  const databaseSizeDisplayValue =
    databaseSizeStatus === "ready"
      ? databaseSizeValue
      : databaseSizeStatus === "loading"
        ? databaseSizeLoadingLabel
        : databaseSizeErrorLabel;
  const vacuumUnavailable = databaseSizeStatus !== "ready";
  const vacuumDescriptionText =
    databaseSizeStatus === "ready" ? vacuumSummary : `${vacuumSummary} ${databaseSizeDisplayValue}`;
  const settingsProfileActionUnavailable =
    backingUp || vacuuming || openingLogDir || importingSettingsProfile || exportingSettingsProfile;
  const vacuumActionUnavailable = backingUp || vacuuming || openingLogDir || vacuumUnavailable;
  const backupActionUnavailable =
    backingUp || vacuuming || openingLogDir || importingSettingsProfile || exportingSettingsProfile;
  const openLogDirActionUnavailable = backingUp || openingLogDir || vacuuming;

  const handleImportClick = () => {
    if (settingsProfileActionUnavailable) {
      return;
    }
    settingsProfileFileInputRef.current?.click();
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (file && !settingsProfileActionUnavailable) {
      onImportSettingsProfile(file);
    }
  };

  return (
    <SettingsContentLayout title={title} titleLayout="stacked-left" outerTestId="data-settings-root">
      <div className="grid max-w-[760px] gap-3.5">
        {credentialStorageSection}
        <SettingsSection heading={databaseHeading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
          <LabeledControlRow label={databaseSizeLabel} className="py-2.5">
            <span
              className="text-sm text-foreground-soft"
              data-database-size-status={databaseSizeStatus}
              role="status"
              aria-live="polite"
            >
              {databaseSizeDisplayValue}
            </span>
          </LabeledControlRow>
          <LabeledControlRow
            label={vacuumLabel}
            description={vacuumDescriptionText}
            labelAccessory={
              <SettingsInfoPopover title={vacuumLabel} content={vacuumDescription} ariaLabel={vacuumInfoAriaLabel} />
            }
            className={DATA_ACTION_ROW_CLASS_NAME}
          >
            {({ descriptionId }) => (
              <SettingsLoadingActionButton
                aria-describedby={descriptionId}
                size="standalone"
                disabled={vacuumActionUnavailable}
                loading={vacuuming}
                loadingLabel={vacuumActionLabel}
                onClick={onVacuum}
              >
                {vacuumActionLabel ?? vacuumLabel}
              </SettingsLoadingActionButton>
            )}
          </LabeledControlRow>
          <DataSettingsErrorAlert message={actionFailures?.vacuum} />
        </SettingsSection>

        <SettingsSection
          heading={safetyHeading}
          headingAccessory={
            <SettingsInfoPopover
              title={safetyHeading}
              content={
                <div className="space-y-2">
                  <p>{safetyDescription}</p>
                  <ol className="list-decimal space-y-1 pl-5">
                    {safetyChecklist.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ol>
                </div>
              }
              ariaLabel={safetyInfoAriaLabel}
            />
          }
          surface="flat"
          className={SETTINGS_SECTION_PADDING_CLASS}
          contentClassName="[&>*:last-child:not([role=alert])]:pb-0"
        >
          <p className="mb-2 border-b border-[var(--settings-shell-divider-border)] pb-2 text-(length:--font-size-sm) leading-5 text-foreground">
            {safetySummary}
          </p>
          <LabeledControlRow
            label={backupLabel}
            description={backupSummary}
            labelAccessory={
              <SettingsInfoPopover title={backupLabel} content={backupDescription} ariaLabel={backupInfoAriaLabel} />
            }
            className={DATA_ACTION_ROW_CLASS_NAME}
          >
            {({ descriptionId }) => (
              <SettingsLoadingActionButton
                aria-describedby={descriptionId}
                size="standalone"
                disabled={backupActionUnavailable}
                loading={backingUp}
                loadingLabel={backupActionLabel}
                onClick={onBackupDatabase}
              >
                {backupActionLabel ?? backupLabel}
              </SettingsLoadingActionButton>
            )}
          </LabeledControlRow>
          <DataSettingsErrorAlert message={actionFailures?.backup} />
        </SettingsSection>

        <SettingsSection heading={settingsProfileHeading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
          <LabeledControlRow
            label={settingsProfileExportLabel}
            description={settingsProfilePrivacyWarning}
            labelAccessory={
              <SettingsInfoPopover
                title={settingsProfileExportLabel}
                content={settingsProfileDescription}
                ariaLabel={settingsProfileInfoAriaLabel}
              />
            }
            className={DATA_ACTION_ROW_CLASS_NAME}
          >
            <SettingsLoadingActionButton
              size="standalone"
              disabled={settingsProfileActionUnavailable}
              loading={exportingSettingsProfile}
              loadingLabel={settingsProfileExportActionLabel}
              onClick={onExportSettingsProfile}
            >
              {settingsProfileExportActionLabel ?? settingsProfileExportLabel}
            </SettingsLoadingActionButton>
          </LabeledControlRow>
          <DataSettingsErrorAlert message={actionFailures?.exportProfile} />
          <LabeledControlRow
            label={settingsProfileImportLabel}
            description={settingsProfileFileInputLabel}
            className={DATA_ACTION_ROW_CLASS_NAME}
          >
            <input
              ref={settingsProfileFileInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label={settingsProfileFileInputLabel}
              disabled={settingsProfileActionUnavailable}
              onChange={handleImportFileChange}
            />
            <SettingsLoadingActionButton
              size="standalone"
              disabled={settingsProfileActionUnavailable}
              loading={importingSettingsProfile}
              loadingLabel={settingsProfileImportActionLabel}
              onClick={handleImportClick}
            >
              {settingsProfileImportActionLabel ?? settingsProfileImportLabel}
            </SettingsLoadingActionButton>
          </LabeledControlRow>
          <DataSettingsErrorAlert message={actionFailures?.importProfile} />
        </SettingsSection>

        <SettingsSection heading={logsHeading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
          <LabeledControlRow
            label={openLogDirLabel}
            description={openLogDirDescription}
            className={DATA_ACTION_ROW_CLASS_NAME}
          >
            <SettingsLoadingActionButton
              size="standalone"
              disabled={openLogDirActionUnavailable}
              loading={openingLogDir}
              loadingLabel={openLogDirActionLabel}
              onClick={onOpenLogDir}
            >
              {openLogDirActionLabel ?? openLogDirLabel}
            </SettingsLoadingActionButton>
          </LabeledControlRow>
          <DataSettingsErrorAlert message={actionFailures?.openLogDir} />
        </SettingsSection>
      </div>
    </SettingsContentLayout>
  );
}
