import { closeBrowserWebviewBeforeReaderMode } from "@/lib/browser/close-browser-webview-before-reader-mode";
import i18n from "@/lib/i18n";
import { useUiStore } from "@/stores/ui-store";

export async function openFeedEditor(open: () => void): Promise<void> {
  const initial = useUiStore.getState();
  if (initial.browserCloseInFlight) return;
  if (!initial.browserUrl) {
    open();
    return;
  }

  let cancelled = false;
  const unsubscribe = useUiStore.subscribe((state) => {
    if (
      state.selectedAccountId !== initial.selectedAccountId ||
      state.selection !== initial.selection ||
      state.selectedArticleId !== initial.selectedArticleId ||
      state.browserRequestId !== initial.browserRequestId ||
      state.pendingBrowserCloseActionQueue.length > 0
    ) {
      cancelled = true;
    }
  });
  initial.setBrowserCloseInFlight(true);
  try {
    const closed = await closeBrowserWebviewBeforeReaderMode();
    if (cancelled) return;
    if (!closed) {
      initial.showToast({ message: i18n.t("reader:feed_edit_preview_close_failed"), severity: "error" });
      return;
    }
    if (useUiStore.getState().browserUrl) initial.closeBrowser();
    open();
  } finally {
    unsubscribe();
    const current = useUiStore.getState();
    if (current.browserRequestId === initial.browserRequestId && current.browserCloseInFlight) {
      current.setBrowserCloseInFlight(false);
    }
  }
}
