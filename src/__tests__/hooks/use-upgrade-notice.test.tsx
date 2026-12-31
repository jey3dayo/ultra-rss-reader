import { act, renderHook } from "@testing-library/react";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { StrictMode } from "react";
import { expect, it } from "vite-plus/test";
import { STORAGE_KEYS } from "@/constants/storage";
import { useUpgradeNotice } from "@/hooks/updater/use-upgrade-notice";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useReleaseNotesStore } from "@/stores/release-notes-store";
import { useUiStore } from "@/stores/ui-store";
import { version as appVersion } from "../../../package.json";

it("waits for the toast slot, does not fetch until clicked and does not replay on remount", () => {
  let fetched = 0;
  setupTauriMocks((cmd) => {
    if (cmd === "get_release_notes") {
      fetched++;
      return { body: "- Notes" };
    }
    return null;
  });
  window.localStorage.setItem(STORAGE_KEYS.highestLaunchedVersion, "0.0.1");
  usePreferencesStore.setState({ loaded: true });
  useUiStore.getState().showToast({ message: "Busy", persistent: true });
  const view = renderHook(useUpgradeNotice, { wrapper: StrictMode });
  expect(useUiStore.getState().toastMessage?.message).toBe("Busy");
  act(useUiStore.getState().clearToast);
  const toast = useUiStore.getState().toastMessage;
  expect(toast?.message).toBe(`Updated to v${appVersion}`);
  expect(useReleaseNotesStore.getState().open).toBe(false);
  expect(fetched).toBe(0);
  act(() => {
    toast?.linkAction?.onClick();
  });
  expect(useReleaseNotesStore.getState().request?.version).toBe(appVersion);
  act(useUiStore.getState().clearToast);
  view.unmount();
  renderHook(useUpgradeNotice, { wrapper: StrictMode });
  expect(useUiStore.getState().toastMessage).toBeNull();
});
