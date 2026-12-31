import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "valibot";
import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { PlatformInfoSchema } from "@/api/schemas";
import { BROWSER_WINDOW_EVENTS, type BrowserWindowEventName } from "@/constants/browser";
import { APP_EVENTS, type AppEventName } from "@/constants/events";
import {
  MOTION_HOLD_CONFIRM_DURATION_MS,
  MOTION_SIDEBAR_BADGE_EXIT_DURATION_MS,
  MOTION_SIDEBAR_ROW_EXIT_DURATION_MS,
  MOTION_TRANSITION_TOKEN_DECLARATIONS,
} from "@/constants/motion";
import {
  DEFAULT_PLATFORM_CAPABILITIES,
  DEFAULT_PLATFORM_INFO,
  type DefaultPlatformInfo,
  PLATFORM_KINDS,
  type PlatformCapabilities,
  type PlatformCapabilityDefault,
  type PlatformCapabilityName,
  type PlatformKind,
  SHORTCUT_MODIFIER_BY_PLATFORM,
} from "@/constants/platform";
import { LEGACY_STORAGE_KEYS, type LegacyStorageKey, STORAGE_KEYS, type StorageKey } from "@/constants/storage";

function expectNoDuplicates(values: readonly string[]) {
  expect(new Set(values).size).toBe(values.length);
}

const globalCss = readFileSync(join(process.cwd(), "src/styles/global.css"), "utf8");

describe("constants source of truth", () => {
  it("derives app event names from APP_EVENTS", () => {
    const eventNames = Object.values(APP_EVENTS);

    expectNoDuplicates(eventNames);
    expectTypeOf<AppEventName>().toEqualTypeOf<(typeof eventNames)[number]>();
  });

  it("derives browser window event names from BROWSER_WINDOW_EVENTS", () => {
    const eventNames = Object.values(BROWSER_WINDOW_EVENTS);

    expectNoDuplicates(eventNames);
    expectTypeOf<BrowserWindowEventName>().toEqualTypeOf<(typeof eventNames)[number]>();
  });

  it("derives storage keys from STORAGE_KEYS while keeping legacy keys separate", () => {
    const storageKeys = Object.values(STORAGE_KEYS);
    const legacyStorageKeys = Object.values(LEGACY_STORAGE_KEYS);

    expectNoDuplicates(storageKeys);
    expect(storageKeys.every((key) => key.startsWith("ultra-rss:"))).toBe(true);
    expect(storageKeys.some((key) => (legacyStorageKeys as readonly string[]).includes(key))).toBe(false);
    expectTypeOf<StorageKey>().toEqualTypeOf<(typeof storageKeys)[number]>();
    expectTypeOf<LegacyStorageKey>().toEqualTypeOf<(typeof legacyStorageKeys)[number]>();
  });

  it("keeps motion transition token declarations aligned with global CSS", () => {
    for (const tokenDeclaration of MOTION_TRANSITION_TOKEN_DECLARATIONS) {
      expect(globalCss).toContain(tokenDeclaration);
    }
  });

  it("keeps the hold-to-confirm timer aligned with its CSS duration token", () => {
    expect(MOTION_TRANSITION_TOKEN_DECLARATIONS).toContain(
      `--motion-duration-hold-confirm: ${MOTION_HOLD_CONFIRM_DURATION_MS}ms;`,
    );
  });

  it("keeps the sidebar badge leave timer aligned with its CSS duration token", () => {
    expect(MOTION_TRANSITION_TOKEN_DECLARATIONS).toContain(
      `--motion-duration-popup-exit: ${MOTION_SIDEBAR_BADGE_EXIT_DURATION_MS}ms;`,
    );
  });

  it("keeps the sidebar row leave timer aligned with its CSS duration token", () => {
    expect(MOTION_TRANSITION_TOKEN_DECLARATIONS).toContain(
      `--motion-duration-contextual: ${MOTION_SIDEBAR_ROW_EXIT_DURATION_MS}ms;`,
    );
  });

  it("uses platform constants as the platform-kind and capability source of truth", () => {
    expect(
      parse(PlatformInfoSchema, {
        kind: "macos",
        capabilities: DEFAULT_PLATFORM_CAPABILITIES,
      }).kind,
    ).toBe("macos");
    expect(
      parse(PlatformInfoSchema, {
        kind: "ios",
        capabilities: DEFAULT_PLATFORM_CAPABILITIES,
      }),
    ).toEqual(DEFAULT_PLATFORM_INFO);
    expect(Object.keys(SHORTCUT_MODIFIER_BY_PLATFORM)).toEqual([...PLATFORM_KINDS]);
    expect(Object.keys(DEFAULT_PLATFORM_CAPABILITIES)).toEqual([
      "supports_reading_list",
      "supports_background_browser_open",
      "supports_runtime_window_icon_replacement",
      "supports_native_browser_navigation",
      "uses_dev_file_credentials",
    ]);
    expectTypeOf<PlatformKind>().toEqualTypeOf<(typeof PLATFORM_KINDS)[number]>();
    expectTypeOf<PlatformCapabilityName>().toEqualTypeOf<keyof typeof DEFAULT_PLATFORM_CAPABILITIES>();
    expectTypeOf<PlatformCapabilities>().toEqualTypeOf<typeof DEFAULT_PLATFORM_CAPABILITIES>();
    expectTypeOf<PlatformCapabilityDefault>().toEqualTypeOf<
      (typeof DEFAULT_PLATFORM_CAPABILITIES)[PlatformCapabilityName]
    >();
    expectTypeOf<DefaultPlatformInfo>().toEqualTypeOf<typeof DEFAULT_PLATFORM_INFO>();
  });
});
