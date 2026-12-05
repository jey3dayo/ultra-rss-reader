import type { TFunction } from "i18next";
import type { Dispatch, RefObject } from "react";
import type { ToastData } from "@/lib/ui/toast.types";
import type {
  DataSettingsActionFailureOperation,
  DataSettingsControllerAction,
  DataSettingsControllerState,
} from "./reducer";

export type DataSettingsActionContext = {
  t: TFunction<"settings">;
  showToast: (message: string | ToastData) => void;
  setSettingsLoading?: (loading: boolean) => void;
  dispatch: Dispatch<DataSettingsControllerAction>;
  mountedRef: RefObject<boolean>;
  state: DataSettingsControllerState;
  clearActionFailure: (operation: DataSettingsActionFailureOperation) => void;
  reportActionFailure: (operation: DataSettingsActionFailureOperation, message: string) => void;
};

export function createActionFailureHandlers(
  dispatch: Dispatch<DataSettingsControllerAction>,
  showToast: (message: string | ToastData) => void,
) {
  const clearActionFailure = (operation: DataSettingsActionFailureOperation) => {
    dispatch({ type: "set-action-failure", operation, message: null });
  };

  const reportActionFailure = (operation: DataSettingsActionFailureOperation, message: string) => {
    dispatch({ type: "set-action-failure", operation, message });
    showToast({ message, severity: "error" });
  };

  return { clearActionFailure, reportActionFailure };
}
