import { Result } from "@praha/byethrow";
import { closeBrowserWebview } from "@/api/tauri-commands";
import { enqueueBrowserWebviewOperation } from "@/lib/browser/browser-webview-operation-queue";
import { classifyBrowserWebviewCloseFailure } from "@/lib/browser/browser-webview-state";

type BrowserWebviewDevCleanupRegistration = {
  registered: boolean;
};

const cleanupRegistration = globalThis as typeof globalThis & {
  __ultraBrowserWebviewDevCleanup?: BrowserWebviewDevCleanupRegistration;
};

function logDevCleanupFailure(error: unknown) {
  if (classifyBrowserWebviewCloseFailure(error) === "already-closed") {
    console.info("Embedded browser webview was already closed during dev cleanup:", error);
    return;
  }

  console.error("Failed to close embedded browser webview during dev cleanup:", error);
}

function closeBrowserWebviewForDevCleanup() {
  void enqueueBrowserWebviewOperation(() => closeBrowserWebview(false))
    .then((result) => {
      Result.pipe(
        result,
        Result.inspectError((error) => {
          logDevCleanupFailure(error);
        }),
      );
    })
    .catch((error: unknown) => {
      logDevCleanupFailure(error);
    });
}

export function registerBrowserWebviewDevCleanup() {
  if (!import.meta.hot) {
    return;
  }

  if (!cleanupRegistration.__ultraBrowserWebviewDevCleanup) {
    cleanupRegistration.__ultraBrowserWebviewDevCleanup = { registered: false };
  }
  const registration = cleanupRegistration.__ultraBrowserWebviewDevCleanup;
  if (registration.registered) {
    return;
  }
  registration.registered = true;

  const handlePageHide = () => {
    closeBrowserWebviewForDevCleanup();
  };
  const handleHotUpdate = () => {
    closeBrowserWebviewForDevCleanup();
  };

  window.addEventListener("pagehide", handlePageHide);
  import.meta.hot.on("vite:beforeUpdate", handleHotUpdate);
  import.meta.hot.on("vite:beforeFullReload", handleHotUpdate);
  import.meta.hot.dispose(() => {
    window.removeEventListener("pagehide", handlePageHide);
    closeBrowserWebviewForDevCleanup();
    registration.registered = false;
  });
}
