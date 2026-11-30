import { Result } from "@praha/byethrow";
import { restartApp } from "@/api/tauri-commands";
import i18n from "@/lib/i18n";
import { logRuntimeDiagnostic } from "@/lib/runtime/diagnostics";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { isWindowFullscreen, setWindowFullscreen } from "@/lib/window/tauri-window";
import { useUiStore } from "@/stores/ui-store";

/**
 * Toggle fullscreen mode via the Tauri window API.
 * Silently no-ops in browser (non-Tauri) contexts.
 */
export async function toggleFullscreen(): Promise<void> {
  const fullscreenResult = await isWindowFullscreen();
  if (Result.isFailure(fullscreenResult)) {
    logRuntimeDiagnostic(
      "window-runtime-error",
      "Failed to read fullscreen state.",
      Result.unwrapError(fullscreenResult),
    );
    return;
  }

  const setFullscreenResult = await setWindowFullscreen(!Result.unwrap(fullscreenResult));
  if (Result.isFailure(setFullscreenResult)) {
    logRuntimeDiagnostic(
      "window-runtime-error",
      "Failed to update fullscreen state.",
      Result.unwrapError(setFullscreenResult),
    );
  }
}

async function restartApplication(): Promise<void> {
  if (import.meta.env.DEV) {
    // Tauri's native app.restart() detaches a new dev process from `cargo run`,
    // which can leave the relaunched window blank. Keep the dev shortcut scoped
    // to a frontend reload so the active dev session stays attached.
    window.location.reload();
    return;
  }

  const result = await restartApp();
  Result.pipe(
    result,
    Result.inspectError((error) => {
      useUiStore
        .getState()
        .showToast({ message: localizeUserVisibleAppErrorMessage(error.message), severity: "error", persistent: true });
      logRuntimeDiagnostic("app-action-window", "[actions:window] restart-app failed.", error);
    }),
  );
}

export function requestApplicationRestart(): void {
  const store = useUiStore.getState();
  // The dialog title is derived from actionLabel, so the message must be distinct
  // copy; reusing the label rendered it as both the heading and the description.
  store.showConfirm(i18n.t("reader:confirm_restart_app"), restartApplication, {
    actionLabel: i18n.t("reader:command_palette.restart_app"),
    variant: "warning",
  });
}
