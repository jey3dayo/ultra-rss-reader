import {
  closeBrowserWebviewBeforeReaderMode,
  hasPendingBrowserWebviewClose,
} from "@/lib/browser/close-browser-webview-before-reader-mode";
import { flushPendingBrowserCloseAction } from "@/lib/browser-close-action-buffer";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

export async function openReaderDialog(open: () => void): Promise<void> {
  const initial = useUiStore.getState();
  if (initial.browserCloseInFlight || (!initial.browserUrl && hasPendingBrowserWebviewClose())) {
    initial.showToast({ message: i18n.t("reader:dialog_preview_close_in_progress"), severity: "warning" });
    return;
  }
  if (!initial.browserUrl) {
    open();
    return;
  }

  let selectionChanged = false;
  const unsubscribe = useUiStore.subscribe((state) => {
    selectionChanged ||=
      state.selectedAccountId !== initial.selectedAccountId ||
      state.selection !== initial.selection ||
      state.selectedArticleId !== initial.selectedArticleId ||
      state.pendingBrowserCloseActionQueue.length > 0;
  });
  initial.setBrowserCloseInFlight(true);
  try {
    const result = await closeBrowserWebviewBeforeReaderMode(initial.browserRequestId);
    const current = useUiStore.getState();
    if (current.browserRequestId !== initial.browserRequestId) return;

    if (result !== "failed" && current.browserUrl) {
      const pendingActions = [...current.pendingBrowserCloseActionQueue];
      current.closeBrowser();
      if (pendingActions.length > 0) flushPendingBrowserCloseAction(pendingActions);
    }
    if (selectionChanged) return;
    if (result !== "closed") {
      initial.showToast({ message: i18n.t("reader:dialog_preview_close_failed"), severity: "error" });
      return;
    }
    open();
  } finally {
    unsubscribe();
    const current = useUiStore.getState();
    if (current.browserRequestId === initial.browserRequestId && current.browserCloseInFlight) {
      current.setBrowserCloseInFlight(false);
    }
  }
}
