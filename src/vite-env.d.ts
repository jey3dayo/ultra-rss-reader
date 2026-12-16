/// <reference types="vite/client" />

declare const __URR_MICROSOFT_STORE_BUILD__: boolean;

interface ImportMetaEnv {
  readonly VITE_DEV_INTENT?: string;
  readonly VITE_ULTRA_RSS_DEV_INTENT?: string;
  readonly VITE_DEV_WEB_URL?: string;
  readonly VITE_ULTRA_RSS_DEV_WEB_URL?: string;
  readonly VITE_DEV_WINDOW_WIDTH?: string;
  readonly VITE_DEV_WINDOW_HEIGHT?: string;
  readonly VITE_SENTRY_DSN?: string;
}

interface Window {
  __TAURI_INTERNALS__?: unknown;
  __DEV_BROWSER_MOCKS__?: boolean;
  __ULTRA_RSS_BROWSER_MOCKS__?: boolean;
}
