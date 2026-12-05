import { Result } from "@praha/byethrow";
import { type Dispatch, type RefObject, useCallback, useEffect } from "react";
import { getDatabaseInfo } from "@/api/tauri-commands";
import {
  type DataSettingsActionOwnerId,
  getDataSettingsActionLifecycle,
  subscribeToDataSettingsActionLifecycle,
} from "./lifecycle";
import { classifyDatabaseRuntimeRecoverySurface, logDatabaseRuntimeRecoverySurface } from "./recovery";
import type { DataSettingsControllerAction } from "./reducer";

type UseDatabaseInfoSyncParams = {
  dispatch: Dispatch<DataSettingsControllerAction>;
  controllerId: DataSettingsActionOwnerId;
  databaseSizeRequestRevisionRef: RefObject<number>;
  mountedRef: RefObject<boolean>;
};

export function useDatabaseInfoSync({
  dispatch,
  controllerId,
  databaseSizeRequestRevisionRef,
  mountedRef,
}: UseDatabaseInfoSyncParams) {
  const isActiveDatabaseSizeRequest = useCallback(
    (requestRevision: number) => {
      return mountedRef.current && requestRevision === databaseSizeRequestRevisionRef.current;
    },
    [mountedRef, databaseSizeRequestRevisionRef],
  );

  const fetchDbInfo = useCallback(async () => {
    databaseSizeRequestRevisionRef.current += 1;
    const requestRevision = databaseSizeRequestRevisionRef.current;
    try {
      Result.pipe(
        await getDatabaseInfo(),
        Result.inspect((info) => {
          if (!isActiveDatabaseSizeRequest(requestRevision)) {
            return;
          }
          dispatch({
            type: "set-database-size-ready",
            value: info.total_size_bytes,
          });
        }),
        Result.inspectError((error) => {
          if (!isActiveDatabaseSizeRequest(requestRevision)) {
            return;
          }
          const recoverySurface = classifyDatabaseRuntimeRecoverySurface(error, "read");
          logDatabaseRuntimeRecoverySurface(recoverySurface, "read", error);
          console.error("Failed to get database info:", error);
          dispatch({ type: "set-database-size-error", recoverySurface });
        }),
      );
    } catch (error) {
      if (!isActiveDatabaseSizeRequest(requestRevision)) {
        return;
      }
      console.error("Failed to get database info:", error);
      dispatch({ type: "set-database-size-error", recoverySurface: null });
    }
  }, [dispatch, databaseSizeRequestRevisionRef, isActiveDatabaseSizeRequest]);

  useEffect(() => {
    mountedRef.current = true;
    let previousLifecycle = getDataSettingsActionLifecycle();
    const unsubscribeFromActionLifecycle = subscribeToDataSettingsActionLifecycle((lifecycle) => {
      dispatch({ type: "set-vacuuming", value: lifecycle.vacuuming });
      dispatch({
        type: "set-opening-log-dir",
        value: lifecycle.openingLogDir,
      });
      if (
        previousLifecycle.vacuuming &&
        !lifecycle.vacuuming &&
        lifecycle.lastCompletedVacuumOwnerId !== controllerId
      ) {
        void fetchDbInfo();
      }
      previousLifecycle = lifecycle;
    });
    void fetchDbInfo();
    return () => {
      mountedRef.current = false;
      databaseSizeRequestRevisionRef.current += 1;
      unsubscribeFromActionLifecycle();
    };
  }, [controllerId, fetchDbInfo, dispatch, mountedRef, databaseSizeRequestRevisionRef]);

  return { isActiveDatabaseSizeRequest, fetchDbInfo };
}
