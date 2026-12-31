import { Result } from "@praha/byethrow";
import { createDeferred } from "@tests/helpers/deferred";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { PlatformInfo } from "@/api/schemas";
import { DEFAULT_PLATFORM_CAPABILITIES, DEFAULT_PLATFORM_INFO } from "@/constants/platform";

const mockGetPlatformInfo = vi.hoisted(() => vi.fn());

vi.mock("@/api/tauri-commands", () => ({
  getPlatformInfo: mockGetPlatformInfo,
}));

import { usePlatformStore } from "@/stores/platform-store";

const windowsPlatformInfo: PlatformInfo = {
  kind: "windows",
  capabilities: {
    ...DEFAULT_PLATFORM_CAPABILITIES,
    supports_runtime_window_icon_replacement: true,
    supports_native_browser_navigation: true,
  },
};

const macosPlatformInfo: PlatformInfo = {
  kind: "macos",
  capabilities: {
    ...DEFAULT_PLATFORM_CAPABILITIES,
    supports_reading_list: true,
    supports_background_browser_open: true,
    supports_native_browser_navigation: true,
  },
};

describe("usePlatformStore", () => {
  beforeEach(() => {
    usePlatformStore.setState(usePlatformStore.getInitialState());
    mockGetPlatformInfo.mockReset();
  });

  it("loads platform info once and stores it", async () => {
    mockGetPlatformInfo.mockResolvedValue(Result.succeed(windowsPlatformInfo));

    await usePlatformStore.getState().loadPlatformInfo();
    await usePlatformStore.getState().loadPlatformInfo();

    const state = usePlatformStore.getState();
    expect(state.platform.kind).toBe("windows");
    expect(state.loaded).toBe(true);
    expect(state.loadError).toBe(false);
    expect(mockGetPlatformInfo).toHaveBeenCalledTimes(1);
  });

  it("retries after failure and updates platform when retry succeeds", async () => {
    mockGetPlatformInfo
      .mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "temporary failure" }))
      .mockResolvedValueOnce(Result.succeed(windowsPlatformInfo));

    await usePlatformStore.getState().loadPlatformInfo();

    expect(usePlatformStore.getState().loaded).toBe(true);
    expect(usePlatformStore.getState().loadError).toBe(true);
    expect(usePlatformStore.getState().platform).toEqual(DEFAULT_PLATFORM_INFO);

    await usePlatformStore.getState().loadPlatformInfo();

    expect(usePlatformStore.getState().loaded).toBe(true);
    expect(usePlatformStore.getState().loadError).toBe(false);
    expect(usePlatformStore.getState().platform.kind).toBe("windows");
    expect(mockGetPlatformInfo).toHaveBeenCalledTimes(2);
  });

  it("falls back to defaults and allows retry after platform info load rejects", async () => {
    mockGetPlatformInfo
      .mockRejectedValueOnce(new Error("transport failure"))
      .mockResolvedValueOnce(Result.succeed(windowsPlatformInfo));

    await usePlatformStore.getState().loadPlatformInfo();

    expect(usePlatformStore.getState().platform).toEqual(DEFAULT_PLATFORM_INFO);
    expect(usePlatformStore.getState().loaded).toBe(true);
    expect(usePlatformStore.getState().loadError).toBe(true);
    expect(usePlatformStore.getState().inFlightLoad).toBeNull();

    await usePlatformStore.getState().loadPlatformInfo();

    expect(usePlatformStore.getState().platform.kind).toBe("windows");
    expect(usePlatformStore.getState().loadError).toBe(false);
    expect(mockGetPlatformInfo).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent load calls", async () => {
    const deferred = createDeferred<ReturnType<typeof Result.succeed<PlatformInfo>>>();
    mockGetPlatformInfo.mockReturnValue(deferred.promise);

    const firstLoad = usePlatformStore.getState().loadPlatformInfo();
    const secondLoad = usePlatformStore.getState().loadPlatformInfo();

    expect(mockGetPlatformInfo).toHaveBeenCalledTimes(1);
    expect(firstLoad).toBe(secondLoad);
    expect(usePlatformStore.getState().inFlightLoad).toBe(firstLoad);

    deferred.resolve(Result.succeed(windowsPlatformInfo));
    await Promise.all([firstLoad, secondLoad]);

    expect(usePlatformStore.getState().platform.kind).toBe("windows");
    expect(usePlatformStore.getState().loadError).toBe(false);
    expect(usePlatformStore.getState().inFlightLoad).toBeNull();
  });

  it("ignores stale in-flight failures after a newer retry succeeds", async () => {
    const staleLoad = createDeferred<Awaited<ReturnType<typeof mockGetPlatformInfo>>>();
    mockGetPlatformInfo
      .mockReturnValueOnce(staleLoad.promise)
      .mockResolvedValueOnce(Result.succeed(windowsPlatformInfo));

    const firstLoad = usePlatformStore.getState().loadPlatformInfo();
    usePlatformStore.setState({
      ...usePlatformStore.getInitialState(),
      loaded: true,
      loadError: true,
      inFlightLoad: null,
    });

    await usePlatformStore.getState().loadPlatformInfo();

    expect(usePlatformStore.getState().platform.kind).toBe("windows");
    expect(usePlatformStore.getState().loadError).toBe(false);

    staleLoad.reject(new Error("stale transport failure"));
    await firstLoad;

    expect(usePlatformStore.getState().platform.kind).toBe("windows");
    expect(usePlatformStore.getState().loadError).toBe(false);
    expect(usePlatformStore.getState().inFlightLoad).toBeNull();
    expect(mockGetPlatformInfo).toHaveBeenCalledTimes(2);
  });

  it("keeps sharing a pending retry when the stale load finishes", async () => {
    const stale = createDeferred<Awaited<ReturnType<typeof mockGetPlatformInfo>>>();
    const retry = createDeferred<Awaited<ReturnType<typeof mockGetPlatformInfo>>>();
    mockGetPlatformInfo.mockReturnValueOnce(stale.promise).mockReturnValueOnce(retry.promise);
    const { loadPlatformInfo } = usePlatformStore.getState();
    const first = loadPlatformInfo();
    usePlatformStore.setState({ loaded: true, loadError: true, inFlightLoad: null });
    const pending = loadPlatformInfo();

    stale.resolve(Result.succeed(macosPlatformInfo));
    await first;
    expect(usePlatformStore.getState().inFlightLoad).toBe(pending);
    expect(loadPlatformInfo()).toBe(pending);

    retry.resolve(Result.succeed(windowsPlatformInfo));
    await pending;
    expect(usePlatformStore.getState().inFlightLoad).toBeNull();
  });

  it("ignores stale in-flight success after a newer retry succeeds", async () => {
    const staleLoad = createDeferred<Awaited<ReturnType<typeof mockGetPlatformInfo>>>();
    mockGetPlatformInfo
      .mockReturnValueOnce(staleLoad.promise)
      .mockResolvedValueOnce(Result.succeed(windowsPlatformInfo));

    const firstLoad = usePlatformStore.getState().loadPlatformInfo();
    usePlatformStore.setState({
      ...usePlatformStore.getInitialState(),
      loaded: true,
      loadError: true,
      inFlightLoad: null,
    });

    await usePlatformStore.getState().loadPlatformInfo();

    expect(usePlatformStore.getState().platform.kind).toBe("windows");
    expect(usePlatformStore.getState().loadError).toBe(false);

    staleLoad.resolve(Result.succeed(macosPlatformInfo));
    await firstLoad;

    expect(usePlatformStore.getState().platform.kind).toBe("windows");
    expect(usePlatformStore.getState().loadError).toBe(false);
    expect(usePlatformStore.getState().inFlightLoad).toBeNull();
    expect(mockGetPlatformInfo).toHaveBeenCalledTimes(2);
  });
});
