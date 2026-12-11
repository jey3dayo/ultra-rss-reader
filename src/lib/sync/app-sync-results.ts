import { Result } from "@praha/byethrow";
import type { WakeSyncResultDto } from "@/api/schemas";
import type { AppError } from "@/api/tauri-commands";
import { logRuntimeDiagnostic } from "@/lib/runtime/diagnostics";

export function logStartupSyncResult<TSuccess>(result: Result.Result<TSuccess, AppError>): void {
  Result.pipe(
    result,
    Result.inspectError((error) => {
      logRuntimeDiagnostic("startup-sync", "Startup sync failed:", error);
    }),
  );
}

export function logWakeSyncResult(result: Result.Result<WakeSyncResultDto, AppError>): void {
  Result.pipe(
    result,
    Result.inspect((accounts) => {
      for (const account of accounts) {
        if (account.status === "failed") {
          logRuntimeDiagnostic("sync-on-wake", "Sync on wake failed:", account.account_id, account.message);
        }
      }
    }),
    Result.inspectError((error) => {
      logRuntimeDiagnostic("sync-on-wake", "Sync on wake failed:", error);
    }),
  );
}
