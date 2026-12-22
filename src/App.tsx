import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { MOTION_DATA_APP_BOOTING_ATTRIBUTE } from "@/constants";
import { useDevIntent } from "@/dev/use-dev-intent";
import { useResolvedDevIntent } from "@/dev/use-resolved-dev-intent";
import { scheduleAnimationFrameWithTimeoutFallback } from "@/lib/dom/animation-frame";
import { triggerStartupSync } from "./api/tauri-commands";
import { AgentationMount } from "./components/app/agentation-mount";
import { AppShell } from "./components/app-shell";
import { BulkUnsubscribeRunner } from "./components/subscriptions-index/bulk-unsubscribe-runner";
import { scheduleFeedTagSync, useAutomaticFeedTagSync } from "./hooks/use-feed-tag-sync";
import { useMuteKeywordMcpChanges } from "./hooks/use-mute-keywords";
import { useSyncOnWake } from "./hooks/use-sync-on-wake";
import { queryClient } from "./lib/query/query-client";
import { invalidateSyncCompletedQueries } from "./lib/query/query-invalidation";
import { logRuntimeDiagnostic } from "./lib/runtime/diagnostics";
import { attachTauriListeners, listenTauriEvent } from "./lib/runtime/tauri-event-listeners";
import { logStartupSyncResult } from "./lib/sync/app-sync-results";
import { markStartupSyncTriggered, shouldThrottleStartupSync } from "./lib/sync/startup-sync-storage";
import { usePreferencesStore } from "./stores/preferences-store";
import { useUiStore } from "./stores/ui-store";

function AppInner() {
  const loadPreferences = usePreferencesStore((s) => s.loadPreferences);
  const preferencesLoaded = usePreferencesStore((s) => s.loaded);
  const selectedAccountId = useUiStore((s) => s.selectedAccountId);
  const { intent: activeDevIntent, ready: devIntentReady } = useResolvedDevIntent();
  useDevIntent();

  useEffect(() => {
    loadPreferences();
  }, [loadPreferences]);

  const bootMotionSuppressedRef = useRef(false);

  useEffect(() => {
    if (!preferencesLoaded || bootMotionSuppressedRef.current) {
      return;
    }

    let cancelled = false;
    let cancelInner: (() => void) | undefined;

    const cancelOuter = scheduleAnimationFrameWithTimeoutFallback(() => {
      if (cancelled) {
        return;
      }
      cancelInner = scheduleAnimationFrameWithTimeoutFallback(() => {
        if (cancelled) {
          return;
        }
        document.documentElement.removeAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE);
        bootMotionSuppressedRef.current = true;
      });
    });

    return () => {
      cancelled = true;
      cancelOuter();
      cancelInner?.();
    };
  }, [preferencesLoaded]);

  const startupSyncRequested = useRef(false);

  useEffect(() => {
    if (!devIntentReady || !preferencesLoaded || startupSyncRequested.current || activeDevIntent !== null) {
      return;
    }

    const startupSyncAccountId = selectedAccountId ?? undefined;
    if (shouldThrottleStartupSync(undefined, undefined, startupSyncAccountId)) {
      return;
    }

    startupSyncRequested.current = true;
    markStartupSyncTriggered(undefined, undefined, startupSyncAccountId);
    void triggerStartupSync(startupSyncAccountId)
      .then(logStartupSyncResult)
      .catch((error: unknown) => {
        logRuntimeDiagnostic("startup-sync", "Startup sync rejected:", error);
      });
  }, [activeDevIntent, devIntentReady, preferencesLoaded, selectedAccountId]);

  const feedTagSyncReady = devIntentReady && preferencesLoaded && activeDevIntent === null;
  useSyncOnWake(() => {
    if (feedTagSyncReady) scheduleFeedTagSync(queryClient);
  });
  useAutomaticFeedTagSync(feedTagSyncReady);
  useMuteKeywordMcpChanges();

  // Keep background sync invalidation scoped to data that can change during sync.
  useEffect(() => {
    return attachTauriListeners([
      listenTauriEvent("sync-completed", () => {
        invalidateSyncCompletedQueries(queryClient);
        scheduleFeedTagSync(queryClient);
      }),
    ]);
  }, []);

  return <AppShell />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppInner />
      <AgentationMount />
      <BulkUnsubscribeRunner />
    </QueryClientProvider>
  );
}
