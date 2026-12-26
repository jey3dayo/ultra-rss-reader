import { useEffect, useId } from "react";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { DeleteButton } from "@/design-system";
import { useUiStore } from "@/stores/ui-store";

type AccountDangerZoneViewProps = {
  dataHeading: string;
  dangerHeading: string;
  importLabel?: string;
  focusOpmlImport?: boolean;
  focusOpmlAccountId?: string;
  onOpmlImportFocused?: () => void;
  importingLabel?: string;
  exportLabel?: string;
  exportingLabel?: string;
  deleteLabel: string;
  onImport?: (file: File) => void;
  onExport?: () => void;
  onRequestDelete: () => void;
  importing?: boolean;
  exporting?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  dataSectionErrorMessage?: string | null;
  opmlImportSummary?: string | null;
  dataNotice?: string;
  openSyncLabel?: string;
  onOpenSync?: () => void;
};

export function AccountDangerZoneView({
  dataHeading,
  dangerHeading,
  deleteLabel,
  onRequestDelete,
  disabled = false,
  disabledReason,
  dataNotice,
  openSyncLabel,
  onOpenSync,
  focusOpmlImport,
  focusOpmlAccountId,
}: AccountDangerZoneViewProps) {
  const disabledReasonId = useId();
  const showDisabledReason = disabled && disabledReason != null && disabledReason.trim().length > 0;

  useEffect(() => {
    if (!focusOpmlImport || !onOpenSync) return;
    onOpenSync();
    // openSettings clears the first-run intent, so re-arm it for the sync screen to focus the OPML import.
    if (focusOpmlAccountId) {
      useUiStore.setState({ settingsFirstRunIntent: { phase: "focus-opml", accountId: focusOpmlAccountId } });
    }
  }, [focusOpmlImport, focusOpmlAccountId, onOpenSync]);

  return (
    <>
      <SettingsSection heading={dataHeading} surface="flat" className="mt-6" contentClassName="pt-1">
        {dataNotice && openSyncLabel && onOpenSync ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <p className="text-sm leading-[1.5] text-foreground-soft">{dataNotice}</p>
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
