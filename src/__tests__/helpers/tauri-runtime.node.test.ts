import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { resetTauriRuntimeFlags, setTauriRuntimeMissing, setTauriRuntimePresent } from "@tests/helpers/tauri-runtime";
import { beforeEach, describe, expect, it } from "vite-plus/test";

setupBrowserTestDom();

describe("tauri runtime test helper", () => {
  beforeEach(() => {
    resetTauriRuntimeFlags();
  });

  it("resets browser mock flags and removes Tauri internals", () => {
    setTauriRuntimePresent();
    window.__DEV_BROWSER_MOCKS__ = true;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = true;

    resetTauriRuntimeFlags();

    expect(window.__DEV_BROWSER_MOCKS__).toBe(false);
    expect(window.__ULTRA_RSS_BROWSER_MOCKS__).toBe(false);
    expect("__TAURI_INTERNALS__" in window).toBe(false);
    expect(Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__")).toBeUndefined();
  });

  it("can leave runtime globals dirty inside a test", () => {
    setTauriRuntimePresent();
    window.__DEV_BROWSER_MOCKS__ = true;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = true;

    expect(window.__DEV_BROWSER_MOCKS__).toBe(true);
    expect(window.__ULTRA_RSS_BROWSER_MOCKS__).toBe(true);
    expect(window.__TAURI_INTERNALS__).toEqual({});
  });

  it("resets runtime globals between tests", () => {
    expect(window.__DEV_BROWSER_MOCKS__).toBe(false);
    expect(window.__ULTRA_RSS_BROWSER_MOCKS__).toBe(false);
    expect("__TAURI_INTERNALS__" in window).toBe(false);
  });

  it("clears browser mock flags when setting runtime present", () => {
    window.__DEV_BROWSER_MOCKS__ = true;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = true;

    setTauriRuntimePresent();

    expect(window.__DEV_BROWSER_MOCKS__).toBe(false);
    expect(window.__ULTRA_RSS_BROWSER_MOCKS__).toBe(false);
    expect(window.__TAURI_INTERNALS__).toEqual({});
  });

  it("clears browser mock flags when setting runtime missing", () => {
    setTauriRuntimePresent();
    window.__DEV_BROWSER_MOCKS__ = true;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = true;

    setTauriRuntimeMissing();

    expect(window.__DEV_BROWSER_MOCKS__).toBe(false);
    expect(window.__ULTRA_RSS_BROWSER_MOCKS__).toBe(false);
    expect(Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__")).toBeUndefined();
  });
});
