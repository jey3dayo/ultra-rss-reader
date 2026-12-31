import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { resetOversizedDevCredentialsStore, syncAccount, updateAccountSync } from "@/api/tauri-commands";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import type { AccountSetupSessionOwner, AccountSetupSessionState } from "@/lib/account/account-setup-session.types";
import { createFetchErrorsToastAction } from "@/lib/actions";
import { createHistoryAndLogsToastAction, createSyncFeedbackHistoryToastAction } from "@/lib/actions-sync-feedback";
import i18n from "@/lib/i18n";
import {
  invalidateAccountSetupQueries,
  invalidateAccountSyncNowQueries,
  invalidateQueryKeysLogOnly,
  queryKeys,
} from "@/lib/query/query-invalidation";
import {
  buildSyncFeedbackToast,
  getSyncWarningDetailTranslationKey,
  isActionableSyncFeedback,
  resolveSyncFeedbackMessage,
  summarizeSyncResult,
} from "@/lib/sync/sync-result-feedback";
import { getErrorMessage } from "@/lib/ui/errors";
import type { OptionWithLabel } from "@/lib/ui/options";
import type { ToastAction } from "@/lib/ui/toast.types";
import { useAccountSyncWriteStore } from "@/stores/account-sync-write-store";
import { useUiStore } from "@/stores/ui-store";
import type { SettingsFirstRunIntent } from "@/stores/ui-store.types";
import { updateCachedAccount } from "../../account-detail/query-cache";
import { formatAccountDetailErrorMessage } from "../../account-detail/toast";
import type { AccountDetailAccount } from "../../account-detail/types";

export type UpdateAccountSyncParams = {
  syncIntervalSecs?: number;
  syncOnStartup?: boolean;
  syncOnWake?: boolean;
  keepReadItemsDays?: number;
};

export type AccountDetailSyncControlsParams = {
  account: AccountDetailAccount;
  queryClient: QueryClient;
  t: TFunction<"settings">;
  onSyncStatusChanged?: () => void;
  accountSetupState?: AccountSetupSessionState | null;
};

export type AccountDetailSyncControlsResult = {
  handleSyncUpdate: (partial: UpdateAccountSyncParams) => Promise<void>;
  handleSyncNow: () => Promise<void>;
  handleSetupRetry: () => Promise<void>;
  handleResetDevCredentials: () => Promise<void>;
  syncActionInFlight: boolean;
  syncNowSucceeded: boolean;
  devCredentialsRecoveryInFlight: boolean;
  syncIntervalOptions: OptionWithLabel[];
  keepReadItemsOptions: OptionWithLabel[];
  syncSectionErrorMessage: string | null;
  syncSavePending: boolean;
  syncSaveStatus: {
    field: keyof UpdateAccountSyncParams;
    state: "saving" | "saved" | "error";
    message?: string;
  } | null;
};

type RunAccountSetupSyncParams = {
  accountId: string;
  queryClient: QueryClient;
  t: TFunction<"settings">;
  onSyncStatusChanged?: () => void;
  owner: AccountSetupSessionOwner;
};

function resolveAccountDetailLocalFeedSyncFailures(t: TFunction<"settings">) {
  return {
    one: (feedTitle: string) => t("account.sync_local_feed_failure_single", { feedTitle }),
    some: t("account.sync_local_feed_failures"),
  };
}

function resolveAccountDetailSyncWarningDetailLine(t: TFunction<"settings">) {
  return (detail: Parameters<typeof getSyncWarningDetailTranslationKey>[0], remainingCount: number) => {
    const { key, params } = getSyncWarningDetailTranslationKey(detail, (labelType, rawValue) =>
      i18n.t(`sidebar:sync_warning_detail.${labelType}_labels.${rawValue}`, { defaultValue: rawValue }),
    );
    // Shared detail copy lives in the always-loaded sidebar namespace; settings keeps only its own override.
    const detailText =
      key === "credential_access_required"
        ? t("sync_warning_detail.credential_access_required", params)
        : i18n.t(`sidebar:sync_warning_detail.${key}`, params);
    return remainingCount > 0
      ? `${detailText} ${i18n.t("sidebar:sync_warning_detail_more", { count: remainingCount })}`
      : detailText;
  };
}

function resolveSetupFailureMessage(t: TFunction<"settings">, syncResult: Awaited<ReturnType<typeof syncAccount>>) {
  if (Result.isFailure(syncResult)) {
    return t("account.sync_failed", {
      message: Result.unwrapError(syncResult).message,
    });
  }

  return resolveSyncFeedbackMessage(summarizeSyncResult(Result.unwrap(syncResult)), {
    alreadyInProgress: t("account.syncing_now"),
    partialFailure: (accounts) => t("account.sync_failed", { message: accounts }),
    retryScheduled: () => t("account.sync_completed_with_retry_pending"),
    retryPending: () => t("account.sync_completed_with_retry_pending"),
    warnings: () => t("account.sync_completed_with_warnings"),
    localFeedSyncFailures: resolveAccountDetailLocalFeedSyncFailures(t),
    success: t("account.sync_complete"),
    detailLine: resolveAccountDetailSyncWarningDetailLine(t),
  });
}

type SetupSyncFirstRunIntent = Extract<SettingsFirstRunIntent, { phase: "sync" }>;

type SetupSyncSession = {
  accountId: string;
  firstRunIntent: SetupSyncFirstRunIntent | null;
  attemptId: number;
};

function beginSetupSyncSession(accountId: string, owner: AccountSetupSessionOwner): SetupSyncSession | null {
  const { startAccountSetup, setSettingsAccountId, settingsFirstRunIntent } = useUiStore.getState();
  const firstRunIntent =
    settingsFirstRunIntent?.phase === "sync" && settingsFirstRunIntent.accountId === accountId
      ? settingsFirstRunIntent
      : null;
  const attemptId = startAccountSetup(accountId, owner);
  if (attemptId === null) {
    return null;
  }
  if (owner === "add-account") {
    setSettingsAccountId(accountId);
  }
  return { accountId, firstRunIntent, attemptId };
}

function abandonStaleFirstRun(firstRunIntent: SettingsFirstRunIntent | null, accountId: string): boolean {
  const ui = useUiStore.getState();
  if (
    firstRunIntent === null ||
    (ui.settingsFirstRunIntent === firstRunIntent &&
      ui.settingsOpen &&
      ui.settingsCategory === "accounts" &&
      !ui.settingsAddAccount &&
      ui.settingsAccountId === accountId &&
      ui.selectedAccountId === accountId)
  ) {
    return false;
  }
  if (ui.settingsFirstRunIntent === firstRunIntent) useUiStore.setState({ settingsFirstRunIntent: null });
  ui.clearAccountSetup();
  return true;
}

function isSetupSyncSessionStale(session: SetupSyncSession): boolean {
  const isCurrentSession = useUiStore.getState().accountSetupSession?.attemptId === session.attemptId;
  return !isCurrentSession || abandonStaleFirstRun(session.firstRunIntent, session.accountId);
}

function failSetupSyncIfStale(session: SetupSyncSession, resolveMessage: () => string): void {
  if (isSetupSyncSessionStale(session)) {
    return;
  }
  useUiStore.getState().markAccountSetupFailed(session.accountId, session.attemptId, resolveMessage());
}

function notifyAccountSyncStatusChanged(queryClient: QueryClient, onSyncStatusChanged?: () => void): void {
  onSyncStatusChanged?.();
  invalidateQueryKeysLogOnly(queryClient, [["account-sync-status"]]);
}

function isAddAccountSetupAbandoned(accountId: string, owner: AccountSetupSessionOwner): boolean {
  if (owner !== "add-account") {
    return false;
  }
  const ui = useUiStore.getState();
  return (
    !ui.settingsOpen ||
    ui.settingsCategory !== "accounts" ||
    ui.settingsAccountId !== accountId ||
    ui.settingsAddAccount
  );
}

function completeSetupNavigation(accountId: string, firstRunIntent: SetupSyncFirstRunIntent | null): void {
  if (firstRunIntent?.destination === "opml") {
    useUiStore.setState({ settingsFirstRunIntent: { phase: "focus-opml", accountId } });
    return;
  }
  const ui = useUiStore.getState();
  ui.closeSettings();
  if (firstRunIntent?.destination !== "url" || useUiStore.getState().settingsOpen) {
    return;
  }
  const workspace = ui.subscriptionsWorkspace;
  if (workspace && workspace.accountId !== accountId) {
    ui.closeSubscriptionsWorkspace(workspace.returnState);
  }
  ui.openSubscriptionsIndex(undefined, undefined, accountId);
  ui.openAddFeedDialog();
}

function finishSetupSync(session: SetupSyncSession, t: TFunction<"settings">, owner: AccountSetupSessionOwner): void {
  if (isSetupSyncSessionStale(session)) {
    return;
  }
  if (isAddAccountSetupAbandoned(session.accountId, owner)) {
    useUiStore.getState().clearAccountSetup();
    return;
  }
  const ui = useUiStore.getState();
  ui.markAccountSetupSucceeded(session.accountId, session.attemptId);
  ui.selectAccount(session.accountId);
  ui.selectSmartView("unread");
  completeSetupNavigation(session.accountId, session.firstRunIntent);
  ui.showToast(t("account.setup_complete"));
  ui.clearAccountSetup();
}

export async function runAccountSetupSync({
  accountId,
  queryClient,
  t,
  onSyncStatusChanged,
  owner,
}: RunAccountSetupSyncParams) {
  const session = beginSetupSyncSession(accountId, owner);
  if (session === null) {
    return;
  }

  let syncResult: Awaited<ReturnType<typeof syncAccount>>;
  try {
    syncResult = await syncAccount(accountId, "interactive");
  } catch (error) {
    notifyAccountSyncStatusChanged(queryClient, onSyncStatusChanged);
    failSetupSyncIfStale(session, () => t("account.sync_failed", { message: getErrorMessage(error) }));
    return;
  }

  notifyAccountSyncStatusChanged(queryClient, onSyncStatusChanged);

  if (Result.isFailure(syncResult)) {
    failSetupSyncIfStale(session, () => resolveSetupFailureMessage(t, syncResult));
    return;
  }

  invalidateAccountSetupQueries(queryClient);

  const feedback = summarizeSyncResult(Result.unwrap(syncResult));
  if (feedback.kind !== "success") {
    failSetupSyncIfStale(session, () => resolveSetupFailureMessage(t, syncResult));
    return;
  }

  finishSetupSync(session, t, owner);
}

export function useAccountDetailSyncControls({
  account,
  queryClient,
  t,
  onSyncStatusChanged,
  accountSetupState,
}: AccountDetailSyncControlsParams): AccountDetailSyncControlsResult {
  const [syncSectionErrorMessage, setSyncSectionErrorMessage] = useState<string | null>(null);
  const showSyncError = (error: Parameters<typeof formatAccountDetailErrorMessage>[2]) => {
    const message = formatAccountDetailErrorMessage(t, "account.sync_failed", error);
    useUiStore.getState().showToast({
      message,
      severity: "error",
      actions: [createHistoryAndLogsToastAction()],
    });
    setSyncSectionErrorMessage(message);
  };
  const syncActionInFlightRef = useRef(false);
  const accountSyncWritePending = useAccountSyncWriteStore((s) => s.pendingAccountIds.has(account.id));
  const [syncSaveStatus, setSyncSaveStatus] = useState<AccountDetailSyncControlsResult["syncSaveStatus"]>(null);
  const selectedAccountGenerationRef = useRef(0);
  const selectedAccountIdRef = useRef(account.id);
  const mountedRef = useRef(true);
  const [syncActionInFlight, setSyncActionInFlight] = useState(false);
  const [syncNowSuccess, setSyncNowSuccess] = useState<{ accountId: string; generation: number } | null>(null);
  const [devCredentialsRecoveryInFlight, setDevCredentialsRecoveryInFlight] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    selectedAccountGenerationRef.current += 1;
    selectedAccountIdRef.current = account.id;
    syncActionInFlightRef.current = false;
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- accepted risk (account-change reset), docs/react-doctor-warning-classification-249.md#adjust-state-verdict（判定）
    setSyncActionInFlight(false);
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- accepted risk (account-change reset), docs/react-doctor-warning-classification-249.md#adjust-state-verdict（判定）
    setSyncNowSuccess(null);
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- accepted risk (account-change reset), docs/react-doctor-warning-classification-249.md#adjust-state-verdict（判定）
    setDevCredentialsRecoveryInFlight(false);
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- accepted risk (account-change reset), docs/react-doctor-warning-classification-249.md#adjust-state-verdict（判定）
    setSyncSectionErrorMessage(null);
  }, [account.id]);

  const isCurrentSelectedAccountGeneration = (generation: number, accountId: string) =>
    mountedRef.current &&
    generation === selectedAccountGenerationRef.current &&
    selectedAccountIdRef.current === accountId;

  const handleSyncUpdate = async (partial: UpdateAccountSyncParams) => {
    const field = Object.keys(partial)[0];
    if (
      field !== "syncIntervalSecs" &&
      field !== "syncOnStartup" &&
      field !== "syncOnWake" &&
      field !== "keepReadItemsDays"
    )
      return;
    const accountId = account.id;
    if (!useAccountSyncWriteStore.getState().tryAcquire(accountId)) return;
    setSyncSaveStatus({ field, state: "saving" });
    try {
      const result = await updateAccountSync(
        account.id,
        partial.syncIntervalSecs ?? account.sync_interval_secs,
        partial.syncOnStartup ?? account.sync_on_startup,
        partial.syncOnWake ?? account.sync_on_wake,
        partial.keepReadItemsDays ?? account.keep_read_items_days,
        account.sync_enabled,
      );
      if (Result.isFailure(result)) {
        setSyncSaveStatus({
          field,
          state: "error",
          message: formatAccountDetailErrorMessage(t, "account.failed_to_update_sync", Result.unwrapError(result)),
        });
      } else {
        updateCachedAccount(queryClient, Result.unwrap(result));
        setSyncSaveStatus({ field, state: "saved" });
      }
    } catch (error) {
      setSyncSaveStatus({
        field,
        state: "error",
        message: formatAccountDetailErrorMessage(t, "account.failed_to_update_sync", {
          message: getErrorMessage(error),
        }),
      });
    } finally {
      useAccountSyncWriteStore.getState().release(accountId);
    }
  };

  const handleSyncNow = async () => {
    if (syncActionInFlightRef.current) {
      return;
    }

    const requestAccountId = account.id;
    const requestGeneration = selectedAccountGenerationRef.current;
    setSyncNowSuccess(null);
    syncActionInFlightRef.current = true;
    setSyncActionInFlight(true);
    try {
      const result = await syncAccount(requestAccountId);
      if (!isCurrentSelectedAccountGeneration(requestGeneration, requestAccountId)) {
        return;
      }
      Result.pipe(
        result,
        Result.inspect((syncResult) => {
          invalidateAccountSyncNowQueries(queryClient);
          onSyncStatusChanged?.();
          const feedback = summarizeSyncResult(syncResult);
          setSyncNowSuccess(
            feedback.kind === "success" ? { accountId: requestAccountId, generation: requestGeneration } : null,
          );
          const message = resolveSyncFeedbackMessage(feedback, {
            alreadyInProgress: t("account.syncing_now"),
            partialFailure: (accounts) => t("account.sync_failed", { message: accounts }),
            retryScheduled: () => t("account.sync_completed_with_retry_pending"),
            retryPending: () => t("account.sync_completed_with_retry_pending"),
            warnings: () => t("account.sync_completed_with_warnings"),
            localFeedSyncFailures: resolveAccountDetailLocalFeedSyncFailures(t),
            success: t("account.sync_complete"),
            detailLine: resolveAccountDetailSyncWarningDetailLine(t),
          });
          if (feedback.kind !== "already-in-progress") {
            setSyncSectionErrorMessage(isActionableSyncFeedback(feedback) ? message : null);
          }
          const actions: ToastAction[] = [];
          const fetchErrorsAction = feedback.localFeedSyncFailureAccountId
            ? createFetchErrorsToastAction(
                feedback.localFeedSyncFailureAccountId,
                t("account.sync_local_feed_failures_details"),
              )
            : null;
          if (fetchErrorsAction) actions.push(fetchErrorsAction);
          const historyAction = createSyncFeedbackHistoryToastAction(feedback);
          if (historyAction) actions.push(historyAction);
          useUiStore
            .getState()
            .showToast(buildSyncFeedbackToast(feedback, message, actions, { hasInlineMessage: true }));
        }),
        Result.inspectError(showSyncError),
      );
    } finally {
      if (isCurrentSelectedAccountGeneration(requestGeneration, requestAccountId)) {
        syncActionInFlightRef.current = false;
        setSyncActionInFlight(false);
      }
    }
  };

  const handleSetupRetry = async () => {
    if (accountSetupState === null || syncActionInFlightRef.current) {
      return;
    }

    const requestAccountId = account.id;
    const requestGeneration = selectedAccountGenerationRef.current;
    setSyncNowSuccess(null);
    syncActionInFlightRef.current = true;
    setSyncActionInFlight(true);
    queryClient.removeQueries({
      queryKey: accountSyncStatusQueryKey(requestAccountId),
    });
    queryClient.removeQueries({
      queryKey: queryKeys.feeds.byAccount(requestAccountId),
    });
    try {
      const owner = useUiStore.getState().accountSetupSession?.owner ?? "account-detail";
      await runAccountSetupSync({
        accountId: requestAccountId,
        queryClient,
        t,
        onSyncStatusChanged,
        owner,
      });
    } finally {
      if (isCurrentSelectedAccountGeneration(requestGeneration, requestAccountId)) {
        syncActionInFlightRef.current = false;
        setSyncActionInFlight(false);
      }
    }
  };

  const handleResetDevCredentials = async () => {
    if (syncActionInFlightRef.current) {
      return;
    }

    const requestAccountId = account.id;
    const requestGeneration = selectedAccountGenerationRef.current;
    syncActionInFlightRef.current = true;
    setDevCredentialsRecoveryInFlight(true);
    try {
      const moved = Result.unwrap(await resetOversizedDevCredentialsStore());
      if (!isCurrentSelectedAccountGeneration(requestGeneration, requestAccountId)) {
        return;
      }
      useUiStore
        .getState()
        .showToast(t(moved ? "account.dev_credentials_reset_success" : "account.dev_credentials_reset_noop"));
      setSyncSectionErrorMessage(null);
    } catch (error) {
      if (!isCurrentSelectedAccountGeneration(requestGeneration, requestAccountId)) {
        return;
      }
      useUiStore.getState().showToast({
        message: t("account.dev_credentials_reset_failed", { message: getErrorMessage(error) }),
        severity: "error",
      });
      setSyncSectionErrorMessage(t("account.dev_credentials_reset_failed", { message: getErrorMessage(error) }));
    } finally {
      if (isCurrentSelectedAccountGeneration(requestGeneration, requestAccountId)) {
        syncActionInFlightRef.current = false;
        setDevCredentialsRecoveryInFlight(false);
      }
    }
  };

  return {
    handleSyncUpdate,
    handleSyncNow,
    handleSetupRetry,
    handleResetDevCredentials,
    syncActionInFlight,
    syncNowSucceeded: Boolean(
      syncNowSuccess &&
        syncNowSuccess.accountId === account.id &&
        syncNowSuccess.generation === selectedAccountGenerationRef.current,
    ),
    devCredentialsRecoveryInFlight,
    syncIntervalOptions: [
      { value: "900", label: t("account.every_15_minutes") },
      { value: "1800", label: t("account.every_30_minutes") },
      { value: "3600", label: t("account.every_hour") },
      { value: "7200", label: t("account.every_2_hours") },
      { value: "14400", label: t("account.every_4_hours") },
      { value: "86400", label: t("account.once_a_day") },
    ],
    keepReadItemsOptions: [
      { value: "7", label: t("account.one_week") },
      { value: "14", label: t("account.two_weeks") },
      { value: "30", label: t("account.one_month") },
      { value: "60", label: t("account.sixty_days") },
      { value: "90", label: t("account.three_months") },
      { value: "180", label: t("account.six_months") },
      { value: "365", label: t("account.one_year") },
      { value: "0", label: t("account.forever") },
    ],
    syncSectionErrorMessage,
    syncSavePending: syncSaveStatus?.state === "saving" || accountSyncWritePending,
    syncSaveStatus,
  };
}
