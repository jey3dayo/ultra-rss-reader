import { Result } from "@praha/byethrow";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  deleteAccount,
  exportLocalAccountSyncOperations,
  exportOpmlToFile,
  getLocalAccountSyncSettings,
  importLocalAccountSyncOperations,
  importOpml,
  setLocalAccountSyncSettings,
} from "@/api/tauri-commands";
import { forgetFeedTagColors } from "@/hooks/use-feed-tag-colors";
import { showSaveDialog } from "@/lib/platform/save-dialog";
import {
  getQueryKeyRootName,
  getQueryKeyScopeValue,
  invalidateAccountDeletionQueries,
  invalidateLocalAccountSyncImportArticleQueries,
  invalidateOpmlImportQueries,
  invalidateQueryKeysLogOnly,
  queryKeys,
} from "@/lib/query/query-invalidation";
import { getSettingsDirtyStateSnapshot } from "@/lib/settings/settings-dirty-state-registry";
import { getErrorMessage } from "@/lib/ui/errors";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useSubscriptionReviewStore } from "@/stores/subscription-review-store";
import { useUiStore } from "@/stores/ui-store";
import { createAccountDetailErrorToast } from "../../account-detail/toast";
import type { AccountDetailAccount } from "../../account-detail/types";
import { announceOpmlExport } from "./opml-export-feedback";
import { startOpmlImportReceipt } from "./opml-import-receipt";

type AccountDetailDangerZoneParams = {
  account: AccountDetailAccount;
  queryClient: QueryClient;
  t: TFunction<"settings">;
  onAccountDeleted: () => void;
};

const TAGS_QUERY_KEY = ["tags"] as const;
const ARTICLE_TAGS_QUERY_KEY = ["articleTags"] as const;
const MUTE_KEYWORD_QUERY_KEY = ["muteKeywords"] as const;

type LocalSyncDraft = { folderPath: string; enabled: boolean };
const EMPTY_LOCAL_SYNC_DRAFT: LocalSyncDraft = { folderPath: "", enabled: true };

export type AccountDetailDangerZoneResult = {
  handleImportOpml: (file: File) => Promise<void>;
  handleExportOpml: () => Promise<void>;
  localSyncFolderPath: string;
  setLocalSyncFolderPath: (value: string) => void;
  localSyncEnabled: boolean;
  handleToggleLocalSyncEnabled: (next: boolean) => void;
  handleSaveLocalSyncFolder: () => Promise<void>;
  handleExportLocalSyncOperations: () => Promise<void>;
  handleImportLocalSyncOperations: () => Promise<void>;
  handleRequestDelete: () => void;
  importingOpml: boolean;
  exportingOpml: boolean;
  loadingLocalSyncSettings: boolean;
  savingLocalSyncSettings: boolean;
  exportingLocalSyncOperations: boolean;
  importingLocalSyncOperations: boolean;
  dataSectionErrorMessage: string | null;
  opmlImportSummary: string | null;
};

export function buildOpmlExportFilename(accountName: string): string {
  const safeName = accountName
    .trim()
    .replace(/[<>:"/\\|?*]/g, "")
    .trim();
  return safeName ? `${safeName}-feeds.opml` : "feeds.opml";
}

function collectDeletedAccountFeedIds(queryClient: QueryClient, deletedAccountId: string): Set<string> {
  const feedIds = new Set<string>();
  const feedQueryResults = queryClient.getQueriesData<unknown>({
    queryKey: queryKeys.feeds.root,
  });

  for (const [, data] of feedQueryResults) {
    if (!Array.isArray(data)) {
      continue;
    }

    for (const candidate of data) {
      if (
        candidate &&
        typeof candidate === "object" &&
        "id" in candidate &&
        typeof candidate.id === "string" &&
        "account_id" in candidate &&
        candidate.account_id === deletedAccountId
      ) {
        feedIds.add(candidate.id);
      }
    }
  }

  return feedIds;
}

function isDeletedAccountArticleQuery(
  queryKey: QueryKey,
  deletedAccountId: string,
  deletedFeedIds: Set<string>,
): boolean {
  const root = getQueryKeyRootName(queryKey);

  if (
    (root === queryKeys.accountArticles.root[1] ||
      root === queryKeys.feedTagged.root[1] ||
      root === queryKeys.feedTags.root[1] ||
      root === queryKeys.starredArticles.root[1] ||
      root === queryKeys.recentArticles.root[1] ||
      root === queryKeys.search.root[1] ||
      root === queryKeys.feedArticleSummaries.root[1] ||
      root === queryKeys.accountStarredCount.root[1]) &&
    getQueryKeyScopeValue(queryKey, 0) === deletedAccountId
  ) {
    return true;
  }

  if (root === queryKeys.articlesByTag.root[1] && getQueryKeyScopeValue(queryKey, 1) === deletedAccountId) {
    return true;
  }

  const feedId = getQueryKeyScopeValue(queryKey, 0);
  return root === queryKeys.articles.root[1] && typeof feedId === "string" && deletedFeedIds.has(feedId);
}

function removeDeletedAccountArticleCaches(queryClient: QueryClient, deletedAccountId: string): void {
  const deletedFeedIds = collectDeletedAccountFeedIds(queryClient, deletedAccountId);
  queryClient.removeQueries({
    predicate: ({ queryKey }) => isDeletedAccountArticleQuery(queryKey, deletedAccountId, deletedFeedIds),
  });
}

function invalidateLocalAccountSyncImportQueries(queryClient: QueryClient): void {
  invalidateOpmlImportQueries(queryClient);
  invalidateLocalAccountSyncImportArticleQueries(queryClient);
  invalidateQueryKeysLogOnly(queryClient, [TAGS_QUERY_KEY, ARTICLE_TAGS_QUERY_KEY, MUTE_KEYWORD_QUERY_KEY]);
}

export function useAccountDetailDangerZone({
  account,
  queryClient,
  t,
  onAccountDeleted,
}: AccountDetailDangerZoneParams): AccountDetailDangerZoneResult {
  const importInFlightRef = useRef(false);
  const exportInFlightRef = useRef(false);
  const [importingOpml, setImportingOpml] = useState(false);
  const [exportingOpml, setExportingOpml] = useState(false);
  const [localSyncDraft, setLocalSyncDraft] = useState(EMPTY_LOCAL_SYNC_DRAFT);
  const localSyncDraftRef = useRef(EMPTY_LOCAL_SYNC_DRAFT);
  const savedLocalSyncDraftRef = useRef(EMPTY_LOCAL_SYNC_DRAFT);
  const pendingLocalSyncOperations = useRef(new Set<"settings" | "export" | "import">());
  const applyLocalSyncDraft = useCallback((draft: LocalSyncDraft, saved = false) => {
    if (saved) savedLocalSyncDraftRef.current = draft;
    localSyncDraftRef.current = draft;
    setLocalSyncDraft(draft);
  }, []);
  const setLocalSyncFolderPath = (folderPath: string) =>
    applyLocalSyncDraft({ ...localSyncDraftRef.current, folderPath });
  const [loadingLocalSyncSettings, setLoadingLocalSyncSettings] = useState(false);
  const [savingLocalSyncSettings, setSavingLocalSyncSettings] = useState(false);
  const [exportingLocalSyncOperations, setExportingLocalSyncOperations] = useState(false);
  const [importingLocalSyncOperations, setImportingLocalSyncOperations] = useState(false);
  const [dataSectionErrorMessage, setDataSectionErrorMessage] = useState<string | null>(null);
  const [opmlImportSummary, setOpmlImportSummary] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const { t: tc } = useTranslation("common");
  const showConfirm = useUiStore((state) => state.showConfirm);
  const showImportError = createAccountDetailErrorToast(t, "account.failed_to_import_opml", {
    persistMessage: setDataSectionErrorMessage,
  });
  const showExportError = createAccountDetailErrorToast(t, "account.failed_to_export_opml", {
    persistMessage: setDataSectionErrorMessage,
  });
  const showLocalSyncSettingsError = useCallback(
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- accepted risk (frozen t, unreachable language change), docs/react-doctor-warning-classification-249.md#use-callback-factory-deps（B. useCallback(factory(t, key), [])）
    createAccountDetailErrorToast(t, "account.local_sync_settings_failed", {
      persistMessage: setDataSectionErrorMessage,
    }),
    [],
  );
  const showLocalSyncExportError = useCallback(
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- accepted risk (frozen t, unreachable language change), docs/react-doctor-warning-classification-249.md#use-callback-factory-deps（B. useCallback(factory(t, key), [])）
    createAccountDetailErrorToast(t, "account.local_sync_export_failed", {
      persistMessage: setDataSectionErrorMessage,
    }),
    [],
  );
  const showLocalSyncImportError = useCallback(
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- accepted risk (frozen t, unreachable language change), docs/react-doctor-warning-classification-249.md#use-callback-factory-deps（B. useCallback(factory(t, key), [])）
    createAccountDetailErrorToast(t, "account.local_sync_import_failed", {
      persistMessage: setDataSectionErrorMessage,
    }),
    [],
  );
  const showDeleteError = createAccountDetailErrorToast(t, "account.failed_to_delete");
  const savedAccountId = usePreferencesStore((state) => state.prefs.selected_account_id ?? "");
  const setPref = usePreferencesStore((state) => state.setPref);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setDataSectionErrorMessage(null);
    setOpmlImportSummary(null);
    if (account.kind !== "Local") {
      applyLocalSyncDraft(EMPTY_LOCAL_SYNC_DRAFT, true);
      return;
    }

    let cancelled = false;
    setLoadingLocalSyncSettings(true);
    void getLocalAccountSyncSettings(account.id)
      .then((result) => {
        if (cancelled || !mountedRef.current) return;
        Result.pipe(
          result,
          Result.inspectError(showLocalSyncSettingsError),
          Result.inspect((settings) => {
            applyLocalSyncDraft(
              { folderPath: settings?.sync_folder_path ?? "", enabled: settings?.enabled ?? true },
              true,
            );
          }),
        );
      })
      .finally(() => {
        if (!cancelled && mountedRef.current) {
          setLoadingLocalSyncSettings(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [account.id, account.kind, applyLocalSyncDraft, showLocalSyncSettingsError]);

  const handleImportOpml = async (file: File) => {
    if (importInFlightRef.current) {
      return;
    }

    const importAccountId = account.id;
    const importAccountName = account.name;
    const isLocalImport = account.kind === "Local";
    const receipt = isLocalImport ? startOpmlImportReceipt(queryClient, importAccountId) : null;
    importInFlightRef.current = true;
    setImportingOpml(true);
    setOpmlImportSummary(null);
    try {
      const opmlContent = await file.text();
      const importResult = await importOpml(importAccountId, opmlContent);
      if (!mountedRef.current && !isLocalImport) return;
      const shouldReport = receipt?.settle(Result.isSuccess(importResult)) ?? true;

      Result.pipe(
        importResult,
        Result.inspectError((error) => {
          if (mountedRef.current && shouldReport) showImportError(error);
        }),
        Result.inspect(({ feeds, duplicate_count }) => {
          invalidateOpmlImportQueries(queryClient);
          if (!shouldReport) return;
          const ui = useUiStore.getState();
          if (!isLocalImport) {
            setDataSectionErrorMessage(null);
            ui.showToast(t("account.import_opml_success"));
            return;
          }

          const counts = { added: feeds.length, duplicates: duplicate_count };
          if (
            !mountedRef.current ||
            !ui.settingsOpen ||
            ui.settingsCategory !== "accounts" ||
            ui.settingsAccountId !== importAccountId
          ) {
            ui.showToast(t("account.import_opml_summary_for_account", { ...counts, account: importAccountName }), {
              keepVisibleDuringSyncRecovery: true,
            });
            return;
          }

          setDataSectionErrorMessage(null);
          const summary = t("account.import_opml_summary", counts);
          const { dirty, pending } = getSettingsDirtyStateSnapshot();
          const currentDraft = localSyncDraftRef.current;
          const savedDraft = savedLocalSyncDraftRef.current;
          const localSyncDirty =
            currentDraft.folderPath !== savedDraft.folderPath || currentDraft.enabled !== savedDraft.enabled;
          if (
            dirty ||
            pending ||
            localSyncDirty ||
            pendingLocalSyncOperations.current.size > 0 ||
            ui.confirmDialog.open ||
            ui.toastMessage?.variant === "sync-recovery"
          ) {
            setOpmlImportSummary(summary);
            return;
          }

          ui.closeSettings();
          if (useUiStore.getState().settingsOpen) {
            setOpmlImportSummary(summary);
            return;
          }
          ui.showToast(summary);
          ui.openSubscriptionsIndex(undefined, { accountId: importAccountId, summaryFilter: "all" });
        }),
      );
    } catch (error) {
      const shouldReport = receipt?.settle(false) ?? true;
      if (mountedRef.current && shouldReport) {
        showImportError({ message: getErrorMessage(error) });
      }
    } finally {
      receipt?.release();
      importInFlightRef.current = false;
      if (mountedRef.current) {
        setImportingOpml(false);
      }
    }
  };

  const handleExportOpml = async () => {
    if (exportInFlightRef.current) {
      return;
    }

    const exportAccountSnapshot = {
      id: account.id,
      name: account.name,
    };
    exportInFlightRef.current = true;
    setExportingOpml(true);
    try {
      const path = await showSaveDialog({
        defaultPath: buildOpmlExportFilename(exportAccountSnapshot.name),
        filters: [{ name: "OPML", extensions: ["opml"] }],
      });
      if (path === null || !mountedRef.current) {
        return;
      }

      const exportResult = await exportOpmlToFile(exportAccountSnapshot.id, path);
      if (!mountedRef.current) {
        return;
      }

      Result.pipe(
        exportResult,
        Result.inspectError(showExportError),
        Result.inspect((receipt) => {
          setDataSectionErrorMessage(null);
          announceOpmlExport(t, receipt);
        }),
      );
    } catch (error) {
      if (mountedRef.current) {
        showExportError({ message: getErrorMessage(error) });
      }
    } finally {
      exportInFlightRef.current = false;
      if (mountedRef.current) {
        setExportingOpml(false);
      }
    }
  };

  const handleSaveLocalSyncFolder = async () => {
    if (account.kind !== "Local" || pendingLocalSyncOperations.current.has("settings")) return;
    const { folderPath, enabled } = localSyncDraftRef.current;
    pendingLocalSyncOperations.current.add("settings");
    setSavingLocalSyncSettings(true);
    try {
      Result.pipe(
        await setLocalAccountSyncSettings(account.id, folderPath, enabled),
        Result.inspectError(showLocalSyncSettingsError),
        Result.inspect((settings) => {
          setDataSectionErrorMessage(null);
          applyLocalSyncDraft({ folderPath: settings.sync_folder_path, enabled: settings.enabled }, true);
          useUiStore.getState().showToast(t("account.local_sync_settings_saved"));
        }),
      );
    } finally {
      pendingLocalSyncOperations.current.delete("settings");
      if (mountedRef.current) {
        setSavingLocalSyncSettings(false);
      }
    }
  };

  const handleToggleLocalSyncEnabled = (next: boolean) => {
    if (account.kind !== "Local") return;
    // Optimistic toggle: on persist failure we intentionally keep the toggled
    // value (retain, not rollback) for parity with handleSaveLocalSyncFolder,
    // which never reverts localSyncFolderPath/localSyncEnabled on failure
    // either. The error toast is the user-visible signal; see the
    // "keeps the toggled value" failure-path test below.
    const { folderPath } = localSyncDraftRef.current;
    applyLocalSyncDraft({ folderPath, enabled: next });
    if (folderPath.trim().length === 0 || pendingLocalSyncOperations.current.has("settings")) {
      return;
    }

    pendingLocalSyncOperations.current.add("settings");
    setSavingLocalSyncSettings(true);
    void setLocalAccountSyncSettings(account.id, folderPath, next)
      .then((result) => {
        if (!mountedRef.current) return;
        Result.pipe(
          result,
          Result.inspectError(showLocalSyncSettingsError),
          Result.inspect((settings) => {
            setDataSectionErrorMessage(null);
            applyLocalSyncDraft({ folderPath: settings.sync_folder_path, enabled: settings.enabled }, true);
            useUiStore
              .getState()
              .showToast(
                t(settings.enabled ? "account.local_sync_enabled_saved_on" : "account.local_sync_enabled_saved_off"),
              );
          }),
        );
      })
      .finally(() => {
        pendingLocalSyncOperations.current.delete("settings");
        if (mountedRef.current) {
          setSavingLocalSyncSettings(false);
        }
      });
  };

  const handleExportLocalSyncOperations = async () => {
    if (account.kind !== "Local" || pendingLocalSyncOperations.current.has("export")) return;
    pendingLocalSyncOperations.current.add("export");
    setExportingLocalSyncOperations(true);
    try {
      Result.pipe(
        await exportLocalAccountSyncOperations(account.id),
        Result.inspectError(showLocalSyncExportError),
        Result.inspect((report) => {
          setDataSectionErrorMessage(null);
          useUiStore.getState().showToast(t("account.local_sync_export_success", { count: report.operations_written }));
        }),
      );
    } finally {
      pendingLocalSyncOperations.current.delete("export");
      if (mountedRef.current) {
        setExportingLocalSyncOperations(false);
      }
    }
  };

  const handleImportLocalSyncOperations = async () => {
    if (account.kind !== "Local" || pendingLocalSyncOperations.current.has("import")) return;
    pendingLocalSyncOperations.current.add("import");
    setImportingLocalSyncOperations(true);
    try {
      Result.pipe(
        await importLocalAccountSyncOperations(account.id),
        Result.inspectError(showLocalSyncImportError),
        Result.inspect((report) => {
          setDataSectionErrorMessage(null);
          if (report.applied) {
            invalidateLocalAccountSyncImportQueries(queryClient);
          }
          useUiStore.getState().showToast(
            report.applied
              ? t("account.local_sync_import_success", { count: report.applied_operations })
              : {
                  message: t("account.local_sync_import_blocked", {
                    rejected: report.rejected_files,
                    conflicted: report.conflicted_candidates,
                  }),
                  severity: "warning",
                },
          );
        }),
      );
    } finally {
      pendingLocalSyncOperations.current.delete("import");
      if (mountedRef.current) {
        setImportingLocalSyncOperations(false);
      }
    }
  };

  const handleDelete = async () => {
    Result.pipe(
      await deleteAccount(account.id),
      Result.inspectError(showDeleteError),
      Result.inspect(() => {
        const accounts = queryClient.getQueryData<AccountDetailAccount[]>(queryKeys.accounts.root) ?? [];
        const remainingAccountIds = accounts
          .filter((cachedAccount) => cachedAccount.id !== account.id)
          .map((cachedAccount) => cachedAccount.id);
        const fallbackAccountId = remainingAccountIds[0] ?? "";

        useUiStore.getState().handleAccountDeleted(account.id, remainingAccountIds);
        useSubscriptionReviewStore.getState().forgetAccount(account.id);
        forgetFeedTagColors(account.id);
        removeDeletedAccountArticleCaches(queryClient, account.id);
        if (savedAccountId.trim() === account.id) {
          setPref("selected_account_id", fallbackAccountId);
        }

        invalidateQueryKeysLogOnly(queryClient, [queryKeys.accounts.root]);
        invalidateAccountDeletionQueries(queryClient);
        onAccountDeleted();
      }),
    );
  };

  const handleRequestDelete = () => {
    showConfirm(t("account.confirm_delete", { name: account.name }), () => handleDelete(), {
      actionLabel: tc("delete"),
      actionAccessibleLabel: t("account.delete_account_accessible_label", {
        defaultValue: `${tc("delete")} "${account.name}". This cannot be undone.`,
        name: account.name,
      }),
      variant: "destructive",
    });
  };

  return {
    handleImportOpml,
    handleExportOpml,
    localSyncFolderPath: localSyncDraft.folderPath,
    setLocalSyncFolderPath,
    localSyncEnabled: localSyncDraft.enabled,
    handleToggleLocalSyncEnabled,
    handleSaveLocalSyncFolder,
    handleExportLocalSyncOperations,
    handleImportLocalSyncOperations,
    handleRequestDelete,
    importingOpml,
    exportingOpml,
    loadingLocalSyncSettings,
    savingLocalSyncSettings,
    exportingLocalSyncOperations,
    importingLocalSyncOperations,
    dataSectionErrorMessage,
    opmlImportSummary,
  };
}
