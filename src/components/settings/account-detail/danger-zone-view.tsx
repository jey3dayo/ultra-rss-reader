import { type ChangeEvent, useEffect, useId, useRef } from "react";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { DeleteButton, SurfaceCard } from "@/design-system";

type AccountDangerZoneViewProps = {
  dataHeading: string;
  dangerHeading: string;
  importLabel: string;
  focusOpmlImport?: boolean;
  onOpmlImportFocused?: () => void;
  importingLabel?: string;
  exportLabel: string;
  exportingLabel?: string;
  deleteLabel: string;
  onImport: (file: File) => void;
  onExport: () => void;
  onRequestDelete: () => void;
  importing?: boolean;
  exporting?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  dataSectionErrorMessage?: string | null;
  opmlImportSummary?: string | null;
  localSyncNotice?: string;
  localSyncOpenLabel?: string;
  feedTagTransferNotice?: string;
  openSyncLabel?: string;
  onOpenSync?: () => void;
};

export function AccountDangerZoneView({
  dataHeading,
  dangerHeading,
  importLabel,
  focusOpmlImport,
  onOpmlImportFocused,
  importingLabel,
  exportLabel,
  exportingLabel,
  deleteLabel,
  onImport,
  onExport,
  onRequestDelete,
  importing = false,
  exporting = false,
  disabled = false,
  disabledReason,
  dataSectionErrorMessage,
  opmlImportSummary,
  localSyncNotice,
  localSyncOpenLabel,
  feedTagTransferNotice,
  openSyncLabel,
  onOpenSync,
}: AccountDangerZoneViewProps) {
  const disabledReasonId = useId();
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const importActionRef = useRef<HTMLButtonElement | null>(null);
  const showDisabledReason = disabled && disabledReason != null && disabledReason.trim().length > 0;
  const importDisabled = disabled || importing || exporting;
  const exportDisabled = disabled || importing || exporting;
  useEffect(() => {
    const action = importActionRef.current;
    if (!focusOpmlImport || importDisabled || !action) return;
    action.scrollIntoView?.({ block: "nearest" });
    action.focus();
    onOpmlImportFocused?.();
  }, [focusOpmlImport, importDisabled, onOpmlImportFocused]);
  const handleImportClick = () => {
    if (importDisabled) return;
    importInputRef.current?.click();
  };
  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file && !importDisabled) {
      onImport(file);
    }
  };

  return (
    <>
      <SettingsSection heading={dataHeading} surface="flat" className="mt-6" contentClassName="pt-1">
        {dataSectionErrorMessage ? (
          <SurfaceCard variant="info" tone="danger" padding="compact" role="alert" className="mb-4">
            <p className="text-sm leading-[1.5]">{dataSectionErrorMessage}</p>
          </SurfaceCard>
        ) : null}
        {opmlImportSummary ? (
          <p role="status" className="mb-3 text-sm text-foreground-soft">
            {opmlImportSummary}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <input
            ref={importInputRef}
            data-testid="opml-import-input"
            type="file"
            accept=".opml,.xml"
            aria-label={importLabel}
            className="hidden"
            disabled={importDisabled}
            tabIndex={-1}
            onChange={handleImportFileChange}
          />
          <SettingsLoadingActionButton
            ref={importActionRef}
            size="standalone"
            onClick={handleImportClick}
            loading={importing}
            loadingLabel={importingLabel}
            disabled={importDisabled}
          >
            {importLabel}
          </SettingsLoadingActionButton>
          <SettingsLoadingActionButton
            size="standalone"
            onClick={onExport}
            loading={exporting}
            loadingLabel={exportingLabel}
            disabled={exportDisabled}
          >
            {exportLabel}
          </SettingsLoadingActionButton>
        </div>
        {localSyncNotice && localSyncOpenLabel && onOpenSync ? (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <p className="text-sm leading-[1.5] text-foreground-soft">{localSyncNotice}</p>
            <SettingsActionButton size="compact" onClick={onOpenSync}>
              {localSyncOpenLabel}
            </SettingsActionButton>
          </div>
        ) : null}
        {feedTagTransferNotice && openSyncLabel && onOpenSync ? (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <p className="text-sm leading-[1.5] text-foreground-soft">{feedTagTransferNotice}</p>
            <SettingsActionButton size="compact" onClick={onOpenSync}>
              {openSyncLabel}
            </SettingsActionButton>
          </div>
        ) : null}
      </SettingsSection>

      <SettingsSection
        heading={dangerHeading}
        surface="flat"
        className="mt-3"
        headingClassName="text-state-danger-foreground"
        contentClassName="pt-1"
      >
        <DeleteButton
          onClick={onRequestDelete}
          disabled={disabled}
          aria-describedby={showDisabledReason ? disabledReasonId : undefined}
          className="w-full justify-center text-sm sm:w-auto"
        >
          {deleteLabel}
        </DeleteButton>
        {showDisabledReason ? (
          <p id={disabledReasonId} className="mt-2 max-w-[32rem] text-sm text-foreground-soft">
            {disabledReason}
          </p>
        ) : null}
      </SettingsSection>
    </>
  );
}
