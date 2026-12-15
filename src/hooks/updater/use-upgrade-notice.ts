import { useEffect, useRef } from "react";
import { STORAGE_KEYS } from "@/constants/storage";
import { useUpdaterPendingStore } from "@/hooks/updater/updater-pending-store";
import { releaseNotesToastAction } from "@/hooks/updater/updater-toasts";
import i18n from "@/lib/i18n";
import { hasTauriRuntime } from "@/lib/window/window-chrome";
import { parseLaunchVersion } from "@/schemas/stable-version";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { version as appVersion } from "../../../package.json";

function isUpgrade(current: string, previous: string): boolean {
  const prior = previous.split("+")[0].split(".");
  for (const [index, part] of current.split("+")[0].split(".").entries()) {
    const difference = BigInt(part) - BigInt(prior[index]);
    if (difference !== 0n) return difference > 0n;
  }
  return false;
}

export function recordLaunch(version: string): boolean {
  if (typeof window === "undefined" || !parseLaunchVersion(version)) return false;
  try {
    const key = STORAGE_KEYS.highestLaunchedVersion;
    const previous = parseLaunchVersion(window.localStorage.getItem(key));
    if (previous && !isUpgrade(version, previous)) return false;
    window.localStorage.setItem(key, version);
    return previous !== null;
  } catch {
    return false;
  }
}

export function useUpgradeNotice(): void {
  const ready = usePreferencesStore((state) => state.loaded);
  const blocked = useUiStore((s) =>
    Boolean(
      s.toastMessage ||
        s.settingsOpen ||
        s.confirmDialog.open ||
        s.commandPaletteOpen ||
        s.shortcutsHelpOpen ||
        s.isAddFeedDialogOpen ||
        s.browserUrl,
    ),
  );
  const pending = useUpdaterPendingStore((s) => s.pending.status !== "idle");
  const due = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (!ready || !hasTauriRuntime()) return;
    due.current ??= recordLaunch(appVersion);
    if (!due.current || blocked || pending) return;
    const notify = () => {
      const { showToast, toastMessage } = useUiStore.getState();
      if (document.hidden || toastMessage || !due.current) return;
      due.current = false;
      showToast({
        variant: "update",
        message: i18n.t("updater.updated_to", { version: appVersion }),
        linkAction: releaseNotesToastAction(appVersion),
      });
    };
    notify();
    if (!due.current) return;
    document.addEventListener("visibilitychange", notify);
    return () => document.removeEventListener("visibilitychange", notify);
  }, [ready, blocked, pending]);
}
