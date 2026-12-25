import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  exportLocalAccountSyncOperations,
  getLocalAccountSyncSettings,
  importLocalAccountSyncOperations,
  setLocalAccountSyncSettings,
} from "@/api/tauri-commands";
import {
  invalidateLocalAccountSyncImportArticleQueries,
  invalidateOpmlImportQueries,
  invalidateQueryKeysLogOnly,
} from "@/lib/query/query-invalidation";
import { attachTauriListeners, listenTauriEvent } from "@/lib/runtime/tauri-event-listeners";
import { useUiStore } from "@/stores/ui-store";
import { createAccountDetailErrorToast } from "../account-detail/toast";
import type { AccountDetailAccount } from "../account-detail/types";

type LocalAccountSyncParams = {
  account: AccountDetailAccount;
  queryClient: QueryClient;
  t: TFunction<"settings">;
};

const TAGS_QUERY_KEY = ["tags"] as const;
const ARTICLE_TAGS_QUERY_KEY = ["articleTags"] as const;
const MUTE_KEYWORD_QUERY_KEY = ["muteKeywords"] as const;

type LocalSyncDraft = { folderPath: string; enabled: boolean };
const EMPTY_LOCAL_SYNC_DRAFT: LocalSyncDraft = { folderPath: "", enabled: true };

type LocalAccountSyncLoadState = "loading" | "ready" | "error";

type LocalAccountSyncStatus = {
  lastSyncAt: string | null;
  outboxCount: number | null;
};

export type LocalAccountSyncResult = {
  localSyncFolderPath: string;
  savedLocalSyncFolderName: string | null;
  savedLocalSyncFolderPath: string | null;
  localSyncStatus: LocalAccountSyncStatus | null;
  setLocalSyncFolderPath: (value: string) => void;
  localSyncEnabled: boolean;
  handleToggleLocalSyncEnabled: (next: boolean) => void;
  handleSaveLocalSyncFolder: () => Promise<void>;
  handleExportLocalSyncOperations: () => Promise<void>;
  handleImportLocalSyncOperations: () => Promise<void>;
  loadingLocalSyncSettings: boolean;
  savingLocalSyncSettings: boolean;
  exportingLocalSyncOperations: boolean;
  importingLocalSyncOperations: boolean;
  localSyncLoadState: LocalAccountSyncLoadState;
  localSyncErrorMessage: string | null;
};

function invalidateLocalAccountSyncImportQueries(queryClient: QueryClient): void {
  invalidateOpmlImportQueries(queryClient);
  invalidateLocalAccountSyncImportArticleQueries(queryClient);
  invalidateQueryKeysLogOnly(queryClient, [TAGS_QUERY_KEY, ARTICLE_TAGS_QUERY_KEY, MUTE_KEYWORD_QUERY_KEY]);
}

export function useLocalAccountSync({ account, queryClient, t }: LocalAccountSyncParams): LocalAccountSyncResult {
  const [localSyncDraft, setLocalSyncDraft] = useState(EMPTY_LOCAL_SYNC_DRAFT);
  const localSyncDraftRef = useRef(EMPTY_LOCAL_SYNC_DRAFT);
  const pendingLocalSyncOperations = useRef(new Set<"settings" | "export" | "import">());
  const applyLocalSyncDraft = useCallback((draft: LocalSyncDraft) => {
    localSyncDraftRef.current = draft;
    setLocalSyncDraft(draft);
  }, []);
  const setLocalSyncFolderPath = (folderPath: string) =>
    applyLocalSyncDraft({ ...localSyncDraftRef.current, folderPath });
  const [localSyncLoadState, setLocalSyncLoadState] = useState<LocalAccountSyncLoadState>("loading");
  const [savedLocalSyncFolderName, setSavedLocalSyncFolderName] = useState<string | null>(null);
  const [savedLocalSyncFolderPath, setSavedLocalSyncFolderPath] = useState<string | null>(null);
  const [localSyncStatus, setLocalSyncStatus] = useState<LocalAccountSyncStatus | null>(null);
  const [savingLocalSyncSettings, setSavingLocalSyncSettings] = useState(false);
  const [exportingLocalSyncOperations, setExportingLocalSyncOperations] = useState(false);
  const [importingLocalSyncOperations, setImportingLocalSyncOperations] = useState(false);
  const [localSyncErrorMessage, setLocalSyncErrorMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const showLocalSyncSettingsError = createAccountDetailErrorToast(t, "account.local_sync_settings_failed", {
    persistMessage: setLocalSyncErrorMessage,
  });
  const showLocalSyncExportError = createAccountDetailErrorToast(t, "account.local_sync_export_failed", {
    persistMessage: setLocalSyncErrorMessage,
  });
  const showLocalSyncImportError = createAccountDetailErrorToast(t, "account.local_sync_import_failed", {
    persistMessage: setLocalSyncErrorMessage,
  });
  const statusRequestIdRef = useRef(0);
  const loadingLocalSyncSettingsRef = useRef(true);
  const pendingStatusRefreshRef = useRef(false);
  const refreshLocalSyncStatus = useCallback(async (accountId: string) => {
    if (loadingLocalSyncSettingsRef.current) {
      pendingStatusRefreshRef.current = true;
      return;
    }
    statusRequestIdRef.current += 1;
    const requestId = statusRequestIdRef.current;
    const result = await getLocalAccountSyncSettings(accountId);
    if (!mountedRef.current || requestId !== statusRequestIdRef.current) return;
    Result.pipe(
      result,
      Result.inspectError((error) => {
        console.error("Failed to refresh local sync status:", error);
      }),
      Result.inspect((settings) => {
        if (!settings) return;
        setSavedLocalSyncFolderName(settings.sync_folder_name);
        setSavedLocalSyncFolderPath(settings.sync_folder_path);
        setLocalSyncStatus({
          lastSyncAt: settings.last_sync_at ?? null,
          outboxCount: settings.outbox_count ?? null,
        });
      }),
    );
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    loadingLocalSyncSettingsRef.current = true;
    pendingStatusRefreshRef.current = false;
    statusRequestIdRef.current += 1;
    const requestId = statusRequestIdRef.current;
    setLocalSyncErrorMessage(null);
    setLocalSyncLoadState("loading");
    setSavedLocalSyncFolderName(null);
    setSavedLocalSyncFolderPath(null);
    setLocalSyncStatus(null);
    if (account.kind !== "Local") {
      loadingLocalSyncSettingsRef.current = false;
      applyLocalSyncDraft(EMPTY_LOCAL_SYNC_DRAFT);
      setLocalSyncLoadState("ready");
      return;
    }

    let cancelled = false;
    void getLocalAccountSyncSettings(account.id).then((result) => {
      if (cancelled || !mountedRef.current || requestId !== statusRequestIdRef.current) return;
      loadingLocalSyncSettingsRef.current = false;
      const shouldRefreshStatus = pendingStatusRefreshRef.current;
      pendingStatusRefreshRef.current = false;
      const showLoadError = createAccountDetailErrorToast(t, "account.local_sync_settings_failed", {
        persistMessage: setLocalSyncErrorMessage,
      });
      Result.pipe(
        result,
        Result.inspectError((error) => {
          setLocalSyncLoadState("error");
          showLoadError(error);
        }),
        Result.inspect((settings) => {
          setLocalSyncLoadState("ready");
          setLocalSyncErrorMessage(null);
          applyLocalSyncDraft({ folderPath: settings?.sync_folder_path ?? "", enabled: settings?.enabled ?? true });
          setSavedLocalSyncFolderName(settings?.sync_folder_name ?? null);
          setSavedLocalSyncFolderPath(settings?.sync_folder_path ?? null);
          setLocalSyncStatus(
            settings ? { lastSyncAt: settings.last_sync_at ?? null, outboxCount: settings.outbox_count ?? null } : null,
          );
        }),
      );
      if (shouldRefreshStatus) {
        void refreshLocalSyncStatus(account.id);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [account.id, account.kind, applyLocalSyncDraft, refreshLocalSyncStatus, t]);

  useEffect(() => {
    if (account.kind !== "Local" || localSyncLoadState !== "ready") return;
    return attachTauriListeners([
      listenTauriEvent<null>("sync-completed", () => {
        void refreshLocalSyncStatus(account.id);
      }),
    ]);
  }, [account.id, account.kind, localSyncLoadState, refreshLocalSyncStatus]);

  const loadingLocalSyncSettings = localSyncLoadState === "loading";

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
          statusRequestIdRef.current += 1;
          setLocalSyncErrorMessage(null);
          applyLocalSyncDraft({ folderPath: settings.sync_folder_path, enabled: settings.enabled });
          setSavedLocalSyncFolderName(settings.sync_folder_name);
          setSavedLocalSyncFolderPath(settings.sync_folder_path);
          setLocalSyncStatus({
            lastSyncAt: settings.last_sync_at ?? null,
            outboxCount: settings.outbox_count ?? null,
          });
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
            statusRequestIdRef.current += 1;
            setLocalSyncErrorMessage(null);
            applyLocalSyncDraft({ folderPath: settings.sync_folder_path, enabled: settings.enabled });
            setSavedLocalSyncFolderName(settings.sync_folder_name);
            setSavedLocalSyncFolderPath(settings.sync_folder_path);
            setLocalSyncStatus({
              lastSyncAt: settings.last_sync_at ?? null,
              outboxCount: settings.outbox_count ?? null,
            });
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
          setLocalSyncErrorMessage(null);
          useUiStore.getState().showToast(t("account.local_sync_export_success", { count: report.operations_written }));
          void refreshLocalSyncStatus(account.id);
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
          setLocalSyncErrorMessage(null);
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
          void refreshLocalSyncStatus(account.id);
        }),
      );
    } finally {
      pendingLocalSyncOperations.current.delete("import");
      if (mountedRef.current) {
        setImportingLocalSyncOperations(false);
      }
    }
  };

  return {
    localSyncFolderPath: localSyncDraft.folderPath,
    savedLocalSyncFolderName,
    savedLocalSyncFolderPath,
    localSyncStatus,
    setLocalSyncFolderPath,
    localSyncEnabled: localSyncDraft.enabled,
    handleToggleLocalSyncEnabled,
    handleSaveLocalSyncFolder,
    handleExportLocalSyncOperations,
    handleImportLocalSyncOperations,
    loadingLocalSyncSettings,
    savingLocalSyncSettings,
    exportingLocalSyncOperations,
    importingLocalSyncOperations,
    localSyncLoadState,
    localSyncErrorMessage,
  };
}
