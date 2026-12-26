import { Result } from "@praha/byethrow";
import i18n from "i18next";
import { create } from "zustand";
import { getPreferences, setPreference } from "@/api/tauri-commands";
import { getThemeTransitionDurationMs } from "@/lib/dom/theme-transition-duration";
import { subscribeMatchMediaChange } from "@/lib/runtime/match-media-listener";
import {
  applyFontSize,
  applyFontStyle,
  getDocumentRoot,
  getMediaQueryList,
  getPrefersReducedMotion,
  getSystemPrefersDark,
  logPreferenceRuntimeFailure,
  mirrorThemePreference,
  objectHasOwnProperty,
  preferenceStorageFailureMessages,
  readMirroredThemePreference,
  updateResolvedTheme,
} from "@/lib/settings/preferences-appearance-dom";
import { resolveUiLanguage } from "@/lib/ui/ui-language";
import {
  type AfterReadingPreference,
  getLikelyPreferenceKeyTypo,
  isRetiredBackendPassthroughPreferenceKey,
  normalizePreferenceRecord,
  normalizePreferenceValue,
  type PreferenceRecord,
  parseLanguagePreference,
  preferenceDefaults,
  resolvePreferenceValue,
  type SortSubscriptions,
  type Theme,
} from "@/schemas/preference-values";
import type { PreferencesActions, PreferencesState } from "@/stores/preferences-store.types";
import { useUiStore } from "@/stores/ui-store";

const THEME_VIEW_TRANSITION_CLASS = "vertical-wipe-transition";
const THEME_FALLBACK_TRANSITION_CLASS = "theme-transitioning";

export type { AfterReadingPreference, SortSubscriptions, Theme };
export { preferenceDefaults, resolvePreferenceValue };

let systemThemeCleanup: (() => void) | null = null;
let themeTransitionId = 0;
let activeThemeViewTransition: ViewTransition | null = null;
let themeFallbackCleanupTimeout: number | null = null;
let preferencesLoadPromise: Promise<void> | null = null;
let preferencesMutationGeneration = 0;
let languageApplyRequestId = 0;
const preferencePersistRequestCounters = new Map<string, number>();
const preferencePersistRequestIds = new Map<string, number>();
const preferenceMutationGenerations = new Map<string, number>();

function warnUnknownPreferenceTypo(key: string, candidate: string): void {
  console.warn(
    `Unknown preference key "${key}" looks similar to "${candidate}". Preserving backend passthrough value.`,
  );
}

function warnRetiredPreferenceKey(key: string): void {
  console.warn(`Retired preference key "${key}" was preserved as backend passthrough.`);
}

function warnUnknownPreferenceKeys(prefs: Record<string, string>): void {
  if (!import.meta.env.DEV) {
    return;
  }

  for (const key of Object.keys(prefs)) {
    if (isRetiredBackendPassthroughPreferenceKey(key)) {
      warnRetiredPreferenceKey(key);
      continue;
    }

    const likelyTypo = getLikelyPreferenceKeyTypo(key);
    if (likelyTypo !== null) {
      warnUnknownPreferenceTypo(key, likelyTypo);
    }
  }
}

export function resetPreferencesStoreRuntimeForTests(): void {
  systemThemeCleanup?.();
  systemThemeCleanup = null;
  clearThemeFallbackCleanupTimeout();
  themeTransitionId += 1;
  skipActiveThemeViewTransition();
  const root = getDocumentRoot();
  root?.classList.remove(THEME_VIEW_TRANSITION_CLASS, THEME_FALLBACK_TRANSITION_CLASS);
  preferencesLoadPromise = null;
  preferencesMutationGeneration = 0;
  languageApplyRequestId = 0;
  preferencePersistRequestCounters.clear();
  preferencePersistRequestIds.clear();
  preferenceMutationGenerations.clear();
  preferenceStorageFailureMessages.clear();
  usePreferencesStore.setState({ failedPreferenceSaveKeys: [] });
}

function resolveErrorMessage(error: unknown): string {
  try {
    if (error instanceof Error) {
      return error.message;
    }
    if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
      return error.message;
    }
    return String(error);
  } catch {
    return i18n.t("errors.unknown");
  }
}

function notifyPreferencePersistFailure(key: string, error: unknown): void {
  const message = resolveErrorMessage(error);
  console.error(`Failed to persist preference ${key}:`, error);
  useUiStore.getState().showToast(i18n.t("failed_to_save_setting", { message }));
}

function clearThemeFallbackCleanupTimeout(): void {
  if (themeFallbackCleanupTimeout === null) {
    return;
  }

  const timeoutId = themeFallbackCleanupTimeout;
  themeFallbackCleanupTimeout = null;
  if (typeof window !== "undefined") {
    window.clearTimeout(timeoutId);
  }
}

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

function observeThemeViewTransitionReady(transition: ViewTransition): void {
  try {
    void transition.ready.then(
      () => undefined,
      (error: unknown) => {
        if (!isAbortError(error)) {
          logPreferenceRuntimeFailure("Failed to wait for theme view transition readiness:", error);
        }
      },
    );
  } catch (error) {
    logPreferenceRuntimeFailure("Failed to observe theme view transition readiness:", error);
  }
}

function skipActiveThemeViewTransition(): void {
  const transition = activeThemeViewTransition;
  activeThemeViewTransition = null;
  if (transition === null) {
    return;
  }

  try {
    transition.skipTransition();
  } catch (error) {
    logPreferenceRuntimeFailure("Failed to cancel theme view transition:", error);
  }
}

function prepareThemeTransition(root: HTMLElement): number {
  clearThemeFallbackCleanupTimeout();
  const transitionId = themeTransitionId + 1;
  themeTransitionId = transitionId;
  root.classList.remove(THEME_VIEW_TRANSITION_CLASS, THEME_FALLBACK_TRANSITION_CLASS);
  skipActiveThemeViewTransition();
  return transitionId;
}

function applyImmediateTheme(root: HTMLElement, resolvedTheme: "light" | "dark"): void {
  prepareThemeTransition(root);
  updateResolvedTheme(root, resolvedTheme);
}

function applyFallbackTheme(root: HTMLElement, resolvedTheme: "light" | "dark"): void {
  const transitionId = prepareThemeTransition(root);
  root.classList.add(THEME_FALLBACK_TRANSITION_CLASS);
  updateResolvedTheme(root, resolvedTheme);
  themeFallbackCleanupTimeout = window.setTimeout(() => {
    if (transitionId !== themeTransitionId) {
      return;
    }
    themeFallbackCleanupTimeout = null;
    root.classList.remove(THEME_FALLBACK_TRANSITION_CLASS);
  }, getThemeTransitionDurationMs(root));
}

function applyResolvedTheme(root: HTMLElement, resolvedTheme: "light" | "dark", withTransition: boolean): void {
  const startViewTransition =
    typeof document === "undefined" || typeof document.startViewTransition !== "function"
      ? null
      : document.startViewTransition.bind(document);

  if (!withTransition || getPrefersReducedMotion()) {
    applyImmediateTheme(root, resolvedTheme);
    return;
  }

  if (startViewTransition === null) {
    applyFallbackTheme(root, resolvedTheme);
    return;
  }

  const transitionId = prepareThemeTransition(root);
  root.classList.add(THEME_VIEW_TRANSITION_CLASS);
  // Tauri shell boundary: theme updates mutate documentElement outside React's tree.
  // react-doctor-disable-next-line react-doctor/no-document-start-view-transition -- React 19 ViewTransition cannot wrap document root class/color-scheme sync.
  const cleanupTransitionClass = () => {
    if (transitionId === themeTransitionId) {
      root.classList.remove(THEME_VIEW_TRANSITION_CLASS);
    }
  };
  let transition: ViewTransition;
  try {
    transition = startViewTransition(() => {
      if (transitionId !== themeTransitionId) {
        return;
      }
      updateResolvedTheme(root, resolvedTheme);
    });
  } catch (error) {
    logPreferenceRuntimeFailure("Failed to start theme view transition:", error);
    applyFallbackTheme(root, resolvedTheme);
    return;
  }

  activeThemeViewTransition = transition;
  observeThemeViewTransitionReady(transition);
  const finishTransition = () => {
    if (activeThemeViewTransition === transition) {
      activeThemeViewTransition = null;
    }
    cleanupTransitionClass();
  };

  try {
    void transition.finished.then(finishTransition, finishTransition);
  } catch (error) {
    finishTransition();
    logPreferenceRuntimeFailure("Failed to observe theme view transition completion:", error);
  }
}

function applyTheme(theme: Theme, options?: { withTransition?: boolean }): void {
  // Clean up previous system theme listener
  systemThemeCleanup?.();
  systemThemeCleanup = null;

  const root = getDocumentRoot();
  if (root === null) {
    return;
  }

  const withTransition = options?.withTransition ?? true;
  if (theme === "system") {
    applyResolvedTheme(root, getSystemPrefersDark() ? "dark" : "light", withTransition);
    const mq = getMediaQueryList("(prefers-color-scheme: dark)");
    if (mq === null) {
      return;
    }

    const handler = (e: MediaQueryListEvent) => {
      applyResolvedTheme(root, e.matches ? "dark" : "light", true);
    };
    systemThemeCleanup = subscribeMatchMediaChange(mq, handler);
  } else {
    applyResolvedTheme(root, theme === "dark" ? "dark" : "light", withTransition);
  }
}

function getNavigatorLanguage(): string | undefined {
  try {
    return typeof navigator === "undefined" ? undefined : navigator.language;
  } catch (error) {
    logPreferenceRuntimeFailure("Failed to read navigator language:", error);
    return undefined;
  }
}

function hasPreferenceMutatedSinceLoad(key: string, loadGeneration: number): boolean {
  return (preferenceMutationGenerations.get(key) ?? 0) > loadGeneration;
}

function mergeLoadedPreferencesWithOptimisticState(
  loadedPrefs: PreferenceRecord,
  currentPrefs: PreferenceRecord,
  loadGeneration: number,
): PreferenceRecord {
  const mergedPrefs: PreferenceRecord = { ...loadedPrefs };

  for (const [key, value] of Object.entries(currentPrefs)) {
    if (hasPreferenceMutatedSinceLoad(key, loadGeneration)) {
      mergedPrefs[key] = value;
    }
  }

  return mergedPrefs;
}

function applyLanguage(language: ReturnType<typeof parseLanguagePreference>): void {
  const requestId = languageApplyRequestId + 1;
  languageApplyRequestId = requestId;
  const logLatestLanguageFailure = (error: unknown) => {
    if (languageApplyRequestId === requestId) {
      logPreferenceRuntimeFailure("Failed to apply UI language preference:", error);
    }
  };

  try {
    void i18n.changeLanguage(resolveUiLanguage(language, getNavigatorLanguage())).catch(logLatestLanguageFailure);
  } catch (error) {
    logLatestLanguageFailure(error);
  }
}

function getCurrentDocumentThemePreference(): Theme {
  const root = getDocumentRoot();
  return root?.classList.contains("dark") ? "dark" : "light";
}

function buildLoadFallbackPreferences(): PreferenceRecord {
  const theme = readMirroredThemePreference() ?? getCurrentDocumentThemePreference();
  return {
    ...preferenceDefaults,
    theme,
  };
}

function applyLoadFallback(prefs: PreferenceRecord): void {
  const theme = resolvePreferenceValue(prefs, "theme");
  applyTheme(theme, { withTransition: false });
  mirrorThemePreference(theme);
  applyLanguage(resolvePreferenceValue(prefs, "language"));
  applyFontStyle(resolvePreferenceValue(prefs, "font_style"));
  applyFontSize(resolvePreferenceValue(prefs, "font_size"));
}

function applyPreferenceRuntimeEffect(key: string, normalizedValue: string): void {
  if (key === "theme") {
    const theme = resolvePreferenceValue({ theme: normalizedValue }, "theme");
    try {
      applyTheme(theme, { withTransition: true });
    } catch (error) {
      logPreferenceRuntimeFailure("Failed to apply theme preference:", error);
    }
    mirrorThemePreference(theme);
    return;
  }

  if (key === "language") {
    applyLanguage(parseLanguagePreference(normalizedValue));
    return;
  }

  if (key === "font_style") {
    try {
      applyFontStyle(normalizedValue);
    } catch (error) {
      logPreferenceRuntimeFailure("Failed to apply font style preference:", error);
    }
    return;
  }

  if (key === "font_size") {
    try {
      applyFontSize(normalizedValue);
    } catch (error) {
      logPreferenceRuntimeFailure("Failed to apply font size preference:", error);
    }
  }
}

export const usePreferencesStore = create<PreferencesState & PreferencesActions>()((set, getState) => ({
  prefs: {},
  loaded: false,
  pendingPreferenceSaves: 0,
  failedPreferenceSaveKeys: [],

  loadPreferences: async () => {
    if (preferencesLoadPromise) {
      return preferencesLoadPromise;
    }

    const loadGeneration = preferencesMutationGeneration;
    preferencesLoadPromise = (async () => {
      try {
        const result = await getPreferences();
        Result.pipe(
          result,
          Result.inspect((data) => {
            warnUnknownPreferenceKeys(data);
            const normalizedData = normalizePreferenceRecord(data);
            const theme = objectHasOwnProperty.call(normalizedData, "theme")
              ? resolvePreferenceValue(normalizedData, "theme")
              : (readMirroredThemePreference() ?? resolvePreferenceValue(normalizedData, "theme"));
            const loadedPrefs = objectHasOwnProperty.call(normalizedData, "theme")
              ? normalizedData
              : { ...normalizedData, theme };
            const prefs = mergeLoadedPreferencesWithOptimisticState(loadedPrefs, getState().prefs, loadGeneration);
            set({ prefs, loaded: true });

            const resolvedTheme = resolvePreferenceValue(prefs, "theme");
            if (!hasPreferenceMutatedSinceLoad("theme", loadGeneration)) {
              applyTheme(resolvedTheme, { withTransition: false });
            }
            mirrorThemePreference(resolvedTheme);
            applyLanguage(resolvePreferenceValue(prefs, "language"));
            applyFontStyle(resolvePreferenceValue(prefs, "font_style"));
            applyFontSize(resolvePreferenceValue(prefs, "font_size"));
          }),
          Result.inspectError((e) => {
            console.error("Failed to load preferences:", e);
            if (preferencesMutationGeneration === loadGeneration) {
              const prefs = buildLoadFallbackPreferences();
              set({ prefs, loaded: true });
              applyLoadFallback(prefs);
              return;
            }
            set({ loaded: true });
          }),
        );
      } catch (e) {
        console.error("Failed to load preferences:", e);
        if (preferencesMutationGeneration === loadGeneration) {
          const prefs = buildLoadFallbackPreferences();
          set({ prefs, loaded: true });
          applyLoadFallback(prefs);
          return;
        }
        set({ loaded: true });
      }
    })().finally(() => {
      preferencesLoadPromise = null;
    });

    return preferencesLoadPromise;
  },

  setPref: (key, value) => {
    const normalizedValue = normalizePreferenceValue(key, value);
    preferencesMutationGeneration += 1;
    preferenceMutationGenerations.set(key, preferencesMutationGeneration);
    const requestId = (preferencePersistRequestCounters.get(key) ?? 0) + 1;
    preferencePersistRequestCounters.set(key, requestId);
    preferencePersistRequestIds.set(key, requestId);
    set((state) => ({
      prefs: { ...state.prefs, [key]: normalizedValue },
      pendingPreferenceSaves: state.pendingPreferenceSaves + 1,
      failedPreferenceSaveKeys: state.failedPreferenceSaveKeys.filter((failedKey) => failedKey !== key),
    }));

    applyPreferenceRuntimeEffect(key, normalizedValue);

    const clearLatestPersistRequest = () => {
      if (preferencePersistRequestIds.get(key) === requestId) {
        preferencePersistRequestIds.delete(key);
      }
      set((state) => ({
        pendingPreferenceSaves: Math.max(0, state.pendingPreferenceSaves - 1),
      }));
    };
    const notifyLatestPersistFailure = (error: unknown) => {
      if (preferencePersistRequestIds.get(key) !== requestId) {
        set((state) => ({
          pendingPreferenceSaves: Math.max(0, state.pendingPreferenceSaves - 1),
        }));
        return;
      }
      preferencePersistRequestIds.delete(key);
      set((state) => ({
        pendingPreferenceSaves: Math.max(0, state.pendingPreferenceSaves - 1),
        failedPreferenceSaveKeys: state.failedPreferenceSaveKeys.includes(key)
          ? state.failedPreferenceSaveKeys
          : [...state.failedPreferenceSaveKeys, key],
      }));
      notifyPreferencePersistFailure(key, error);
    };

    let persistPreferenceResult: ReturnType<typeof setPreference>;
    try {
      persistPreferenceResult = setPreference(key, normalizedValue);
    } catch (error) {
      notifyLatestPersistFailure(error);
      return;
    }

    // Fire and forget: only the latest persist failure is user-visible, and the
    // optimistic UI value remains the source of truth until a later load or edit.
    persistPreferenceResult.then(
      (result) =>
        Result.pipe(
          result,
          Result.inspect(clearLatestPersistRequest),
          Result.inspectError((e: { message: string }) => {
            notifyLatestPersistFailure(e);
          }),
        ),
      (error: unknown) => notifyLatestPersistFailure(error),
    );
  },

  retryFailedPreferenceSaves: () => {
    for (const key of getState().failedPreferenceSaveKeys) {
      const value = getState().prefs[key];
      if (value !== undefined) {
        getState().setPref(key, value);
      }
    }
  },

  theme: () => resolvePreferenceValue(getState().prefs, "theme"),
  sortUnread: () => resolvePreferenceValue(getState().prefs, "reading_sort"),
  groupBy: () => resolvePreferenceValue(getState().prefs, "group_by"),
}));
