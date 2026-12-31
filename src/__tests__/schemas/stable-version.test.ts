import { installNodeTestStorage } from "@tests/helpers/node-test-storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { STORAGE_KEYS } from "@/constants/storage";
import { recordLaunch } from "@/hooks/updater/use-upgrade-notice";
import { parseLaunchVersion } from "@/schemas/stable-version";

describe("parseLaunchVersion", () => {
  it("accepts a 128-character stable version and rejects longer versions", () => {
    const version = `1.2.3+${"a".repeat(122)}`;
    expect(parseLaunchVersion(version)).toBe(version);
    expect(parseLaunchVersion(`${version}a`)).toBeNull();
  });

  it.each(["01.2.3", "1.02.3", "1.2.03"])("rejects the leading zero in %s", (version) => {
    expect(parseLaunchVersion(version)).toBeNull();
  });

  it("trims surrounding whitespace from a stable version", () => {
    expect(parseLaunchVersion(" 1.2.3\n")).toBe("1.2.3");
  });
});

describe("launch version", () => {
  const key = STORAGE_KEYS.highestLaunchedVersion;

  beforeEach(() => installNodeTestStorage().restore);
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("seeds once and notifies only for a new high, ignoring build metadata and prereleases", () => {
    expect(recordLaunch("1.2.9")).toBe(false);
    expect(recordLaunch("1.2.10")).toBe(true);
    expect(recordLaunch("1.2.10+build.2")).toBe(false);
    expect(recordLaunch("1.3.0-beta")).toBe(false);
    expect(recordLaunch("1.1.0")).toBe(false);
    expect(recordLaunch("1.2.10")).toBe(false);
    expect(recordLaunch("2.0.0")).toBe(true);
  });

  it("recovers invalid data without a false upgrade", () => {
    window.localStorage.setItem(key, "broken");
    expect(recordLaunch("1.0.0")).toBe(false);
    expect(window.localStorage.getItem(key)).toBe("1.0.0");
  });

  it.each(["getItem", "setItem"] as const)("skips the notice if %s fails", (method) => {
    window.localStorage.setItem(key, "1.0.0");
    vi.spyOn(window.localStorage, method).mockImplementationOnce(() => {
      throw new Error("Storage unavailable");
    });
    expect(recordLaunch("1.1.0")).toBe(false);
  });
});
