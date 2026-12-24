import { Result } from "@praha/byethrow";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { openLogDir } from "@/api/tauri-commands";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastData } from "@/lib/ui/toast.types";
import { getErrorMessage, getUserFacingAppErrorMessage } from "./data-settings-messages";
import { isDataSettingsActionInFlight, setDataSettingsActionLifecycle } from "./lifecycle";

type UseOpenLogDirParams = {
  t: TFunction<"settings">;
  showToast: (message: string | ToastData) => void;
  setSettingsLoading?: (loading: boolean) => void;
};

export function useOpenLogDir({ t, showToast, setSettingsLoading }: UseOpenLogDirParams) {
  const [openingLogDir, setOpeningLogDir] = useState(false);
  const [openLogDirError, setOpenLogDirError] = useState<string | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleOpenLogDir = async () => {
    if (!mountedRef.current || isDataSettingsActionInFlight()) {
      return;
    }

    setDataSettingsActionLifecycle("openingLogDir", true);
    setOpenLogDirError(null);
    setSettingsLoading?.(true);
    setOpeningLogDir(true);
    try {
      Result.pipe(
        await openLogDir(),
        Result.inspectError((error) => {
          if (!mountedRef.current) {
            return;
          }
          console.error("Failed to open log directory:", error);
          const message = t("history_and_logs.open_log_dir_failed", {
            message: getUserFacingAppErrorMessage(error),
          });
          setOpenLogDirError(message);
          showToast({ message, severity: "error" });
        }),
      );
    } catch (error) {
      if (mountedRef.current) {
        console.error("Failed to open log directory:", error);
        const message = t("history_and_logs.open_log_dir_failed", {
          message: localizeUserVisibleAppErrorMessage(getErrorMessage(error)),
        });
        setOpenLogDirError(message);
        showToast({ message, severity: "error" });
      }
    } finally {
      setDataSettingsActionLifecycle("openingLogDir", false);
      setSettingsLoading?.(false);
      if (mountedRef.current) {
        setOpeningLogDir(false);
      }
    }
  };

  return { openingLogDir, openLogDirError, handleOpenLogDir };
}
