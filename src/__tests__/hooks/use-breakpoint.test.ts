import { act, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { describe, expect, it } from "vite-plus/test";
import { resolvePreferredLayoutMode, useBreakpoint } from "@/hooks/use-breakpoint";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

describe("resolvePreferredLayoutMode", () => {
  it("treats automatic and invalid saved layout values as wide", () => {
    expect(resolvePreferredLayoutMode("automatic")).toBe("wide");
    expect(resolvePreferredLayoutMode("wide")).toBe("wide");
    expect(resolvePreferredLayoutMode("unexpected")).toBe("wide");
  });

  it("normalizes whitespace and casing before resolving saved layout values", () => {
    expect(resolvePreferredLayoutMode(" compact ")).toBe("compact");
    expect(resolvePreferredLayoutMode("COMPACT")).toBe("compact");
    expect(resolvePreferredLayoutMode(" Wide ")).toBe("wide");
    expect(resolvePreferredLayoutMode(" UNKNOWN ")).toBe("wide");
  });

  it("preserves compact as the only compact preference", () => {
    expect(resolvePreferredLayoutMode("compact")).toBe("compact");
  });
});

describe("useBreakpoint", () => {
  setupBrowserTestDom();

  it("applies the initial width, tracks resize and preference changes, and stops on unmount", () => {
    window.innerWidth = 400;
    usePreferencesStore.setState({ prefs: { layout: "wide" } });
    useUiStore.setState({ layoutMode: "wide" });
    const { unmount } = renderHook(() => useBreakpoint());
    expect(useUiStore.getState().layoutMode).toBe("mobile");

    act(() => {
      window.innerWidth = 1400;
      window.dispatchEvent(new window.Event("resize"));
    });
    expect(useUiStore.getState().layoutMode).toBe("wide");

    act(() => {
      usePreferencesStore.setState({ prefs: { layout: "compact" } });
    });
    expect(useUiStore.getState().layoutMode).toBe("compact");

    unmount();
    window.innerWidth = 400;
    window.dispatchEvent(new window.Event("resize"));
    expect(useUiStore.getState().layoutMode).toBe("compact");
  });
});
