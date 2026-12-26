import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { exportOpmlToFile, importOpml } from "@/api/tauri-commands";
import { showSaveDialog } from "@/lib/platform/save-dialog";
import { invalidateOpmlImportQueries } from "@/lib/query/query-invalidation";
import { getErrorMessage } from "@/lib/ui/errors";
import { useUiStore } from "@/stores/ui-store";
import { createAccountDetailErrorToast } from "../../account-detail/toast";
import type { AccountDetailAccount } from "../../account-detail/types";
import { announceOpmlExport } from "./opml-export-feedback";
import { startOpmlImportReceipt } from "./opml-import-receipt";

type AccountOpmlTransferParams = {
  account: AccountDetailAccount;
  queryClient: QueryClient;
  t: TFunction<"settings">;
};

export type AccountOpmlTransferResult = {
  handleImportOpml: (file: File) => Promise<void>;
  handleExportOpml: () => Promise<void>;
  importingOpml: boolean;
  exportingOpml: boolean;
  errorMessage: string | null;
  importSummary: string | null;
};

export function buildOpmlExportFilename(accountName: string): string {
  const safeName = accountName
    .trim()
    .replace(/[<>:"/\\|?*]/g, "")
    .trim();
  return safeName ? `${safeName}-feeds.opml` : "feeds.opml";
}

export function useAccountOpmlTransfer({
  account,
  queryClient,
  t,
}: AccountOpmlTransferParams): AccountOpmlTransferResult {
  const importInFlightRef = useRef(false);
  const exportInFlightRef = useRef(false);
  const [importingOpml, setImportingOpml] = useState(false);
  const [exportingOpml, setExportingOpml] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const showImportError = createAccountDetailErrorToast(t, "account.failed_to_import_opml", {
    persistMessage: setErrorMessage,
  });
  const showExportError = createAccountDetailErrorToast(t, "account.failed_to_export_opml", {
    persistMessage: setErrorMessage,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
    setImportSummary(null);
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
          const counts = { added: feeds.length, duplicates: duplicate_count };
          if (!mountedRef.current) {
            if (isLocalImport) {
              useUiStore
                .getState()
                .showToast(t("account.import_opml_summary_for_account", { ...counts, account: importAccountName }), {
                  keepVisibleDuringSyncRecovery: true,
                });
            }
            return;
          }
          setErrorMessage(null);
          setImportSummary(t("data.opml_import_summary", counts));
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
          setErrorMessage(null);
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

  return {
    handleImportOpml,
    handleExportOpml,
    importingOpml,
    exportingOpml,
    errorMessage,
    importSummary,
  };
}
