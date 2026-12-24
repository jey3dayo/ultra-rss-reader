import type { TFunction } from "i18next";
import { useReducer, useRef, useState } from "react";
import type { ToastData } from "@/lib/ui/toast.types";
import { createActionFailureHandlers, type DataSettingsActionContext } from "./data-settings-action-context";
import { createBackupDatabaseHandler, createVacuumHandler } from "./data-settings-maintenance-actions";
import { type DataSettingsActionOwnerId, getDataSettingsActionLifecycle } from "./lifecycle";
import { type DatabaseRuntimeRecoverySurface, type DatabaseSizeStatus, formatBytes } from "./recovery";
import {
  type DataSettingsActionFailures,
  dataSettingsControllerReducer,
  initialDataSettingsControllerState,
} from "./reducer";
import { useDatabaseInfoSync } from "./use-database-info-sync";

export type { DatabaseSizeStatus } from "./recovery";
export type { DataSettingsActionFailures } from "./reducer";

type UseDataSettingsControllerParams = {
  t: TFunction<"settings">;
  showToast: (message: string | ToastData) => void;
  setSettingsLoading?: (loading: boolean) => void;
};

type UseDataSettingsControllerResult = {
  databaseSizeStatus: DatabaseSizeStatus;
  databaseSizeValue: string;
  databaseRuntimeRecoverySurface: DatabaseRuntimeRecoverySurface | null;
  vacuuming: boolean;
  backingUp: boolean;
  actionFailures: DataSettingsActionFailures;
  handleVacuum: () => Promise<void>;
  handleBackupDatabase: () => Promise<void>;
};

export function useDataSettingsController({
  t,
  showToast,
  setSettingsLoading,
}: UseDataSettingsControllerParams): UseDataSettingsControllerResult {
  const [state, dispatch] = useReducer(dataSettingsControllerReducer, {
    ...initialDataSettingsControllerState,
    ...getDataSettingsActionLifecycle(),
  });
  const { databaseSizeStatus, totalSize, databaseRuntimeRecoverySurface, vacuuming } = state;
  const { backingUp, actionFailures } = state;
  const [controllerId] = useState<DataSettingsActionOwnerId>(() => Symbol("data-settings-controller"));
  const databaseSizeRequestRevisionRef = useRef(0);
  const mountedRef = useRef(false);

  const { isActiveDatabaseSizeRequest } = useDatabaseInfoSync({
    dispatch,
    controllerId,
    databaseSizeRequestRevisionRef,
    mountedRef,
  });

  const actionContext: DataSettingsActionContext = {
    t,
    showToast,
    setSettingsLoading,
    dispatch,
    mountedRef,
    state,
    ...createActionFailureHandlers(dispatch, showToast),
  };

  const handleVacuum = createVacuumHandler(actionContext, {
    controllerId,
    databaseSizeRequestRevisionRef,
    isActiveDatabaseSizeRequest,
  });
  const handleBackupDatabase = createBackupDatabaseHandler(actionContext);

  return {
    databaseSizeStatus,
    databaseSizeValue: totalSize != null ? formatBytes(totalSize) : "",
    databaseRuntimeRecoverySurface,
    vacuuming,
    backingUp,
    actionFailures,
    handleVacuum,
    handleBackupDatabase,
  };
}
