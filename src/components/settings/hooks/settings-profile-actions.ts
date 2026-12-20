import { Result } from "@praha/byethrow";
import type { TFunction } from "i18next";
import type { RefObject } from "react";
import type { SettingsProfileImportResult } from "@/api/schemas";
import { SETTINGS_PROFILE_IMPORT_MAX_BYTES } from "@/api/schemas/commands/settings-profile";
import type { AppError } from "@/api/tauri-commands";
import { exportSettingsProfileToFile, importSettingsProfile, previewSettingsProfileImport } from "@/api/tauri-commands";
import { showSaveDialog } from "@/lib/platform/save-dialog";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastData } from "@/lib/ui/toast.types";
import type { UiStoreState } from "@/stores/ui-store";
import {
  buildSettingsProfileImportSuccessMessage,
  getErrorMessage,
  getUserFacingAppErrorMessage,
  SETTINGS_PROFILE_EXPORT_FILENAME,
} from "./data-settings-messages";
import { isDataSettingsActionInFlight } from "./lifecycle";
import { formatBytes } from "./recovery";

export type SettingsProfileFailureOperation = "exportProfile" | "importProfile";

export type SettingsProfileActionFailures = Record<SettingsProfileFailureOperation, string | null>;

export type SettingsProfileActionContext = {
  t: TFunction<"settings">;
  showToast: (message: string | ToastData) => void;
  setSettingsLoading?: (loading: boolean) => void;
  mountedRef: RefObject<boolean>;
  exporting: boolean;
  importing: boolean;
  setExporting: (value: boolean) => void;
  setImporting: (value: boolean) => void;
  clearFailure: (operation: SettingsProfileFailureOperation) => void;
  reportFailure: (operation: SettingsProfileFailureOperation, message: string) => void;
};

export function createExportSettingsProfileHandler({
  t,
  showToast,
  setSettingsLoading,
  mountedRef,
  exporting,
  importing,
  setExporting,
  clearFailure,
  reportFailure,
}: SettingsProfileActionContext) {
  return async () => {
    if (!mountedRef.current || exporting || importing || isDataSettingsActionInFlight()) {
      return;
    }

    clearFailure("exportProfile");
    setExporting(true);
    setSettingsLoading?.(true);
    try {
      const path = await showSaveDialog({
        defaultPath: SETTINGS_PROFILE_EXPORT_FILENAME,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!mountedRef.current) {
        return;
      }
      if (path === null) {
        showToast({ message: t("data.settings_profile_export_canceled"), severity: "info" });
        return;
      }
      Result.pipe(
        await exportSettingsProfileToFile(path),
        Result.inspect(() => {
          if (!mountedRef.current) {
            return;
          }
          showToast(t("data.settings_profile_export_success"));
        }),
        Result.inspectError((error) => {
          if (!mountedRef.current) {
            return;
          }
          console.error("Failed to export settings profile:", error);
          reportFailure(
            "exportProfile",
            t("data.settings_profile_export_failed", { message: getUserFacingAppErrorMessage(error) }),
          );
        }),
      );
    } catch (error) {
      if (mountedRef.current) {
        console.error("Failed to export settings profile:", error);
        reportFailure(
          "exportProfile",
          t("data.settings_profile_export_failed", {
            message: localizeUserVisibleAppErrorMessage(getErrorMessage(error)),
          }),
        );
      }
    } finally {
      if (mountedRef.current) {
        setExporting(false);
      }
      setSettingsLoading?.(false);
    }
  };
}

type ImportSettingsProfileFileHandlerParams = {
  profileImportInFlightRef: RefObject<boolean>;
  showConfirm: UiStoreState["showConfirm"];
};

export function createImportSettingsProfileFileHandler(
  {
    t,
    showToast,
    setSettingsLoading,
    mountedRef,
    exporting,
    setImporting,
    clearFailure,
    reportFailure,
  }: SettingsProfileActionContext,
  { profileImportInFlightRef, showConfirm }: ImportSettingsProfileFileHandlerParams,
) {
  const runSettingsProfileImportAction = async (
    action: () => Promise<Awaited<ReturnType<typeof importSettingsProfile>> | undefined>,
    onSuccess: (result: SettingsProfileImportResult) => void,
  ) => {
    if (!mountedRef.current || exporting || profileImportInFlightRef.current || isDataSettingsActionInFlight()) {
      return;
    }

    clearFailure("importProfile");
    profileImportInFlightRef.current = true;
    setImporting(true);
    setSettingsLoading?.(true);
    try {
      const actionResult = await action();
      if (!mountedRef.current || actionResult === undefined) {
        return;
      }
      if (Result.isFailure(actionResult)) {
        const error = Result.unwrapError(actionResult);
        console.error("Failed to import settings profile:", error);
        reportFailure(
          "importProfile",
          t("data.settings_profile_import_failed", { message: getUserFacingAppErrorMessage(error) }),
        );
        return;
      }
      onSuccess(Result.unwrap(actionResult));
    } catch (error) {
      if (mountedRef.current) {
        console.error("Failed to import settings profile:", error);
        reportFailure(
          "importProfile",
          t("data.settings_profile_import_failed", {
            message: localizeUserVisibleAppErrorMessage(getErrorMessage(error)),
          }),
        );
      }
    } finally {
      profileImportInFlightRef.current = false;
      if (mountedRef.current) {
        setImporting(false);
      }
      setSettingsLoading?.(false);
    }
  };

  return async (file: File) => {
    let profileJson = "";
    await runSettingsProfileImportAction(
      async () => {
        if (file.size > SETTINGS_PROFILE_IMPORT_MAX_BYTES) {
          return Result.fail({
            type: "UserVisible",
            message: t("data.settings_profile_import_too_large", {
              max: formatBytes(SETTINGS_PROFILE_IMPORT_MAX_BYTES),
            }),
          } satisfies AppError);
        }
        profileJson = await file.text();
        if (!mountedRef.current) {
          return;
        }
        return previewSettingsProfileImport(profileJson);
      },
      (preview) => {
        showConfirm(
          t("data.settings_profile_import_confirm", {
            accountsCreated: preview.accounts_created,
            accountsUpdated: preview.accounts_updated,
            preferencesImported: preview.preferences_imported,
            tagsCreated: preview.tags_created,
            tagsUpdated: preview.tags_updated,
            muteKeywordsCreated: preview.mute_keywords_created,
          }),
          () =>
            runSettingsProfileImportAction(
              () => importSettingsProfile(profileJson),
              (importResult) => {
                showToast(buildSettingsProfileImportSuccessMessage(t, importResult));
              },
            ),
          { actionLabel: t("data.settings_profile_import"), variant: "warning" },
        );
      },
    );
  };
}
