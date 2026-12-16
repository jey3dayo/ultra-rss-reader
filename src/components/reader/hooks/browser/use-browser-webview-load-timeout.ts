import {
  isActiveBrowserPreviewRequest,
  useBrowserUrlEffect,
} from "@/components/reader/hooks/browser/use-browser-url-effect";
import {
  clearBrowserWebviewLoadTimeout,
  scheduleBrowserWebviewLoadTimeout,
} from "@/lib/browser/browser-webview-load-timeout";
import { useUiStore } from "@/stores/ui-store";

type UseBrowserWebviewLoadTimeoutParams = {
  browserUrl: string | null;
  isLoading: boolean;
  isStillLoading: () => boolean;
  onLoadTimeout: () => void;
};

export function useBrowserWebviewLoadTimeout({
  browserUrl,
  isLoading,
  isStillLoading,
  onLoadTimeout,
}: UseBrowserWebviewLoadTimeoutParams) {
  const browserRequestId = useUiStore((state) => state.browserRequestId);
  // Keep this separate from the similar lifecycle hooks: it owns only the
  // requested-URL timeout window and stale-loading guard.
  useBrowserUrlEffect(
    browserUrl,
    ({ browserUrl: activeBrowserUrl }) => {
      if (!isLoading) {
        return undefined;
      }

      const timeoutId = scheduleBrowserWebviewLoadTimeout(() => {
        if (!isActiveBrowserPreviewRequest({ url: activeBrowserUrl, id: browserRequestId }) || !isStillLoading()) {
          return;
        }

        onLoadTimeout();
      });

      return () => {
        clearBrowserWebviewLoadTimeout(timeoutId);
      };
    },
    [browserRequestId, isLoading, isStillLoading, onLoadTimeout],
  );
}
