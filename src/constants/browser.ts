export const SUPPORT_PAGE_URLS = {
  en: "https://ultra-rss.jey3dayo.net/support/",
  ja: "https://ultra-rss.jey3dayo.net/ja/support/",
} as const;

export const RELEASE_NOTES_URL = "https://github.com/jey3dayo/ultra-rss-reader/releases";

export const BROWSER_WINDOW_EVENTS = {
  stateChanged: "browser-webview-state-changed",
  closed: "browser-webview-closed",
  fallback: "browser-webview-fallback",
  diagnostics: "browser-webview-diagnostics",
} as const;
export type BrowserWindowEventName = (typeof BROWSER_WINDOW_EVENTS)[keyof typeof BROWSER_WINDOW_EVENTS];

const BROWSER_SURFACE_ISSUE_KINDS = ["failed", "unsupported", "runtime_unavailable"] as const;
export type BrowserSurfaceIssueKind = (typeof BROWSER_SURFACE_ISSUE_KINDS)[number];

export const BROWSER_WINDOW_LOAD_TIMEOUT_MS = 10_000;
export const BROWSER_LOADING_PROGRESS_DELAY_MS = 150;
export const BROWSER_WEBVIEW_DEFAULT_SCALE_FACTOR = 1;
export const BROWSER_GEOMETRY_PERCENT_FRACTION_DIGITS = 1;
export const BROWSER_GEOMETRY_SCALE_FACTOR_FRACTION_DIGITS = 2;
