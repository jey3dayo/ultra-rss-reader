import { cn } from "cn";
import { type ReactNode, useEffect, useRef } from "react";
import type { NotificationHistorySeverity } from "@/api/schemas";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "@/components/settings/shared/settings-surface";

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
  clearLabel: string;
  clearingLabel: string;
  clearing: boolean;
  onClear: () => void;
  warningLabel: string;
  errorSeverityLabel: string;
  accountLabel: string;
  feedLabel: string;
  onReload: () => void;
  logDirectorySection: ReactNode;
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
  clearLabel,
  clearingLabel,
  clearing,
  onClear,
  warningLabel,
  errorSeverityLabel,
  accountLabel,
  feedLabel,
  onReload,
  logDirectorySection,
}: HistoryAndLogsSettingsViewProps) {
  const emptyStateRef = useRef<HTMLParagraphElement>(null);
  const previousEntryCountRef = useRef(entries.length);

  useEffect(() => {
    const previousEntryCount = previousEntryCountRef.current;
    previousEntryCountRef.current = entries.length;
    if (status === "ready" && previousEntryCount > 0 && entries.length === 0) {
      emptyStateRef.current?.focus();
    }
  }, [entries.length, status]);

  return (
    <SettingsContentLayout title={title} outerTestId="history-and-logs-settings-root">
      <div className="grid min-w-0 gap-3.5">
        {logDirectorySection}
        <SettingsSection
          heading={failuresHeading}
          surface="flat"
          className={cn(SETTINGS_SECTION_PADDING_CLASS, "min-w-0")}
        >
          <div className="mb-3 flex min-w-0 flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 flex-1 wrap-anywhere text-sm leading-[1.5] text-foreground-soft">{description}</p>
            {status === "ready" && entries.length > 0 ? (
              <SettingsLoadingActionButton
                size="compact"
                tone="danger"
                disabled={clearing}
                loading={clearing}
                loadingLabel={clearingLabel}
                onClick={onClear}
              >
                {clearLabel}
              </SettingsLoadingActionButton>
            ) : null}
          </div>
          {status === "loading" ? (
            <p role="status" aria-live="polite" className="wrap-anywhere text-sm text-foreground-soft">
              {loadingLabel}
            </p>
          ) : status === "error" ? (
            <div className="min-w-0 space-y-3">
              <p role="alert" className="wrap-anywhere text-sm leading-[1.5] text-state-danger-foreground">
                {errorLabel}
              </p>
              <div className="flex justify-end">
                <SettingsActionButton size="standalone" disabled={reloading} onClick={onReload}>
                  {reloadLabel}
                </SettingsActionButton>
              </div>
            </div>
          ) : entries.length === 0 ? (
            <p ref={emptyStateRef} tabIndex={-1} className="wrap-anywhere text-sm leading-[1.5] text-foreground-soft">
              {emptyLabel}
            </p>
          ) : (
            <ul className="min-w-0 space-y-2.5" aria-label={failuresHeading}>
              {entries.map((entry) => (
                <li
                  key={entry.key}
                  className="min-w-0 rounded-md border border-[var(--settings-shell-divider-border)] px-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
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
                  <p className="mt-1.5 min-w-0 wrap-anywhere text-sm leading-[1.5] text-foreground">{entry.message}</p>
                  {entry.accountName || entry.feedTitle ? (
                    <p className="mt-1 min-w-0 wrap-anywhere text-xs leading-[1.5] text-foreground-soft">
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
      </div>
    </SettingsContentLayout>
  );
}
