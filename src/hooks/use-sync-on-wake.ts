import { useEffect, useEffectEvent } from "react";
import { triggerWakeSync } from "@/api/tauri-commands";
import { APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS } from "@/constants/ui-runtime";
import { getCurrentTimeMs } from "@/lib/datetime";
import { logRuntimeDiagnostic } from "@/lib/runtime/diagnostics";
import { logWakeSyncResult } from "@/lib/sync/app-sync-results";

export function useSyncOnWake(onVisible?: () => void): void {
  const notifyVisible = useEffectEvent(() => onVisible?.());
  useEffect(() => {
    let hiddenAt = document.hidden ? getCurrentTimeMs() : undefined;
    let active = true;
    let inFlight = false;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        hiddenAt ??= getCurrentTimeMs();
        return;
      }
      const hiddenSince = hiddenAt;
      hiddenAt = undefined;
      if (
        inFlight ||
        hiddenSince === undefined ||
        getCurrentTimeMs() - hiddenSince < APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS
      ) {
        return;
      }
      notifyVisible();
      inFlight = true;
      void triggerWakeSync()
        .then((result) => {
          if (active) {
            logWakeSyncResult(result);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            logRuntimeDiagnostic("sync-on-wake", "Sync on wake rejected at app boundary:", error);
          }
        })
        .finally(() => {
          inFlight = false;
        });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);
}
