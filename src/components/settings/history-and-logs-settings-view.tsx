import type { NotificationHistorySeverity } from "@/api/schemas";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "@/components/settings/shared/settings-surface";
import { LabeledControlRow } from "@/design-system";

export type HistoryAndLogsEntryViewModel = {
  key: string;
  recordedAt: string;
  recordedAtLabel: string;
  severity: NotificationHistorySeverity;
  message: string;
  accountName: string | null;
  feedTitle: string | null;
};

export type HistoryAndLogsStatus = "loading" | "ready" | "error";

type HistoryAndLogsSettingsViewProps = {
  title: string;
  failuresHeading: string;
  description: string;
  status: HistoryAndLogsStatus;
  entries: readonly HistoryAndLogsEntryViewModel[];
  loadingLabel: string;
  emptyLabel: string;
  errorLabel: string;
  reloadLabel: string;
  reloading: boolean;
  warningLabel: string;
  errorSeverityLabel: string;
  accountLabel: string;
  feedLabel: string;
  onReload: () => void;
  logsHeading: string;
  openLogDirDescription: string;
  openLogDirLabel: string;
  openLogDirActionLabel?: string;
  openingLogDir: boolean;
  openLogDirError: string | null;
  onOpenLogDir: () => void;
};

export function HistoryAndLogsSettingsView({
  title,
  failuresHeading,
  description,
  status,
  entries,
  loadingLabel,
  emptyLabel,
  errorLabel,
  reloadLabel,
  reloading,
  warningLabel,
  errorSeverityLabel,
  accountLabel,
  feedLabel,
  onReload,
  logsHeading,
  openLogDirDescription,
  openLogDirLabel,
  openLogDirActionLabel,
  openingLogDir,
  openLogDirError,
  onOpenLogDir,
}: HistoryAndLogsSettingsViewProps) {
  return (
    <SettingsContentLayout title={title} titleLayout="stacked-left" outerTestId="history-and-logs-settings-root">
      <div className="grid max-w-[760px] gap-3.5">
        <SettingsSection heading={failuresHeading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
          <p className="mb-3 text-sm leading-[1.5] text-foreground-soft">{description}</p>
          {status === "loading" ? (
            <p role="status" aria-live="polite" className="text-sm text-foreground-soft">
              {loadingLabel}
            </p>
          ) : status === "error" ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm leading-[1.5] text-state-danger-foreground">
                {errorLabel}
              </p>
              <div className="flex justify-end">
                <SettingsActionButton size="standalone" disabled={reloading} onClick={onReload}>
                  {reloadLabel}
                </SettingsActionButton>
              </div>
            </div>
          ) : entries.length === 0 ? (
            <p className="text-sm leading-[1.5] text-foreground-soft">{emptyLabel}</p>
          ) : (
            <ul className="space-y-2.5" aria-label={failuresHeading}>
              {entries.map((entry) => (
                <li
                  key={entry.key}
                  className="rounded-md border border-[var(--settings-shell-divider-border)] px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span
                      className={
                        entry.severity === "error"
                          ? "rounded-full bg-state-danger-surface px-2 py-0.5 text-xs font-medium text-state-danger-foreground"
                          : "rounded-full bg-state-warning-surface px-2 py-0.5 text-xs font-medium text-state-warning-foreground"
                      }
                    >
                      {entry.severity === "error" ? errorSeverityLabel : warningLabel}
                    </span>
                    <time dateTime={entry.recordedAt} className="text-xs text-foreground-soft tabular-nums">
                      {entry.recordedAtLabel}
                    </time>
                  </div>
                  <p className="mt-1.5 break-words text-sm leading-[1.5] text-foreground">{entry.message}</p>
                  {entry.accountName || entry.feedTitle ? (
                    <p className="mt-1 text-xs leading-[1.5] text-foreground-soft">
                      {entry.accountName ? `${accountLabel}: ${entry.accountName}` : null}
                      {entry.accountName && entry.feedTitle ? " · " : null}
                      {entry.feedTitle ? `${feedLabel}: ${entry.feedTitle}` : null}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </SettingsSection>

        <SettingsSection heading={logsHeading} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
          <LabeledControlRow label={openLogDirLabel} description={openLogDirDescription}>
            <SettingsLoadingActionButton
              size="standalone"
              disabled={openingLogDir}
              loading={openingLogDir}
              loadingLabel={openLogDirActionLabel}
              onClick={onOpenLogDir}
            >
              {openLogDirActionLabel ?? openLogDirLabel}
            </SettingsLoadingActionButton>
          </LabeledControlRow>
          {openLogDirError ? (
            <p role="alert" className="mt-2.5 text-sm leading-[1.5] text-state-danger-foreground">
              {openLogDirError}
            </p>
          ) : null}
        </SettingsSection>
      </div>
    </SettingsContentLayout>
  );
}
