import { Result } from "@praha/byethrow";
import { closeBrowserWebview } from "@/api/tauri-commands";
import { enqueueBrowserWebviewOperation } from "@/lib/browser/browser-webview-operation-queue";
import { useUiStore } from "@/stores/ui-store";

const BROWSER_WEBVIEW_CLOSE_TIMEOUT_MS = 2_000;

type BrowserWebviewCloseResult = "closed" | "failed" | "timeout";

let pendingNativeCloses = 0;

export function hasPendingBrowserWebviewClose(): boolean {
  return pendingNativeCloses > 0;
}

export function closeBrowserWebviewForReaderRequest(requestId: number) {
  pendingNativeCloses += 1;
  const result = enqueueBrowserWebviewOperation(() =>
    useUiStore.getState().browserRequestId === requestId
      ? closeBrowserWebview(false)
      : Promise.resolve(Result.succeed(null)),
  );
  const release = () => {
    pendingNativeCloses -= 1;
  };
  void result.then(release, release);
  return result;
}

export async function closeBrowserWebviewBeforeReaderMode(
  requestId = useUiStore.getState().browserRequestId,
): Promise<BrowserWebviewCloseResult> {
  let timeoutId: number | null = null;
  const closeCommand = closeBrowserWebviewForReaderRequest(requestId)
    .then((result) => {
      Result.pipe(
        result,
        Result.inspectError((error) => {
          console.error("Failed to close embedded browser webview before returning to reader mode:", error);
        }),
      );
      return Result.isSuccess(result) ? ("closed" as const) : ("failed" as const);
    })
    .catch((error: unknown) => {
      console.error("Embedded browser webview close command rejected before returning to reader mode:", error);
      return "failed" as const;
    });

  const timeout = new Promise<"timeout">((resolve) => {
    try {
      timeoutId = window.setTimeout(() => resolve("timeout"), BROWSER_WEBVIEW_CLOSE_TIMEOUT_MS);
    } catch (error) {
      console.warn("Failed to schedule embedded browser webview close timeout.", error);
      resolve("timeout");
    }
  });

  const result = await Promise.race([closeCommand, timeout]);
  if (timeoutId !== null) {
    try {
      window.clearTimeout(timeoutId);
    } catch (error) {
      console.warn("Failed to clear embedded browser webview close timeout.", error);
    }
  }
  if (result === "timeout") {
    console.warn("Timed out closing embedded browser webview before returning to reader mode.");
  }
  return result;
}
