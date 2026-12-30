import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { IssuePathItem } from "valibot";
import { safeParse } from "valibot";
import { type SyncProgressEventDto, SyncProgressEventSchema } from "@/api/schemas/sync-progress";
import {
  type SyncCompletedPayload,
  SyncCompletedPayloadSchema,
  type SyncWarningPayload,
  SyncWarningPayloadSchema,
} from "@/api/schemas/sync-result";
import { accountSyncStatusQueryKey, useAccountSyncStatus } from "@/hooks/use-account-sync-status";
import { formatAccountLastSuccessLabel } from "@/lib/account/account-sync-status-format";
import { buildManualSyncFailureToast, createSyncFeedbackToastActions } from "@/lib/actions";
import i18n from "@/lib/i18n";
import { invalidateQueryKeysLogOnly } from "@/lib/query/query-invalidation";
import { attachTauriListeners, listenTauriEvent } from "@/lib/runtime/tauri-event-listeners";
import {
  getManualSyncCooldownUntil,
  setManualSyncCooldownListenerErrorReporterForDiagnostics,
  subscribeManualSyncCooldown,
  triggerManualSyncWithCooldown,
} from "@/lib/sync/manual-sync";
import { buildSyncFeedbackToast, summarizeSyncResult, summarizeSyncWarnings } from "@/lib/sync/sync-result-feedback";
import type { ToastData } from "@/lib/ui/toast.types";
import { getManualSyncCooldownRemainingMs, isManualSyncCoolingDown, useUiStore } from "@/stores/ui-store";
import { resolveSidebarSyncFeedbackMessage } from "../../sidebar-sync-feedback";

export type SidebarSyncResult = {
  handleSync: () => Promise<void>;
  lastSyncedLabel: string;
  syncTooltipLabel: string | null;
  isSyncCoolingDown: boolean;
};

type SidebarSyncProgressPayload = SyncProgressEventDto;
type SidebarSyncWarningPayload = SyncWarningPayload;
type SidebarSyncCompletedPayload = SyncCompletedPayload;
type SidebarSyncStatusInvalidationOwner = "background-sync-completed" | "manual-sync-completed";

type SidebarSyncParams = {
  selectedAccountId: string | null;
  showToast: (message: string | ToastData) => void;
};

const malformedSyncEventWarnings = new Set<string>();

function extractTauriEventPayload(event: unknown): unknown {
  return typeof event === "object" && event !== null && "payload" in event ? event.payload : event;
}

function getPayloadType(payload: unknown) {
  if (payload === null) {
    return "null";
  }
  if (Array.isArray(payload)) {
    return "array";
  }
  return typeof payload;
}

function reportMalformedSyncEventOnce(
  eventName: string,
  payload: unknown,
  error: { issues: ReadonlyArray<{ path?: readonly IssuePathItem[] }> },
) {
  const issuePath = error.issues[0]?.path?.map((item) => String(item.key)).join(".");
  const issue = issuePath ? issuePath : "payload";
  const warningKey = `${eventName}:${issue}`;
  if (malformedSyncEventWarnings.has(warningKey)) {
    return;
  }
  malformedSyncEventWarnings.add(warningKey);
  console.warn(`Ignored malformed ${eventName} payload: payloadType=${getPayloadType(payload)} issue=${issue}`);
}

function reportManualSyncCooldownListenerDiagnostics(errors: readonly unknown[]) {
  console.warn("Manual sync cooldown listener diagnostics:", {
    errorCount: errors.length,
    errors,
  });
}

export function resolveSidebarSyncProgressPayload(event: unknown): SidebarSyncProgressPayload | null {
  const payload = extractTauriEventPayload(event);
  const result = safeParse(SyncProgressEventSchema, payload);
  if (!result.success) {
    reportMalformedSyncEventOnce("sync-progress", payload, result);
    return null;
  }
  return result.output;
}

export function resolveSidebarSyncWarningPayload(event: unknown): SidebarSyncWarningPayload | null {
  const payload = extractTauriEventPayload(event);
  const result = safeParse(SyncWarningPayloadSchema, payload);
  if (!result.success) {
    reportMalformedSyncEventOnce("sync-warning", payload, result);
    return null;
  }
  return result.output;
}

export function isSidebarSyncCompletedPayload(event: unknown): boolean {
  const payload = extractTauriEventPayload(event);
  const result = safeParse(SyncCompletedPayloadSchema, payload);
  if (!result.success) {
    reportMalformedSyncEventOnce("sync-completed", payload, result);
    return false;
  }
  return true;
}

export function resetSidebarSyncDiagnosticsForTests() {
  malformedSyncEventWarnings.clear();
}

export function resolveSidebarLastSyncedLabel({
  selectedAccountId,
  lastSuccessAt,
  isPending,
  isError,
  language,
  labels,
}: {
  selectedAccountId: string | null;
  lastSuccessAt: string | null | undefined;
  isPending: boolean;
  isError: boolean;
  language: string;
  labels: {
    todayAt: (time: string) => string;
    dateAt: (date: string, time: string) => string;
    checkingSyncStatus: string;
    syncStatusUnavailable: string;
    notSyncedYet: string;
  };
}): string {
  const lastSuccessLabel = formatAccountLastSuccessLabel(lastSuccessAt ?? undefined, language);
  if (lastSuccessLabel) {
    if (lastSuccessLabel.isToday) {
      return labels.todayAt(lastSuccessLabel.time);
    }

    return labels.dateAt(lastSuccessLabel.date, lastSuccessLabel.time);
  }

  if (selectedAccountId && isPending) {
    return labels.checkingSyncStatus;
  }

  if (selectedAccountId && isError) {
    return labels.syncStatusUnavailable;
  }

  return labels.notSyncedYet;
}

export function useSidebarSync({ selectedAccountId, showToast }: SidebarSyncParams): SidebarSyncResult {
  const { t } = useTranslation("sidebar");
  const queryClient = useQueryClient();
  const syncStatusQuery = useAccountSyncStatus(selectedAccountId);
  const applySyncProgress = useUiStore((s) => s.applySyncProgress);
  const clearSyncProgress = useUiStore((s) => s.clearSyncProgress);
  const reconcileSyncProgressWithNativeState = useUiStore((s) => s.reconcileSyncProgressWithNativeState);
  const setManualSyncCooldownUntil = useUiStore((s) => s.setManualSyncCooldownUntil);
  const isSyncCoolingDown = useUiStore(isManualSyncCoolingDown);
  const cooldownRemainingMs = useUiStore(getManualSyncCooldownRemainingMs);
  const invalidateAccountSyncStatuses = useCallback(
    (actionOwner: SidebarSyncStatusInvalidationOwner) => {
      invalidateQueryKeysLogOnly(queryClient, [accountSyncStatusQueryKey()], { actionOwner });
    },
    [queryClient],
  );

  useEffect(() => {
    const syncCooldownFromSource = () => {
      setManualSyncCooldownUntil(getManualSyncCooldownUntil());
    };
    syncCooldownFromSource();
    return subscribeManualSyncCooldown(syncCooldownFromSource);
  }, [setManualSyncCooldownUntil]);

  const lastSyncedLabel = useMemo(() => {
    return resolveSidebarLastSyncedLabel({
      selectedAccountId,
      lastSuccessAt: syncStatusQuery.data?.last_success_at,
      isPending: syncStatusQuery.isPending && syncStatusQuery.data === undefined,
      isError: syncStatusQuery.isError,
      language: i18n.language,
      labels: {
        todayAt: (time) => t("today_at", { time }),
        dateAt: (date, time) => t("date_at", { date, time }),
        checkingSyncStatus: t("checking_sync_status"),
        syncStatusUnavailable: t("sync_failed"),
        notSyncedYet: t("not_synced_yet"),
      },
    });
  }, [selectedAccountId, syncStatusQuery.data, syncStatusQuery.isError, syncStatusQuery.isPending, t]);

  const syncTooltipLabel = isSyncCoolingDown
    ? t("sync_cooldown_remaining", {
        seconds: Math.ceil(cooldownRemainingMs / 1_000),
      })
    : null;

  useEffect(() => {
    const restoreReporter = setManualSyncCooldownListenerErrorReporterForDiagnostics(
      reportManualSyncCooldownListenerDiagnostics,
    );
    return restoreReporter;
  }, []);

  // Native state reconciles running progress when the app returns to the foreground.
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onResume = () => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        void reconcileSyncProgressWithNativeState();
      }
    };
    window.addEventListener("focus", onResume);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onResume);
    }

    return () => {
      window.removeEventListener("focus", onResume);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onResume);
      }
    };
  }, [reconcileSyncProgressWithNativeState]);

  useEffect(() => {
    return attachTauriListeners([
      listenTauriEvent<SidebarSyncProgressPayload>("sync-progress", (event) => {
        const payload = resolveSidebarSyncProgressPayload(event);
        if (!payload) {
          return;
        }
        applySyncProgress(payload);
      }),
      listenTauriEvent<SidebarSyncCompletedPayload>("sync-completed", (event) => {
        if (!isSidebarSyncCompletedPayload(event)) {
          return;
        }
        clearSyncProgress();
      }),
      listenTauriEvent<SidebarSyncWarningPayload>("sync-warning", (event) => {
        const payload = resolveSidebarSyncWarningPayload(event);
        if (!payload) {
          return;
        }
        if (payload.length > 0) {
          invalidateAccountSyncStatuses("background-sync-completed");
          const feedback = summarizeSyncWarnings(payload);
          const message = resolveSidebarSyncFeedbackMessage(t, feedback);
          const actions = createSyncFeedbackToastActions(feedback, {
            accountSettings: t("account_settings"),
            localFeedErrors: t("sync_local_feed_failures_details"),
          });
          showToast(buildSyncFeedbackToast(feedback, message, actions));
        }
      }),
    ]);
  }, [applySyncProgress, clearSyncProgress, invalidateAccountSyncStatuses, showToast, t]);

  const handleSync = useCallback(async () => {
    // Native sync arbitration lets a manual press recover from stale frontend progress.
    await triggerManualSyncWithCooldown({
      selectedAccountId,
      onCooldown: () => {
        showToast(t("sync_cooldown_active"));
      },
      onSuccess: (syncResult) => {
        invalidateAccountSyncStatuses("manual-sync-completed");
        // Feed-list invalidation belongs to App's sync-completed listener. A late
        // command result must not cancel its in-flight refetch with another invalidate.
        if (!syncResult.synced && syncResult.total === 0) {
          showToast({ message: t("sync_already_in_progress"), severity: "info" });
          return;
        }
        const feedback = summarizeSyncResult(syncResult);
        const message = resolveSidebarSyncFeedbackMessage(t, feedback);
        const actions = createSyncFeedbackToastActions(feedback, {
          accountSettings: t("account_settings"),
          localFeedErrors: t("sync_local_feed_failures_details"),
        });
        showToast(buildSyncFeedbackToast(feedback, message, actions));
      },
      onError: (error) => {
        invalidateAccountSyncStatuses("manual-sync-completed");
        console.error("Sync failed:", error);
        showToast(buildManualSyncFailureToast(error, selectedAccountId));
      },
    });
  }, [invalidateAccountSyncStatuses, selectedAccountId, showToast, t]);

  return {
    handleSync,
    lastSyncedLabel,
    syncTooltipLabel,
    isSyncCoolingDown,
  };
}
