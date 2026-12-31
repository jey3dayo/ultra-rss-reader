import { runInNewContext } from "node:vm";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { describe, expect, it, vi } from "vite-plus/test";
import { STORAGE_KEYS } from "@/constants/storage";
import indexHtmlSource from "../../../index.html?raw";

setupBrowserTestDom({ html: indexHtmlSource });

describe("index.html theme bootstrap script", () => {
  it.each([
    ["dark", true, "dark"],
    ["dark", false, "dark"],
    ["light", true, "light"],
    ["light", false, "light"],
    ["system", true, "dark"],
    ["system", false, "light"],
    ["system", undefined, "light"],
    ["invalid", true, "light"],
    ["invalid", false, "light"],
    ["unavailable", true, "light"],
    ["unavailable", false, "light"],
  ] as const)(
    "applies %s with matchMedia returning %s as %s before app mount",
    (storedTheme, prefersDark, expected) => {
      const script = document.querySelector("head script:not([src])")?.textContent;
      if (!script) {
        throw new Error("Theme bootstrap script not found in index.html");
      }

      const root = document.documentElement;
      root.classList.toggle("dark", expected === "light");
      const matchMedia = prefersDark === undefined ? undefined : vi.fn(() => ({ matches: prefersDark }));
      window.localStorage.setItem(STORAGE_KEYS.theme, storedTheme);

      runInNewContext(script, {
        document,
        window: {
          get localStorage() {
            if (storedTheme === "unavailable") {
              throw new DOMException("Local storage is unavailable", "SecurityError");
            }
            return window.localStorage;
          },
          matchMedia,
        },
      });

      expect(root.classList.contains("dark")).toBe(expected === "dark");
      expect(root.style.colorScheme).toBe(expected);
      if (storedTheme === "system" && matchMedia) {
        expect(matchMedia).toHaveBeenCalledWith("(prefers-color-scheme: dark)");
      } else if (matchMedia) {
        expect(matchMedia).not.toHaveBeenCalled();
      }
    },
  );
});
