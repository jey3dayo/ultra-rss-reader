import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";
import {
  createExportSettingsProfileHandler,
  createImportSettingsProfileFileHandler,
  type SettingsProfileActionContext,
  type SettingsProfileActionFailures,
  type SettingsProfileFailureOperation,
} from "./settings-profile-actions";
import { useRegisterSettingsDirtyState } from "./use-settings-dirty-state-registry";

type UseSettingsProfileControllerParams = {
  t: TFunction<"settings">;
  showToast: (message: string | ToastData) => void;
  setSettingsLoading?: (loading: boolean) => void;
};

const initialFailures: SettingsProfileActionFailures = {
  exportProfile: null,
  importProfile: null,
};

export function useSettingsProfileController({ t, showToast, setSettingsLoading }: UseSettingsProfileControllerParams) {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [actionFailures, setActionFailures] = useState(initialFailures);
  const mountedRef = useRef(false);
  const profileImportInFlightRef = useRef(false);
  const showConfirm = useUiStore((s) => s.showConfirm);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useRegisterSettingsDirtyState({
    owner: "settings-profile",
    dirty: false,
    pending: exporting || importing,
    blockingReason: exporting || importing ? "settings-profile-pending" : null,
  });

  const clearFailure = (operation: SettingsProfileFailureOperation) => {
    setActionFailures((current) => ({ ...current, [operation]: null }));
  };
  const reportFailure = (operation: SettingsProfileFailureOperation, message: string) => {
    setActionFailures((current) => ({ ...current, [operation]: message }));
    showToast({ message, severity: "error" });
  };
  const context: SettingsProfileActionContext = {
    t,
    showToast,
    setSettingsLoading,
    mountedRef,
    exporting,
    importing,
    setExporting,
    setImporting,
    clearFailure,
    reportFailure,
  };

  return {
    exporting,
    importing,
    actionFailures,
    handleExportSettingsProfile: createExportSettingsProfileHandler(context),
    handleImportSettingsProfileFile: createImportSettingsProfileFileHandler(context, {
      profileImportInFlightRef,
      showConfirm,
    }),
  };
}
