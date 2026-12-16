import type { BrowserSurfaceIssueKind } from "@/constants/browser";

export type BrowserSurfaceIssue = {
  kind: BrowserSurfaceIssueKind;
  title: string;
  description: string;
  detail?: string | null;
  canRetry?: boolean;
};

type BrowserSurfaceIssueLabels = {
  failed: string;
  failedHint: string;
  blocked: string;
  blockedHint: string;
  browserMode: string;
  browserModeHint: string;
};

export type ResolveRuntimeUnavailableSurfaceIssueParams = {
  runtimeUnavailable: boolean;
  isLoading: boolean;
  labels: Pick<BrowserSurfaceIssueLabels, "browserMode" | "browserModeHint">;
};

export function createBrowserSurfaceFailure(
  errorMessage: string,
  labels: Pick<BrowserSurfaceIssueLabels, "failed" | "failedHint">,
): BrowserSurfaceIssue {
  return {
    kind: "failed",
    title: labels.failed,
    description: labels.failedHint,
    detail: errorMessage,
    canRetry: true,
  };
}

export function createBrowserSurfaceFallback(
  errorMessage: string | null,
  labels: Pick<BrowserSurfaceIssueLabels, "failed" | "failedHint" | "blocked" | "blockedHint">,
): BrowserSurfaceIssue {
  if (errorMessage !== null) {
    return createBrowserSurfaceFailure(errorMessage, labels);
  }

  return {
    kind: "unsupported",
    title: labels.blocked,
    description: labels.blockedHint,
    detail: null,
    canRetry: false,
  };
}

export function resolveRuntimeUnavailableSurfaceIssue({
  runtimeUnavailable,
  isLoading,
  labels,
}: ResolveRuntimeUnavailableSurfaceIssueParams): BrowserSurfaceIssue | null {
  if (!runtimeUnavailable || isLoading) {
    return null;
  }

  return {
    kind: "runtime_unavailable",
    title: labels.browserMode,
    description: labels.browserModeHint,
    detail: null,
    canRetry: false,
  };
}
