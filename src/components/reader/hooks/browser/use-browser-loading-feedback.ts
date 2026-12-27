import { useEffect, useRef, useState } from "react";
import { BROWSER_LOADING_PROGRESS_DELAY_MS } from "@/constants/browser";

type UseBrowserLoadingFeedbackParams = {
  browserUrl: string | null;
  browserRequestId: number;
  isLoading: boolean;
  hasDisplayedPage: boolean;
};

export function useBrowserLoadingFeedback({
  browserUrl,
  browserRequestId,
  isLoading,
  hasDisplayedPage,
}: UseBrowserLoadingFeedbackParams): boolean {
  const [showProgress, setShowProgress] = useState(false);
  const visibleRef = useRef(false);
  const pendingRequestKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const requestKey = browserUrl ? `${browserRequestId}:${browserUrl}` : null;
    const shouldTrack = requestKey !== null && isLoading && hasDisplayedPage;
    let timeoutId: number | null = null;

    if (!shouldTrack || requestKey === null) {
      pendingRequestKeyRef.current = null;
      if (visibleRef.current) {
        visibleRef.current = false;
        setShowProgress(false);
      }
    } else if (visibleRef.current) {
      pendingRequestKeyRef.current = null;
    } else {
      pendingRequestKeyRef.current = requestKey;
      timeoutId = window.setTimeout(() => {
        if (pendingRequestKeyRef.current !== requestKey) {
          return;
        }
        pendingRequestKeyRef.current = null;
        visibleRef.current = true;
        setShowProgress(true);
      }, BROWSER_LOADING_PROGRESS_DELAY_MS);
    }

    return () => {
      if (pendingRequestKeyRef.current === requestKey) {
        pendingRequestKeyRef.current = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [browserRequestId, browserUrl, hasDisplayedPage, isLoading]);

  return showProgress;
}
