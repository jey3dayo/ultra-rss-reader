import { Result } from "@praha/byethrow";
import "@testing-library/jest-dom/vitest";
import i18n from "i18next";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vite-plus/test";
import { getPreferences, setPreference } from "@/api/tauri-commands";
import { STORAGE_KEYS } from "@/constants/storage";
import { getLikelyPreferenceKeyTypo, type PreferenceWritableKey, resolvePreferenceValue } from "@/schemas/preferences";
import type { PreferencesActions } from "@/stores/preferences-store.types";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@/api/tauri-commands", () => ({
  getPreferences: vi.fn(),
  setPreference: vi.fn(async () => Result.succeed(null)),
}));

import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred as createTestDeferred } from "@tests/helpers/deferred";
import "@tests/helpers/i18n-setup";
import { resetPreferencesStoreRuntimeForTests, usePreferencesStore } from "../../stores/preferences-store";

setupBrowserTestDom();

function createRejectableDeferred() {
  return createTestDeferred<void>();
}

function createResultDeferred<T>() {
  return createTestDeferred<T>();
}

function createUncaughtDeferred() {
  let resolvePromise: (() => void) | undefined;
  let rejectPromise: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  return {
    promise,
    resolve: () => resolvePromise?.(),
    reject: (reason: unknown) => rejectPromise?.(reason),
  };
}

function createViewTransition(finished: Promise<void>, ready: Promise<void> = Promise.resolve()): ViewTransition {
  return {
    finished,
    ready,
    types: new Set<string>(),
    updateCallbackDone: Promise.resolve(),
    skipTransition: vi.fn(),
  };
}

function mockReducedMotion(matches: boolean): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn<typeof window.matchMedia>((query) => {
      return {
        matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      };
    }),
  });
}

function mockSystemThemeMedia(initialMatches: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const mediaQuery = {
    matches: initialMatches,
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn((event: string, listener: EventListenerOrEventListenerObject) => {
      if (event === "change" && typeof listener === "function") {
        listeners.add(listener as (event: MediaQueryListEvent) => void);
      }
    }),
    removeEventListener: vi.fn((event: string, listener: EventListenerOrEventListenerObject) => {
      if (event === "change" && typeof listener === "function") {
        listeners.delete(listener as (event: MediaQueryListEvent) => void);
      }
    }),
    dispatchEvent: vi.fn(() => false),
  };

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn<typeof window.matchMedia>((query) => {
      if (query === "(prefers-color-scheme: dark)") {
        return mediaQuery;
      }

      return {
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      };
    }),
  });

  return {
    listeners,
    addEventListener: mediaQuery.addEventListener,
    removeEventListener: mediaQuery.removeEventListener,
    dispatchChange: (matches: boolean) => {
      mediaQuery.matches = matches;
      for (const listener of listeners) {
        listener({ matches } as MediaQueryListEvent);
      }
    },
  };
}

function mockSystemThemeMediaWithLegacyListener(initialMatches: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const mediaQuery = {
    matches: initialMatches,
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    }),
    removeListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    }),
    dispatchEvent: vi.fn(() => false),
  };

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn<typeof window.matchMedia>((query) => {
      if (query === "(prefers-color-scheme: dark)") {
        return mediaQuery as unknown as MediaQueryList;
      }

      return {
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      };
    }),
  });

  return {
    listeners,
    addListener: mediaQuery.addListener,
    removeListener: mediaQuery.removeListener,
    dispatchChange: (matches: boolean) => {
      mediaQuery.matches = matches;
      for (const listener of listeners) {
        listener({ matches } as MediaQueryListEvent);
      }
    },
  };
}

describe("usePreferencesStore preferences", () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    resetPreferencesStoreRuntimeForTests();
    vi.mocked(setPreference).mockResolvedValue(Result.succeed(null));
    usePreferencesStore.setState({
      prefs: {},
      loaded: false,
      pendingPreferenceSaves: 0,
      failedPreferenceSaveKeys: [],
    });
    useUiStore.setState({ toastMessage: null });
    document.documentElement.classList.remove("dark", "theme-transitioning", "vertical-wipe-transition");
    document.documentElement.style.colorScheme = "";
    document.documentElement.style.setProperty("--motion-duration-theme", "180ms");
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: undefined,
    });
    mockReducedMotion(false);
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetPreferencesStoreRuntimeForTests();
    document.documentElement.classList.remove("dark", "theme-transitioning", "vertical-wipe-transition");
    document.documentElement.style.colorScheme = "";
    document.documentElement.style.removeProperty("--motion-duration-theme");
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: undefined,
    });
    window.localStorage.clear();
  });

  it("falls back to the default theme when the persisted value is invalid", () => {
    usePreferencesStore.setState({
      prefs: { theme: "midnight" },
      loaded: true,
    });

    expect(resolvePreferenceValue(usePreferencesStore.getState().prefs, "theme")).toBe("light");
    expect(usePreferencesStore.getState().theme()).toBe("light");
  });

  it("keeps setPref keys within the writable preference boundary", () => {
    expectTypeOf<PreferencesActions["setPref"]>().parameter(0).toExtend<PreferenceWritableKey>();
    expectTypeOf<PreferencesActions["setPref"]>().parameter(0).not.toEqualTypeOf<string>();

    const assertWritableKeys = (setPref: PreferencesActions["setPref"]) => {
      setPref("reader_mode_default", "true");
      setPref("web_preview_mode_default", "false");
      setPref("selected_account_id", "account-1");

      // @ts-expect-error Unknown preference keys must not cross the store action boundary.
      setPref("unknown_preference_key", "value");
    };
    expectTypeOf(assertWritableKeys).returns.toEqualTypeOf<void>();
  });

  it("keeps manual theme switches as Tauri document-root view transitions when supported", async () => {
    const transitionDone = createTestDeferred<void>();
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      callback();
      return createViewTransition(transitionDone.promise);
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    usePreferencesStore.getState().setPref("theme", "dark");

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).not.toHaveClass("theme-transitioning");

    transitionDone.resolve();
    await transitionDone.promise;
    await Promise.resolve();

    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
  });

  it("falls back to a 180ms paint transition when view transitions are unsupported", () => {
    vi.useFakeTimers();

    usePreferencesStore.getState().setPref("theme", "dark");

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("theme-transitioning");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");

    vi.advanceTimersByTime(179);
    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(1);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");

    usePreferencesStore.getState().setPref("theme", "light");

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).toHaveClass("theme-transitioning");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");

    vi.advanceTimersByTime(180);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("waits for the CSS theme duration token before removing the fallback transition class", () => {
    vi.useFakeTimers();
    document.documentElement.style.setProperty("--motion-duration-theme", "420ms");

    usePreferencesStore.getState().setPref("theme", "dark");

    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(419);
    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(1);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
  });

  it("falls back to a paint transition and cleans up when starting a view transition throws", () => {
    vi.useFakeTimers();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const startViewTransition = vi.fn(() => {
      throw new Error("view transition unavailable");
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    try {
      expect(() => usePreferencesStore.getState().setPref("theme", "dark")).not.toThrow();

      expect(startViewTransition).toHaveBeenCalledTimes(1);
      expect(document.documentElement).toHaveClass("dark");
      expect(document.documentElement).toHaveClass("theme-transitioning");
      expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
      expect(consoleError).toHaveBeenCalledWith("Failed to start theme view transition:", expect.any(Error));

      vi.advanceTimersByTime(180);
      expect(document.documentElement).not.toHaveClass("theme-transitioning");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("keeps the last selected theme and resets the fallback timer on rapid toggles", () => {
    vi.useFakeTimers();

    usePreferencesStore.getState().setPref("theme", "dark");
    vi.advanceTimersByTime(100);
    usePreferencesStore.getState().setPref("theme", "light");

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(179);
    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(1);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");

    usePreferencesStore.getState().setPref("theme", "dark");
    usePreferencesStore.getState().setPref("theme", "light");
    usePreferencesStore.getState().setPref("theme", "dark");

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(180);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
  });

  it("cleans up a pending view transition when a later fallback theme change occurs", async () => {
    vi.useFakeTimers();
    const transitionDone = createTestDeferred<void>();
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      callback();
      return createViewTransition(transitionDone.promise);
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    usePreferencesStore.getState().setPref("theme", "dark");
    expect(document.documentElement).toHaveClass("vertical-wipe-transition");

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: undefined,
    });
    usePreferencesStore.getState().setPref("theme", "light");

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).toHaveClass("theme-transitioning");

    transitionDone.resolve();
    await transitionDone.promise;
    await Promise.resolve();

    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(180);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
  });

  it("ignores a delayed view transition update when a later reduced-motion theme change supersedes it", () => {
    let delayedCallback: ViewTransitionUpdateCallback | undefined;
    const transition = createViewTransition(createTestDeferred<void>().promise);
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      delayedCallback = callback;
      return transition;
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    usePreferencesStore.getState().setPref("theme", "dark");
    expect(document.documentElement).toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).not.toHaveClass("dark");

    mockReducedMotion(true);
    usePreferencesStore.getState().setPref("theme", "light");

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(transition.skipTransition).toHaveBeenCalledTimes(1);

    delayedCallback?.();

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
  });

  it("ignores a delayed view transition update when a later fallback paint transition supersedes it", async () => {
    vi.useFakeTimers();
    const transitionDone = createTestDeferred<void>();
    let delayedCallback: ViewTransitionUpdateCallback | undefined;
    const transition = createViewTransition(transitionDone.promise);
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      delayedCallback = callback;
      return transition;
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    usePreferencesStore.getState().setPref("theme", "dark");
    expect(document.documentElement).toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).not.toHaveClass("dark");

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: undefined,
    });
    usePreferencesStore.getState().setPref("theme", "light");

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).toHaveClass("theme-transitioning");
    expect(transition.skipTransition).toHaveBeenCalledTimes(1);

    delayedCallback?.();

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).toHaveClass("theme-transitioning");

    transitionDone.resolve();
    await transitionDone.promise;
    await Promise.resolve();

    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(180);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
  });

  it("handles an AbortError from ready when a later theme choice skips a view transition before ready", async () => {
    const ready = createUncaughtDeferred();
    const finished = createTestDeferred<void>();
    const transition = createViewTransition(finished.promise, ready.promise);
    const abortError = new DOMException("Transition was skipped", "AbortError");
    transition.skipTransition = vi.fn(() => {
      ready.reject(abortError);
    });
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      callback();
      return transition;
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandledRejection);

    try {
      usePreferencesStore.getState().setPref("theme", "dark");
      expect(document.documentElement).toHaveClass("dark");
      expect(document.documentElement).toHaveClass("vertical-wipe-transition");
      expect(document.documentElement).not.toHaveClass("theme-transitioning");

      mockReducedMotion(true);
      usePreferencesStore.getState().setPref("theme", "light");

      expect(transition.skipTransition).toHaveBeenCalledTimes(1);
      expect(document.documentElement).not.toHaveClass("dark");
      expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
      expect(document.documentElement).not.toHaveClass("theme-transitioning");
      expect(document.documentElement.style.colorScheme).toBe("light");

      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(unhandledRejections).toEqual([]);

      finished.resolve();
      await finished.promise;
      await Promise.resolve();

      expect(document.documentElement).not.toHaveClass("dark");
      expect(document.documentElement.style.colorScheme).toBe("light");
      expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
      expect(document.documentElement).not.toHaveClass("theme-transitioning");
    } finally {
      process.off("unhandledRejection", onUnhandledRejection);
    }
  });

  it("logs unexpected ready failures instead of hiding non-AbortError rejections", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ready = createUncaughtDeferred();
    const finished = createTestDeferred<void>();
    const transition = createViewTransition(finished.promise, ready.promise);
    const readyError = new Error("ready failed");
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      callback();
      return transition;
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    try {
      usePreferencesStore.getState().setPref("theme", "dark");

      ready.reject(readyError);
      await ready.promise.catch(() => undefined);
      await Promise.resolve();

      expect(consoleError).toHaveBeenCalledWith("Failed to wait for theme view transition readiness:", readyError);
      expect(document.documentElement).toHaveClass("dark");
      expect(document.documentElement).toHaveClass("vertical-wipe-transition");

      finished.resolve();
      await finished.promise;
      await Promise.resolve();

      expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
      expect(document.documentElement).toHaveClass("dark");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("preserves focus, DOM identity, and scroll position across fallback theme transitions", () => {
    vi.useFakeTimers();
    const container = document.createElement("div");
    container.tabIndex = 0;
    container.scrollTop = 120;
    const content = document.createElement("p");
    content.textContent = "Article";
    container.appendChild(content);
    document.body.appendChild(container);
    container.focus();
    expect(document.activeElement).toBe(container);

    try {
      usePreferencesStore.getState().setPref("theme", "dark");

      expect(document.activeElement).toBe(container);
      expect(container.isConnected).toBe(true);
      expect(container.scrollTop).toBe(120);
      expect(document.documentElement).toHaveClass("theme-transitioning");

      vi.advanceTimersByTime(180);

      expect(document.activeElement).toBe(container);
      expect(container.scrollTop).toBe(120);
      expect(document.documentElement).not.toHaveClass("theme-transitioning");
    } finally {
      container.remove();
    }
  });

  it("cleans up the transition class when view transition completion rejects", async () => {
    const transitionDone = createRejectableDeferred();
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      callback();
      return createViewTransition(transitionDone.promise);
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    usePreferencesStore.getState().setPref("theme", "dark");

    expect(document.documentElement).toHaveClass("vertical-wipe-transition");

    transitionDone.reject(new Error("transition cancelled"));
    await transitionDone.promise.catch(() => undefined);
    await Promise.resolve();

    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("keeps the latest transition class when an older view transition finishes late", async () => {
    const firstTransition = createTestDeferred<void>();
    const latestTransition = createTestDeferred<void>();
    const startViewTransition = vi
      .fn<(callback: ViewTransitionUpdateCallback) => ViewTransition>()
      .mockImplementationOnce((callback) => {
        callback();
        return createViewTransition(firstTransition.promise);
      })
      .mockImplementationOnce((callback) => {
        callback();
        return createViewTransition(latestTransition.promise);
      });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    usePreferencesStore.getState().setPref("theme", "dark");
    usePreferencesStore.getState().setPref("theme", "light");

    expect(startViewTransition).toHaveBeenCalledTimes(2);
    expect(document.documentElement).toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).not.toHaveClass("dark");

    firstTransition.resolve();
    await firstTransition.promise;
    await Promise.resolve();

    expect(document.documentElement).toHaveClass("vertical-wipe-transition");

    latestTransition.resolve();
    await latestTransition.promise;
    await Promise.resolve();

    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
  });

  it("ignores a stale view transition callback after a newer theme switch", () => {
    const callbacks: ViewTransitionUpdateCallback[] = [];
    const startViewTransition = vi
      .fn<(callback: ViewTransitionUpdateCallback) => ViewTransition>()
      .mockImplementation((callback) => {
        callbacks.push(callback);
        return createViewTransition(Promise.resolve());
      });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    usePreferencesStore.getState().setPref("theme", "dark");
    usePreferencesStore.getState().setPref("theme", "light");

    callbacks[1]?.();
    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("light");

    callbacks[0]?.();
    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("switches themes immediately when reduced motion is requested", () => {
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      callback();
      return createViewTransition(Promise.resolve());
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    mockReducedMotion(true);

    usePreferencesStore.getState().setPref("theme", "dark");

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
  });

  it("switches themes immediately under reduced motion even without the View Transition API", () => {
    vi.useFakeTimers();
    mockReducedMotion(true);

    usePreferencesStore.getState().setPref("theme", "dark");

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");

    vi.advanceTimersByTime(180);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
  });

  it.each(["light", "dark"] as const)("removes the system theme listener when switching from system to %s", (theme) => {
    const systemTheme = mockSystemThemeMedia(false);

    usePreferencesStore.getState().setPref("theme", "system");

    expect(systemTheme.addEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    expect(systemTheme.listeners.size).toBe(1);
    expect(document.documentElement).not.toHaveClass("dark");

    systemTheme.dispatchChange(true);
    expect(document.documentElement).toHaveClass("dark");

    usePreferencesStore.getState().setPref("theme", theme);

    expect(systemTheme.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    expect(systemTheme.listeners.size).toBe(0);
    expect(document.documentElement.classList.contains("dark")).toBe(theme === "dark");

    systemTheme.dispatchChange(theme !== "dark");

    expect(document.documentElement.classList.contains("dark")).toBe(theme === "dark");
    expect(document.documentElement.style.colorScheme).toBe(theme);
  });

  it("uses legacy system theme listeners when EventTarget listeners are unavailable", () => {
    const systemTheme = mockSystemThemeMediaWithLegacyListener(false);

    usePreferencesStore.getState().setPref("theme", "system");

    expect(systemTheme.addListener).toHaveBeenCalledWith(expect.any(Function));
    expect(systemTheme.listeners.size).toBe(1);
    expect(document.documentElement).not.toHaveClass("dark");

    systemTheme.dispatchChange(true);
    expect(document.documentElement).toHaveClass("dark");

    usePreferencesStore.getState().setPref("theme", "light");

    expect(systemTheme.removeListener).toHaveBeenCalledWith(expect.any(Function));
    expect(systemTheme.listeners.size).toBe(0);
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("clears the system theme listener during the test runtime reset", () => {
    const systemTheme = mockSystemThemeMedia(false);

    usePreferencesStore.getState().setPref("theme", "system");
    expect(systemTheme.listeners.size).toBe(1);

    resetPreferencesStoreRuntimeForTests();

    expect(systemTheme.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    expect(systemTheme.listeners.size).toBe(0);
  });

  it("keeps system theme applied when listener registration throws", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn<typeof window.matchMedia>((query) => {
        if (query === "(prefers-color-scheme: dark)") {
          return {
            matches: true,
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(() => {
              throw new Error("listener unavailable");
            }),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(() => false),
          };
        }

        return {
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(() => false),
        };
      }),
    });

    expect(() => usePreferencesStore.getState().setPref("theme", "system")).not.toThrow();
    expect(document.documentElement).toHaveClass("dark");
  });

  it("falls back to light system theme when matchMedia throws", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => {
        throw new Error("matchMedia unavailable");
      }),
    });

    try {
      expect(() => usePreferencesStore.getState().setPref("theme", "system")).not.toThrow();

      expect(document.documentElement).not.toHaveClass("dark");
      expect(document.documentElement.style.colorScheme).toBe("light");
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to query media preference (prefers-color-scheme: dark):",
        expect.any(Error),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it("falls back to legacy system theme listeners when EventTarget listener registration throws", () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const addListener = vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    });
    const removeListener = vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn<typeof window.matchMedia>((query) => {
        if (query === "(prefers-color-scheme: dark)") {
          return {
            matches: false,
            media: query,
            onchange: null,
            addListener,
            removeListener,
            addEventListener: vi.fn(() => {
              throw new Error("event target listener unavailable");
            }),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(() => false),
          };
        }

        return {
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(() => false),
        };
      }),
    });

    usePreferencesStore.getState().setPref("theme", "system");

    expect(addListener).toHaveBeenCalledWith(expect.any(Function));
    expect(listeners.size).toBe(1);

    for (const listener of listeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
    expect(document.documentElement).toHaveClass("dark");

    usePreferencesStore.getState().setPref("theme", "light");

    expect(removeListener).toHaveBeenCalledWith(expect.any(Function));
    expect(listeners.size).toBe(0);
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("does not add a transition class when applying the persisted theme during startup", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.succeed({ theme: "dark" }));

    await usePreferencesStore.getState().loadPreferences();

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("dedupes concurrent preference loads", async () => {
    const deferred = createTestDeferred<void>();
    vi.mocked(getPreferences).mockReturnValue(
      deferred.promise.then(() => Result.succeed({ theme: "dark", language: "en" })),
    );

    const firstLoad = usePreferencesStore.getState().loadPreferences();
    const secondLoad = usePreferencesStore.getState().loadPreferences();

    expect(getPreferences).toHaveBeenCalledTimes(1);

    deferred.resolve();
    await Promise.all([firstLoad, secondLoad]);

    expect(usePreferencesStore.getState().loaded).toBe(true);
    expect(usePreferencesStore.getState().prefs).toMatchObject({
      theme: "dark",
      language: "en",
    });
  });

  it("clears the pending preference load promise during the test runtime reset", async () => {
    const staleLoad = createTestDeferred<void>();
    const nextLoad = createTestDeferred<void>();
    vi.mocked(getPreferences)
      .mockReturnValueOnce(staleLoad.promise.then(() => Result.succeed({ theme: "dark" })))
      .mockReturnValueOnce(nextLoad.promise.then(() => Result.succeed({ theme: "light" })));

    const firstLoad = usePreferencesStore.getState().loadPreferences();
    resetPreferencesStoreRuntimeForTests();
    const secondLoad = usePreferencesStore.getState().loadPreferences();

    expect(getPreferences).toHaveBeenCalledTimes(2);

    staleLoad.resolve();
    nextLoad.resolve();
    await Promise.all([firstLoad, secondLoad]);

    expect(usePreferencesStore.getState().loaded).toBe(true);
  });

  it("falls back to sans when a saved serif font style is loaded", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.succeed({ font_style: "serif" }));

    await usePreferencesStore.getState().loadPreferences();

    expect(usePreferencesStore.getState().prefs.font_style).toBe("sans_serif");
    expect(document.documentElement).toHaveClass("font-sans");
    expect(document.documentElement).not.toHaveClass("font-serif");
  });

  it("keeps an in-flight view transition when an older load resolves after a theme mutation", async () => {
    const deferred = createTestDeferred<void>();
    vi.mocked(getPreferences).mockReturnValue(
      deferred.promise.then(() =>
        Result.succeed({
          theme: "light",
          language: "en",
          font_style: "monospace",
          font_size: "large",
        }),
      ),
    );
    const transitionDone = createTestDeferred<void>();
    const transition = createViewTransition(transitionDone.promise);
    const startViewTransition = vi.fn((callback: ViewTransitionUpdateCallback): ViewTransition => {
      callback();
      return transition;
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });

    const load = usePreferencesStore.getState().loadPreferences();
    usePreferencesStore.getState().setPref("theme", "dark");

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).not.toHaveClass("theme-transitioning");

    deferred.resolve();
    await load;

    expect(transition.skipTransition).not.toHaveBeenCalled();
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(usePreferencesStore.getState().theme()).toBe("dark");
    expect(usePreferencesStore.getState().prefs).toMatchObject({
      theme: "dark",
      language: "en",
      font_style: "monospace",
      font_size: "large",
    });
    expect(document.documentElement).toHaveClass("font-mono");
    expect(document.documentElement).toHaveClass("text-lg");

    transitionDone.resolve();
    await transitionDone.promise;
    await Promise.resolve();

    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("keeps an in-flight fallback paint transition when an older load resolves after a theme mutation", async () => {
    vi.useFakeTimers();
    const deferred = createTestDeferred<void>();
    vi.mocked(getPreferences).mockReturnValue(
      deferred.promise.then(() =>
        Result.succeed({
          theme: "light",
          font_style: "monospace",
        }),
      ),
    );

    const load = usePreferencesStore.getState().loadPreferences();
    usePreferencesStore.getState().setPref("theme", "dark");

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("theme-transitioning");
    expect(document.documentElement).not.toHaveClass("vertical-wipe-transition");

    vi.advanceTimersByTime(100);
    deferred.resolve();
    await load;

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("theme-transitioning");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(usePreferencesStore.getState().theme()).toBe("dark");
    expect(usePreferencesStore.getState().prefs).toMatchObject({
      theme: "dark",
      font_style: "monospace",
    });
    expect(document.documentElement).toHaveClass("font-mono");

    vi.advanceTimersByTime(79);
    expect(document.documentElement).toHaveClass("theme-transitioning");

    vi.advanceTimersByTime(1);
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("keeps optimistic preference writes when an older load resolves later", async () => {
    const deferred = createTestDeferred<void>();
    vi.mocked(getPreferences).mockReturnValue(
      deferred.promise.then(() =>
        Result.succeed({
          theme: "light",
          language: "en",
          font_style: "monospace",
          font_size: "large",
        }),
      ),
    );

    const load = usePreferencesStore.getState().loadPreferences();

    usePreferencesStore.getState().setPref("theme", "dark");
    usePreferencesStore.getState().setPref("language", "ja");

    deferred.resolve();
    await load;

    expect(usePreferencesStore.getState().loaded).toBe(true);
    expect(usePreferencesStore.getState().prefs).toMatchObject({
      theme: "dark",
      language: "ja",
      font_style: "monospace",
      font_size: "large",
    });
    expect(document.documentElement).toHaveClass("dark");
  });

  it("does not let an older load failure apply fallback over optimistic runtime preferences", async () => {
    const changeLanguage = vi.spyOn(i18n, "changeLanguage");
    const deferred = createTestDeferred<void>();
    vi.mocked(getPreferences).mockReturnValue(
      deferred.promise.then(() => Result.fail({ type: "UserVisible", message: "boom" })),
    );

    const load = usePreferencesStore.getState().loadPreferences();

    usePreferencesStore.getState().setPref("language", "en");
    usePreferencesStore.getState().setPref("font_style", "monospace");
    usePreferencesStore.getState().setPref("font_size", "large");

    try {
      deferred.resolve();
      await load;

      expect(usePreferencesStore.getState().loaded).toBe(true);
      expect(usePreferencesStore.getState().prefs).toMatchObject({
        language: "en",
        font_style: "monospace",
        font_size: "large",
      });
      expect(changeLanguage).toHaveBeenCalledWith("en");
      expect(changeLanguage).not.toHaveBeenCalledWith("ja");
      expect(document.documentElement).toHaveClass("font-mono");
      expect(document.documentElement).toHaveClass("text-lg");
      expect(document.documentElement).not.toHaveClass("font-sans");
      expect(document.documentElement).not.toHaveClass("text-base");
    } finally {
      changeLanguage.mockRestore();
    }
  });

  it("normalizes schema-invalid backend preferences before storing loaded state", async () => {
    vi.mocked(getPreferences).mockResolvedValue(
      Result.succeed({
        theme: "midnight",
        language: "klingon",
        layout: "narrow",
        unread_badge: "bad",
        font_style: "comic_sans",
        font_size: "huge",
        show_sidebar_unread: "maybe",
        after_reading: "mark_as_read",
        custom_backend_preference: "preserved",
      }),
    );

    await usePreferencesStore.getState().loadPreferences();

    expect(usePreferencesStore.getState().prefs).toMatchObject({
      theme: "light",
      language: "system",
      layout: "automatic",
      unread_badge: "dont_display",
      font_style: "sans_serif",
      font_size: "medium",
      show_sidebar_unread: "true",
      after_reading: "immediately",
      custom_backend_preference: "preserved",
    });
    expect(usePreferencesStore.getState().theme()).toBe("light");
  });

  it("warns on likely typo preference keys while preserving backend passthrough values", async () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(getPreferences).mockResolvedValue(
      Result.succeed({
        them: "dark",
        custom_backend_preference: "preserved",
      }),
    );

    try {
      await usePreferencesStore.getState().loadPreferences();

      expect(getLikelyPreferenceKeyTypo("them")).toBe("theme");
      expect(consoleWarn).toHaveBeenCalledWith(
        'Unknown preference key "them" looks similar to "theme". Preserving backend passthrough value.',
      );
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(usePreferencesStore.getState().prefs).toMatchObject({
        them: "dark",
        custom_backend_preference: "preserved",
      });
    } finally {
      consoleWarn.mockRestore();
    }
  });

  it("preserves large passthrough preference keys without typo diagnostics", async () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const largePassthroughKey = `theme_${"x".repeat(128)}`;
    vi.mocked(getPreferences).mockResolvedValue(Result.succeed({ [largePassthroughKey]: "preserved" }));

    try {
      await usePreferencesStore.getState().loadPreferences();

      expect(getLikelyPreferenceKeyTypo(largePassthroughKey)).toBeNull();
      expect(consoleWarn).not.toHaveBeenCalled();
      expect(usePreferencesStore.getState().prefs[largePassthroughKey]).toBe("preserved");
    } finally {
      consoleWarn.mockRestore();
    }
  });

  it("dedupes concurrent failed preference loads and applies the default language fallback", async () => {
    const changeLanguage = vi.spyOn(i18n, "changeLanguage");
    const languageDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, "language");
    Object.defineProperty(navigator, "language", {
      configurable: true,
      value: "ja-JP",
    });
    const deferred = createTestDeferred<void>();
    vi.mocked(getPreferences).mockReturnValue(
      deferred.promise.then(() => Result.fail({ type: "UserVisible", message: "boom" })),
    );

    const firstLoad = usePreferencesStore.getState().loadPreferences();
    const secondLoad = usePreferencesStore.getState().loadPreferences();

    expect(getPreferences).toHaveBeenCalledTimes(1);

    try {
      deferred.resolve();
      await Promise.all([firstLoad, secondLoad]);

      expect(usePreferencesStore.getState().loaded).toBe(true);
      expect(usePreferencesStore.getState().prefs).toMatchObject({
        theme: "light",
        language: "system",
        font_style: "sans_serif",
        font_size: "medium",
      });
      expect(changeLanguage).toHaveBeenCalledWith("ja");
      expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("light");
      expect(document.documentElement).toHaveClass("font-sans");
      expect(document.documentElement).toHaveClass("text-base");
    } finally {
      changeLanguage.mockRestore();
      if (languageDescriptor) {
        Object.defineProperty(navigator, "language", languageDescriptor);
      }
    }
  });

  it("recovers from rejected preference loads with defaults and allows retry", async () => {
    const changeLanguage = vi.spyOn(i18n, "changeLanguage");
    const languageDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, "language");
    Object.defineProperty(navigator, "language", {
      configurable: true,
      value: "ja-JP",
    });
    vi.mocked(getPreferences)
      .mockRejectedValueOnce(new Error("transport down"))
      .mockResolvedValueOnce(
        Result.succeed({
          language: "en",
          font_style: "monospace",
          font_size: "large",
        }),
      );

    try {
      await usePreferencesStore.getState().loadPreferences();

      expect(usePreferencesStore.getState().loaded).toBe(true);
      expect(usePreferencesStore.getState().prefs).toMatchObject({
        theme: "light",
        language: "system",
        font_style: "sans_serif",
        font_size: "medium",
      });
      expect(changeLanguage).toHaveBeenCalledWith("ja");
      expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("light");
      expect(document.documentElement).toHaveClass("font-sans");
      expect(document.documentElement).toHaveClass("text-base");

      await usePreferencesStore.getState().loadPreferences();

      expect(getPreferences).toHaveBeenCalledTimes(2);
      expect(usePreferencesStore.getState().loaded).toBe(true);
      expect(usePreferencesStore.getState().prefs).toMatchObject({
        language: "en",
        font_style: "monospace",
        font_size: "large",
      });
      expect(changeLanguage).toHaveBeenCalledWith("en");
      expect(document.documentElement).toHaveClass("font-mono");
      expect(document.documentElement).toHaveClass("text-lg");
    } finally {
      changeLanguage.mockRestore();
      if (languageDescriptor) {
        Object.defineProperty(navigator, "language", languageDescriptor);
      }
    }
  });

  it("mirrors the persisted theme into localStorage on load and manual updates", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.succeed({ theme: "system" }));

    await usePreferencesStore.getState().loadPreferences();

    expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("system");

    usePreferencesStore.getState().setPref("theme", "dark");

    expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("dark");
    expect(vi.mocked(setPreference)).toHaveBeenCalledWith("theme", "dark");
  });

  it("keeps optimistic theme state when localStorage mirroring throws", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const localStorageDescriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: () => {
        throw new Error("storage unavailable");
      },
    });

    try {
      expect(() => usePreferencesStore.getState().setPref("theme", "dark")).not.toThrow();

      expect(usePreferencesStore.getState().prefs.theme).toBe("dark");
      expect(document.documentElement).toHaveClass("dark");
      expect(consoleError).toHaveBeenCalledWith("Failed to mirror theme preference:", expect.any(Error));
    } finally {
      if (localStorageDescriptor) {
        Object.defineProperty(window, "localStorage", localStorageDescriptor);
      }
      consoleError.mockRestore();
    }
  });

  it("surfaces theme mirror storage quota failures once while keeping preference saves independent", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const originalSetItem = Storage.prototype.setItem;
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
      if (key === STORAGE_KEYS.theme) {
        throw new DOMException("quota exceeded", "QuotaExceededError");
      }

      return Reflect.apply(originalSetItem, window.localStorage, [key, value]);
    });

    try {
      expect(() => usePreferencesStore.getState().setPref("theme", "dark")).not.toThrow();
      expect(() => usePreferencesStore.getState().setPref("theme", "light")).not.toThrow();
      expect(() => usePreferencesStore.getState().setPref("show_sidebar_unread", "false")).not.toThrow();

      expect(usePreferencesStore.getState().prefs).toMatchObject({
        theme: "light",
        show_sidebar_unread: "false",
      });
      expect(setPreference).toHaveBeenCalledWith("theme", "dark");
      expect(setPreference).toHaveBeenCalledWith("theme", "light");
      expect(setPreference).toHaveBeenCalledWith("show_sidebar_unread", "false");
      expect(
        consoleError.mock.calls.filter(([message]) => message === "Failed to mirror theme preference:"),
      ).toHaveLength(1);
    } finally {
      setItem.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("replaces an invalid mirrored theme with the default when saved preferences omit it", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.succeed({}));
    window.localStorage.setItem(STORAGE_KEYS.theme, "invalid");

    await usePreferencesStore.getState().loadPreferences();

    expect(usePreferencesStore.getState().prefs.theme).toBe("light");
    expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("light");
  });

  it("defaults omitted loaded theme when mirrored localStorage is unavailable", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.succeed({}));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const localStorageDescriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: () => {
        throw new Error("storage unavailable");
      },
    });

    try {
      await usePreferencesStore.getState().loadPreferences();

      expect(usePreferencesStore.getState().loaded).toBe(true);
      expect(usePreferencesStore.getState().prefs.theme).toBe("light");
      expect(document.documentElement).not.toHaveClass("dark");
      expect(document.documentElement.style.colorScheme).toBe("light");
      expect(consoleError).toHaveBeenCalledWith("Failed to read mirrored theme preference:", expect.any(Error));
      expect(consoleError).toHaveBeenCalledWith("Failed to mirror theme preference:", expect.any(Error));
    } finally {
      if (localStorageDescriptor) {
        Object.defineProperty(window, "localStorage", localStorageDescriptor);
      }
      consoleError.mockRestore();
    }
  });

  it("reports rejected manual preference persists without rolling back optimistic theme state or mirrored cache", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(setPreference).mockRejectedValue(new Error("db offline"));

    try {
      usePreferencesStore.getState().setPref("theme", "dark");
      await vi.waitFor(() => {
        expect(consoleError).toHaveBeenCalledWith("Failed to persist preference theme:", expect.any(Error));
      });

      expect(usePreferencesStore.getState().prefs.theme).toBe("dark");
      expect(document.documentElement).toHaveClass("dark");
      expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("dark");
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "設定の保存に失敗しました: db offline",
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  it("keeps paired reading display preset preferences optimistic when one persist fails", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(setPreference)
      .mockResolvedValueOnce(Result.succeed(null))
      .mockResolvedValueOnce(
        Result.fail({
          type: "UserVisible",
          message: "web preview write failed",
        }),
      );

    try {
      usePreferencesStore.getState().setPref("reader_mode_default", "true");
      usePreferencesStore.getState().setPref("web_preview_mode_default", "true");

      await vi.waitFor(() => {
        expect(useUiStore.getState().toastMessage).toEqual({
          message: "設定の保存に失敗しました: web preview write failed",
        });
      });

      expect(usePreferencesStore.getState().prefs).toMatchObject({
        reader_mode_default: "true",
        web_preview_mode_default: "true",
      });
      expect(setPreference).toHaveBeenNthCalledWith(1, "reader_mode_default", "true");
      expect(setPreference).toHaveBeenNthCalledWith(2, "web_preview_mode_default", "true");
      expect(consoleError).toHaveBeenCalledWith("Failed to persist preference web_preview_mode_default:", {
        type: "UserVisible",
        message: "web preview write failed",
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  it.each([
    {
      key: "font_style",
      value: "monospace",
      errorMessage: "Failed to apply font style preference:",
    },
    {
      key: "font_size",
      value: "large",
      errorMessage: "Failed to apply font size preference:",
    },
  ] satisfies Array<{
    key: PreferenceWritableKey;
    value: string;
    errorMessage: string;
  }>)("keeps $key optimistic and persists when runtime apply fails", async ({ key, value, errorMessage }) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const classListAdd = vi.spyOn(document.documentElement.classList, "add").mockImplementationOnce(() => {
      throw new Error("class list unavailable");
    });

    try {
      expect(() => usePreferencesStore.getState().setPref(key, value)).not.toThrow();
      await vi.waitFor(() => {
        expect(setPreference).toHaveBeenCalledWith(key, value);
      });

      expect(usePreferencesStore.getState().prefs[key]).toBe(value);
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(consoleError).toHaveBeenCalledWith(errorMessage, expect.any(Error));
    } finally {
      classListAdd.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("falls back when a rejected preference persist has a throwing message getter", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = Object.defineProperty({}, "message", {
      get: () => {
        throw new Error("message unavailable");
      },
    });
    vi.mocked(setPreference).mockRejectedValue(error);

    try {
      usePreferencesStore.getState().setPref("theme", "dark");
      await vi.waitFor(() => {
        expect(useUiStore.getState().toastMessage).toEqual({
          message: "設定の保存に失敗しました: 不明なエラー",
        });
      });

      expect(consoleError.mock.calls[0]?.[0]).toBe("Failed to persist preference theme:");
      expect(consoleError.mock.calls[0]?.[1]).toBe(error);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("falls back when a rejected preference persist cannot be stringified", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = {
      toString: () => {
        throw new Error("stringify unavailable");
      },
    };
    vi.mocked(setPreference).mockRejectedValue(error);

    try {
      usePreferencesStore.getState().setPref("theme", "dark");
      await vi.waitFor(() => {
        expect(consoleError).toHaveBeenCalledWith("Failed to persist preference theme:", error);
      });

      expect(useUiStore.getState().toastMessage).toEqual({
        message: "設定の保存に失敗しました: 不明なエラー",
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  it("ignores stale persist failures for the same preference after a newer success", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const staleSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    const latestSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    vi.mocked(setPreference).mockReturnValueOnce(staleSave.promise).mockReturnValueOnce(latestSave.promise);

    try {
      usePreferencesStore.getState().setPref("language", "en");
      usePreferencesStore.getState().setPref("language", "ja");

      latestSave.resolve(Result.succeed(null));
      await latestSave.promise;
      await Promise.resolve();

      staleSave.reject(new Error("old write failed"));
      await staleSave.promise.catch(() => undefined);
      await Promise.resolve();

      expect(consoleError).not.toHaveBeenCalled();
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(usePreferencesStore.getState().prefs.language).toBe("ja");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("ignores stale persist failures while the latest normalized preference write is still pending", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const staleSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    const latestSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    vi.mocked(setPreference).mockReturnValueOnce(staleSave.promise).mockReturnValueOnce(latestSave.promise);

    try {
      usePreferencesStore.getState().setPref("theme", "sepia");
      usePreferencesStore.getState().setPref("theme", "dark");

      staleSave.reject(new Error("old write failed"));
      await staleSave.promise.catch(() => undefined);
      await Promise.resolve();

      expect(consoleError).not.toHaveBeenCalled();
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(usePreferencesStore.getState().prefs.theme).toBe("dark");
      expect(setPreference).toHaveBeenNthCalledWith(1, "theme", "light");
      expect(setPreference).toHaveBeenNthCalledWith(2, "theme", "dark");
    } finally {
      latestSave.resolve(Result.succeed(null));
      consoleError.mockRestore();
    }
  });

  it("ignores stale Result.fail persists after a newer preference write succeeds", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const staleSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    const latestSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    vi.mocked(setPreference).mockReturnValueOnce(staleSave.promise).mockReturnValueOnce(latestSave.promise);

    try {
      usePreferencesStore.getState().setPref("language", "en");
      usePreferencesStore.getState().setPref("language", "ja");

      latestSave.resolve(Result.succeed(null));
      await latestSave.promise;
      await Promise.resolve();

      staleSave.resolve(Result.fail({ type: "UserVisible", message: "old write failed" }));
      await staleSave.promise;
      await Promise.resolve();

      expect(consoleError).not.toHaveBeenCalled();
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(usePreferencesStore.getState().prefs.language).toBe("ja");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("does not reuse completed request ids for later preference writes", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const firstSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    const secondSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    const thirdSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    vi.mocked(setPreference)
      .mockReturnValueOnce(firstSave.promise)
      .mockReturnValueOnce(secondSave.promise)
      .mockReturnValueOnce(thirdSave.promise);

    try {
      usePreferencesStore.getState().setPref("language", "en");
      usePreferencesStore.getState().setPref("language", "ja");

      secondSave.resolve(Result.succeed(null));
      await secondSave.promise;
      await Promise.resolve();

      usePreferencesStore.getState().setPref("language", "en");

      firstSave.reject(new Error("old write failed"));
      await firstSave.promise.catch(() => undefined);
      await Promise.resolve();

      expect(consoleError).not.toHaveBeenCalled();
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(usePreferencesStore.getState().prefs.language).toBe("en");
    } finally {
      thirdSave.resolve(Result.succeed(null));
      consoleError.mockRestore();
    }
  });

  it("still reports the latest persist failure for a preference", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const staleSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    const latestSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    vi.mocked(setPreference).mockReturnValueOnce(staleSave.promise).mockReturnValueOnce(latestSave.promise);

    try {
      usePreferencesStore.getState().setPref("language", "en");
      usePreferencesStore.getState().setPref("language", "ja");

      staleSave.resolve(Result.succeed(null));
      latestSave.reject(new Error("new write failed"));
      await latestSave.promise.catch(() => undefined);

      await vi.waitFor(() => {
        expect(useUiStore.getState().toastMessage).toEqual({
          message: "設定の保存に失敗しました: new write failed",
        });
      });
      expect(consoleError).toHaveBeenCalledWith("Failed to persist preference language:", expect.any(Error));
      expect(usePreferencesStore.getState().prefs.language).toBe("ja");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("clears pending latest-only persist request ids during the test runtime reset", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pendingSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    vi.mocked(setPreference).mockReturnValueOnce(pendingSave.promise);

    try {
      usePreferencesStore.getState().setPref("language", "en");

      resetPreferencesStoreRuntimeForTests();
      pendingSave.reject(new Error("old write failed"));
      await pendingSave.promise.catch(() => undefined);
      await Promise.resolve();

      expect(consoleError).not.toHaveBeenCalled();
      expect(useUiStore.getState().toastMessage).toBeNull();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("exposes pending preference saves for settings lifecycle guards", async () => {
    const pendingSave = createResultDeferred<Awaited<ReturnType<typeof setPreference>>>();
    vi.mocked(setPreference).mockReturnValueOnce(pendingSave.promise);

    usePreferencesStore.getState().setPref("language", "en");

    expect(usePreferencesStore.getState().pendingPreferenceSaves).toBe(1);

    pendingSave.resolve(Result.succeed(null));
    await pendingSave.promise;
    await Promise.resolve();

    expect(usePreferencesStore.getState().pendingPreferenceSaves).toBe(0);
  });

  it("keeps failed optimistic saves as the UI source of truth, clears dirty guards, and allows retry", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(setPreference)
      .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "db write failed" }))
      .mockResolvedValueOnce(Result.succeed(null));

    try {
      usePreferencesStore.getState().setPref("theme", "sepia");

      await vi.waitFor(() => {
        expect(usePreferencesStore.getState().pendingPreferenceSaves).toBe(0);
      });

      expect(usePreferencesStore.getState().prefs.theme).toBe("light");
      expect(document.documentElement).not.toHaveClass("dark");
      expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("light");
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "設定の保存に失敗しました: db write failed",
      });

      usePreferencesStore.getState().setPref("theme", "dark");

      await vi.waitFor(() => {
        expect(usePreferencesStore.getState().pendingPreferenceSaves).toBe(0);
      });

      expect(usePreferencesStore.getState().prefs.theme).toBe("dark");
      expect(document.documentElement).toHaveClass("dark");
      expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("dark");
      expect(setPreference).toHaveBeenNthCalledWith(1, "theme", "light");
      expect(setPreference).toHaveBeenNthCalledWith(2, "theme", "dark");
      expect(consoleError).toHaveBeenCalledWith("Failed to persist preference theme:", {
        type: "UserVisible",
        message: "db write failed",
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  describe("failed preference save keys", () => {
    type SetPreferenceResult = Awaited<ReturnType<typeof setPreference>>;

    const failedKeys = () => usePreferencesStore.getState().failedPreferenceSaveKeys;
    const settlePendingSaves = () =>
      vi.waitFor(() => {
        expect(usePreferencesStore.getState().pendingPreferenceSaves).toBe(0);
      });

    let consoleError: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => {
      consoleError.mockRestore();
    });

    it.each([
      {
        path: "Result.fail",
        arrange: () =>
          vi.mocked(setPreference).mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "db failed" })),
      },
      {
        path: "rejected promise",
        arrange: () => vi.mocked(setPreference).mockRejectedValueOnce(new Error("transport down")),
      },
      {
        path: "synchronous throw",
        arrange: () =>
          vi.mocked(setPreference).mockImplementationOnce(() => {
            throw new Error("sync write failed");
          }),
      },
    ])("records the key when the latest save fails by $path", async ({ arrange }) => {
      arrange();

      usePreferencesStore.getState().setPref("theme", "dark");

      await vi.waitFor(() => {
        expect(failedKeys()).toEqual(["theme"]);
      });
    });

    it("does not record a key when an outdated save fails after a newer save started", async () => {
      const outdated = createResultDeferred<SetPreferenceResult>();
      const latest = createResultDeferred<SetPreferenceResult>();
      vi.mocked(setPreference).mockReturnValueOnce(outdated.promise).mockReturnValueOnce(latest.promise);

      usePreferencesStore.getState().setPref("theme", "dark");
      usePreferencesStore.getState().setPref("theme", "light");
      outdated.resolve(Result.fail({ type: "UserVisible", message: "db failed" }));
      await vi.waitFor(() => {
        expect(usePreferencesStore.getState().pendingPreferenceSaves).toBe(1);
      });
      latest.resolve(Result.succeed(null));
      await settlePendingSaves();

      expect(failedKeys()).toEqual([]);
    });

    it("clears a failed key as soon as the next save of the same key starts, and records it again if that fails", async () => {
      const retry = createResultDeferred<SetPreferenceResult>();
      vi.mocked(setPreference)
        .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "db failed" }))
        .mockReturnValueOnce(retry.promise);

      usePreferencesStore.getState().setPref("theme", "dark");
      await vi.waitFor(() => {
        expect(failedKeys()).toEqual(["theme"]);
      });

      usePreferencesStore.getState().setPref("theme", "light");
      expect(failedKeys()).toEqual([]);

      retry.resolve(Result.fail({ type: "UserVisible", message: "still failing" }));
      await vi.waitFor(() => {
        expect(failedKeys()).toEqual(["theme"]);
      });
    });

    it("keeps a failed key when a different key is saved, and tracks each failed key once", async () => {
      vi.mocked(setPreference)
        .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "theme failed" }))
        .mockResolvedValueOnce(Result.succeed(null))
        .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "font failed" }));

      usePreferencesStore.getState().setPref("theme", "dark");
      await vi.waitFor(() => {
        expect(failedKeys()).toEqual(["theme"]);
      });

      usePreferencesStore.getState().setPref("font_size", "large");
      await settlePendingSaves();
      expect(failedKeys()).toEqual(["theme"]);

      usePreferencesStore.getState().setPref("font_size", "small");
      await vi.waitFor(() => {
        expect(failedKeys()).toEqual(["theme", "font_size"]);
      });
    });

    it("retries every failed key with its current optimistic value and empties the list when they succeed", async () => {
      vi.mocked(setPreference)
        .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "theme failed" }))
        .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "font failed" }));

      usePreferencesStore.getState().setPref("theme", "dark");
      usePreferencesStore.getState().setPref("font_size", "large");
      await vi.waitFor(() => {
        expect(failedKeys()).toEqual(["theme", "font_size"]);
      });

      usePreferencesStore.getState().retryFailedPreferenceSaves();
      expect(failedKeys()).toEqual([]);
      await settlePendingSaves();

      expect(setPreference).toHaveBeenCalledTimes(4);
      expect(setPreference).toHaveBeenNthCalledWith(3, "theme", "dark");
      expect(setPreference).toHaveBeenNthCalledWith(4, "font_size", "large");
      expect(failedKeys()).toEqual([]);
    });

    it("records only the key that fails again during a batch retry", async () => {
      const { setPref, retryFailedPreferenceSaves } = usePreferencesStore.getState();
      vi.mocked(setPreference)
        .mockRejectedValueOnce(new Error("theme failed"))
        .mockRejectedValueOnce(new Error("font failed"));
      setPref("theme", "dark");
      setPref("font_size", "large");
      await settlePendingSaves();
      expect(failedKeys()).toEqual(["theme", "font_size"]);

      vi.mocked(setPreference).mockRejectedValueOnce(new Error("theme failed again"));
      retryFailedPreferenceSaves();
      expect(failedKeys()).toEqual([]);
      await settlePendingSaves();
      expect(failedKeys()).toEqual(["theme"]);
    });

    it("empties the failed keys when the store runtime is reset", async () => {
      vi.mocked(setPreference).mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "db failed" }));
      usePreferencesStore.getState().setPref("theme", "dark");
      await vi.waitFor(() => {
        expect(failedKeys()).toEqual(["theme"]);
      });

      resetPreferencesStoreRuntimeForTests();

      expect(failedKeys()).toEqual([]);
    });
  });

  it("reports synchronous latest manual preference persist failures", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(setPreference).mockImplementation(() => {
      throw new Error("sync write failed");
    });

    try {
      expect(() => usePreferencesStore.getState().setPref("language", "en")).not.toThrow();

      expect(useUiStore.getState().toastMessage).toEqual({
        message: "Failed to save setting: sync write failed",
      });
      expect(consoleError).toHaveBeenCalledWith("Failed to persist preference language:", expect.any(Error));
      expect(usePreferencesStore.getState().prefs.language).toBe("en");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("keeps saved language as the DB source of truth when applying the UI language rejects", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const changeLanguage = vi.spyOn(i18n, "changeLanguage").mockRejectedValue(new Error("i18n unavailable"));

    try {
      usePreferencesStore.getState().setPref("language", "en");
      await vi.waitFor(() => {
        expect(setPreference).toHaveBeenCalledWith("language", "en");
      });
      await Promise.resolve();

      expect(usePreferencesStore.getState().prefs.language).toBe("en");
      expect(i18n.language).toBe("ja");
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(consoleError).toHaveBeenCalledWith("Failed to apply UI language preference:", expect.any(Error));
    } finally {
      changeLanguage.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("keeps saved language as the DB source of truth when the i18n runtime is unavailable", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const changeLanguage = vi.spyOn(i18n, "changeLanguage").mockImplementation(() => {
      throw new Error("i18n runtime unavailable");
    });

    try {
      expect(() => usePreferencesStore.getState().setPref("language", "en")).not.toThrow();
      await vi.waitFor(() => {
        expect(setPreference).toHaveBeenCalledWith("language", "en");
      });

      expect(usePreferencesStore.getState().prefs.language).toBe("en");
      expect(i18n.language).toBe("ja");
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(consoleError).toHaveBeenCalledWith("Failed to apply UI language preference:", expect.any(Error));
    } finally {
      changeLanguage.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("ignores stale UI language apply failures after a newer language request", async () => {
    await i18n.changeLanguage("ja");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const staleLanguage = createResultDeferred<Awaited<ReturnType<typeof i18n.changeLanguage>>>();
    const latestLanguage = createResultDeferred<Awaited<ReturnType<typeof i18n.changeLanguage>>>();
    const changeLanguage = vi
      .spyOn(i18n, "changeLanguage")
      .mockReturnValueOnce(staleLanguage.promise)
      .mockReturnValueOnce(latestLanguage.promise);

    try {
      usePreferencesStore.getState().setPref("language", "en");
      usePreferencesStore.getState().setPref("language", "ja");

      latestLanguage.resolve(i18n.t);
      await latestLanguage.promise;

      staleLanguage.reject(new Error("old language apply failed"));
      await staleLanguage.promise.catch(() => undefined);
      await Promise.resolve();

      expect(changeLanguage).toHaveBeenNthCalledWith(1, "en");
      expect(changeLanguage).toHaveBeenNthCalledWith(2, "ja");
      expect(consoleError).not.toHaveBeenCalledWith("Failed to apply UI language preference:", expect.any(Error));
      expect(usePreferencesStore.getState().prefs.language).toBe("ja");
    } finally {
      consoleError.mockRestore();
      changeLanguage.mockRestore();
    }
  });

  it("falls back to English when applying the system language without navigator", () => {
    const changeLanguage = vi.spyOn(i18n, "changeLanguage");

    vi.stubGlobal("navigator", undefined);

    try {
      usePreferencesStore.getState().setPref("language", "system");

      expect(changeLanguage).toHaveBeenCalledWith("en");
    } finally {
      changeLanguage.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("falls back to English when navigator language throws", () => {
    const changeLanguage = vi.spyOn(i18n, "changeLanguage");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const languageDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, "language");
    Object.defineProperty(navigator, "language", {
      configurable: true,
      get: () => {
        throw new Error("navigator unavailable");
      },
    });

    try {
      expect(() => usePreferencesStore.getState().setPref("language", "system")).not.toThrow();

      expect(changeLanguage).toHaveBeenCalledWith("en");
      expect(consoleError).toHaveBeenCalledWith("Failed to read navigator language:", expect.any(Error));
    } finally {
      changeLanguage.mockRestore();
      consoleError.mockRestore();
      if (languageDescriptor) {
        Object.defineProperty(navigator, "language", languageDescriptor);
      }
    }
  });

  it("keeps the bootstrapped theme and mirrored cache when loading preferences fails", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.fail({ type: "UserVisible", message: "boom" }));
    document.documentElement.classList.add("dark");
    document.documentElement.style.colorScheme = "dark";
    window.localStorage.setItem(STORAGE_KEYS.theme, "dark");

    await usePreferencesStore.getState().loadPreferences();

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("dark");
    expect(usePreferencesStore.getState().prefs).toMatchObject({
      theme: "dark",
      language: "system",
      font_style: "sans_serif",
      font_size: "medium",
    });
    expect(document.documentElement).toHaveClass("font-sans");
    expect(document.documentElement).toHaveClass("text-base");
  });

  it("keeps the bootstrapped theme when loading preferences fails and localStorage is unavailable", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.fail({ type: "UserVisible", message: "boom" }));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const localStorageDescriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
    document.documentElement.classList.add("dark");
    document.documentElement.style.colorScheme = "dark";
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: () => {
        throw new Error("storage unavailable");
      },
    });

    try {
      await usePreferencesStore.getState().loadPreferences();

      expect(usePreferencesStore.getState().loaded).toBe(true);
      expect(usePreferencesStore.getState().prefs).toMatchObject({
        theme: "dark",
        language: "system",
        font_style: "sans_serif",
        font_size: "medium",
      });
      expect(document.documentElement).toHaveClass("dark");
      expect(document.documentElement.style.colorScheme).toBe("dark");
      expect(consoleError).toHaveBeenCalledWith("Failed to load preferences:", {
        type: "UserVisible",
        message: "boom",
      });
      expect(consoleError).toHaveBeenCalledWith("Failed to read mirrored theme preference:", expect.any(Error));
      expect(consoleError).toHaveBeenCalledWith("Failed to mirror theme preference:", expect.any(Error));
    } finally {
      if (localStorageDescriptor) {
        Object.defineProperty(window, "localStorage", localStorageDescriptor);
      }
      consoleError.mockRestore();
    }
  });

  it("keeps the mirrored bootstrapped theme when loaded preferences omit theme", async () => {
    vi.mocked(getPreferences).mockResolvedValue(Result.succeed({}));
    document.documentElement.classList.add("dark");
    document.documentElement.style.colorScheme = "dark";
    window.localStorage.setItem(STORAGE_KEYS.theme, "dark");

    await usePreferencesStore.getState().loadPreferences();

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe("dark");
  });

  it("normalizes invalid reader and web preview defaults", () => {
    expect(resolvePreferenceValue({ reader_mode_default: "maybe" }, "reader_mode_default")).toBe("true");
    expect(resolvePreferenceValue({ web_preview_mode_default: "sometimes" }, "web_preview_mode_default")).toBe("false");
    expect(resolvePreferenceValue({ web_preview_keep_focus: "sometimes" }, "web_preview_keep_focus")).toBe("false");
    expect(resolvePreferenceValue({ window_always_on_top: "sometimes" }, "window_always_on_top")).toBe("false");
    expect(resolvePreferenceValue({ developer_mode: "sometimes" }, "developer_mode")).toBe("false");
    expect(resolvePreferenceValue({ debug_browser_hud: "sometimes" }, "debug_browser_hud")).toBe("false");
    expect(
      resolvePreferenceValue({ debug_agentation_visibility: "hide_in_settings" }, "debug_agentation_visibility"),
    ).toBe("always");
    expect(resolvePreferenceValue({ mute_auto_mark_read: "sometimes" }, "mute_auto_mark_read")).toBe("false");
  });

  it("migrates legacy sort_unread only when current reading_sort is absent", () => {
    expect(resolvePreferenceValue({ sort_unread: "oldest_first" }, "reading_sort")).toBe("oldest_first");
    expect(resolvePreferenceValue({ sort_unread: "newest_first" }, "reading_sort")).toBe("newest_first");
    expect(resolvePreferenceValue({ reading_sort: "newest_first", sort_unread: "oldest_first" }, "reading_sort")).toBe(
      "newest_first",
    );
    expect(resolvePreferenceValue({ reading_sort: "unexpected", sort_unread: "oldest_first" }, "reading_sort")).toBe(
      "newest_first",
    );
  });

  it("keeps preference store sortUnread aligned with migrated reading_sort", () => {
    usePreferencesStore.setState({
      prefs: { sort_unread: "oldest_first" },
      loaded: true,
    });
    expect(usePreferencesStore.getState().sortUnread()).toBe("oldest_first");

    usePreferencesStore.setState({
      prefs: { reading_sort: "unexpected", sort_unread: "oldest_first" },
      loaded: true,
    });
    expect(usePreferencesStore.getState().sortUnread()).toBe("newest_first");
  });
});
