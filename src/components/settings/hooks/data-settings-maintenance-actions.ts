import { Result } from "@praha/byethrow";
import type { RefObject } from "react";
import { backupDatabase, openLogDir, vacuumDatabase } from "@/api/tauri-commands";
import i18n from "@/lib/i18n";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { DataSettingsActionContext } from "./data-settings-action-context";
import { getErrorMessage, getUserFacingAppErrorMessage } from "./data-settings-messages";
import {
  type DataSettingsActionOwnerId,
  isDataSettingsActionInFlight,
  setDataSettingsActionLifecycle,
} from "./lifecycle";
import { classifyDatabaseRuntimeRecoverySurface, formatBytes, logDatabaseRuntimeRecoverySurface } from "./recovery";

type VacuumHandlerParams = {
  controllerId: DataSettingsActionOwnerId;
  databaseSizeRequestRevisionRef: RefObject<number>;
  isActiveDatabaseSizeRequest: (requestRevision: number) => boolean;
};

export function createVacuumHandler(
  {
    t,
    showToast,
    setSettingsLoading,
    dispatch,
    mountedRef,
    state,
    clearActionFailure,
    reportActionFailure,
  }: DataSettingsActionContext,
  { controllerId, databaseSizeRequestRevisionRef, isActiveDatabaseSizeRequest }: VacuumHandlerParams,
) {
  const { databaseSizeStatus, totalSize, backingUp } = state;

  return async () => {
    if (!mountedRef.current || databaseSizeStatus !== "ready" || backingUp || isDataSettingsActionInFlight()) {
      return;
    }

    setDataSettingsActionLifecycle("vacuuming", true, controllerId);
    clearActionFailure("vacuum");
    const sizeBefore = totalSize;
    databaseSizeRequestRevisionRef.current += 1;
    const requestRevision = databaseSizeRequestRevisionRef.current;
    setSettingsLoading?.(true);
    dispatch({ type: "set-vacuuming", value: true });
    try {
      Result.pipe(
        await vacuumDatabase(),
        Result.inspect((info) => {
          if (!isActiveDatabaseSizeRequest(requestRevision)) {
            return;
          }
          dispatch({
            type: "set-database-size-ready",
            value: info.total_size_bytes,
          });
          const saved = sizeBefore != null ? sizeBefore - info.total_size_bytes : 0;
          showToast(
            t("data.vacuum_success", {
              saved: saved > 0 ? `-${formatBytes(saved)}` : formatBytes(0),
            }),
          );
        }),
        Result.inspectError((error) => {
          if (!mountedRef.current) {
            return;
          }
          const recoverySurface = classifyDatabaseRuntimeRecoverySurface(error, "write");
          logDatabaseRuntimeRecoverySurface(recoverySurface, "write", error);
          dispatch({
            type: "set-database-runtime-recovery-surface",
            recoverySurface,
          });
          console.error("VACUUM failed:", error);
          reportActionFailure("vacuum", t("data.vacuum_failed", { message: getUserFacingAppErrorMessage(error) }));
        }),
      );
    } catch (error) {
      if (mountedRef.current) {
        console.error("VACUUM failed:", error);
        reportActionFailure(
          "vacuum",
          t("data.vacuum_failed", { message: localizeUserVisibleAppErrorMessage(getErrorMessage(error)) }),
        );
      }
    } finally {
      setDataSettingsActionLifecycle("vacuuming", false, controllerId);
      setSettingsLoading?.(false);
    }
  };
}

export function createBackupDatabaseHandler({
  t,
  showToast,
  setSettingsLoading,
  dispatch,
  mountedRef,
  state,
  clearActionFailure,
  reportActionFailure,
}: DataSettingsActionContext) {
  const { backingUp, exportingSettingsProfile, importingSettingsProfile } = state;

  return async () => {
    if (
      !mountedRef.current ||
      backingUp ||
      exportingSettingsProfile ||
      importingSettingsProfile ||
      isDataSettingsActionInFlight()
    ) {
      return;
    }

    clearActionFailure("backup");
    dispatch({ type: "set-backing-up", value: true });
    setSettingsLoading?.(true);
    try {
      Result.pipe(
        await backupDatabase(),
        Result.inspect(() => {
          if (!mountedRef.current) {
            return;
          }
          showToast(t("data.backup_success"));
        }),
        Result.inspectError((error) => {
          if (!mountedRef.current) {
            return;
          }
          const recoverySurface = classifyDatabaseRuntimeRecoverySurface(error, "write");
          logDatabaseRuntimeRecoverySurface(recoverySurface, "write", error);
          dispatch({
            type: "set-database-runtime-recovery-surface",
            recoverySurface,
          });
          console.error("Database backup failed:", error);
          const message =
            recoverySurface?.mode === "retry_when_idle"
              ? i18n.t("errors.database_locked")
              : getUserFacingAppErrorMessage(error);
          reportActionFailure("backup", t("data.backup_failed", { message }));
        }),
      );
    } catch (error) {
      if (mountedRef.current) {
        console.error("Database backup failed:", error);
        reportActionFailure(
          "backup",
          t("data.backup_failed", { message: localizeUserVisibleAppErrorMessage(getErrorMessage(error)) }),
        );
      }
    } finally {
      if (mountedRef.current) {
        dispatch({ type: "set-backing-up", value: false });
      }
      setSettingsLoading?.(false);
    }
  };
}

export function createOpenLogDirHandler({
  t,
  setSettingsLoading,
  dispatch,
  mountedRef,
  state,
  clearActionFailure,
  reportActionFailure,
}: DataSettingsActionContext) {
  const { backingUp } = state;

  return async () => {
    if (!mountedRef.current || backingUp || isDataSettingsActionInFlight()) {
      return;
    }

    setDataSettingsActionLifecycle("openingLogDir", true);
    clearActionFailure("openLogDir");
    setSettingsLoading?.(true);
    dispatch({ type: "set-opening-log-dir", value: true });
    try {
      Result.pipe(
        await openLogDir(),
        Result.inspectError((error) => {
          if (!mountedRef.current) {
            return;
          }
          console.error("Failed to open log directory:", error);
          reportActionFailure(
            "openLogDir",
            t("data.open_log_dir_failed", { message: getUserFacingAppErrorMessage(error) }),
          );
        }),
      );
    } catch (error) {
      if (mountedRef.current) {
        console.error("Failed to open log directory:", error);
        reportActionFailure(
          "openLogDir",
          t("data.open_log_dir_failed", { message: localizeUserVisibleAppErrorMessage(getErrorMessage(error)) }),
        );
      }
    } finally {
      setDataSettingsActionLifecycle("openingLogDir", false);
      setSettingsLoading?.(false);
    }
  };
}
