import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { openLogDir } from "@/api/tauri-commands";
import { useOpenLogDir } from "@/components/settings/hooks/use-open-log-dir";
import type { ToastData } from "@/lib/ui/toast.types";

setupBrowserTestDom();

afterEach(() => {
  cleanup();
});

vi.mock("@/api/tauri-commands", () => ({
  openLogDir: vi.fn(async () => Result.succeed(null)),
}));

const t = ((key: string, options?: { message?: string }) =>
  key === "history_and_logs.open_log_dir_failed"
    ? `Failed to open log directory: ${options?.message ?? ""}`
    : key) as never;

function renderOpenLogDir(
  options: { showToast?: (message: string | ToastData) => void; setSettingsLoading?: (loading: boolean) => void } = {},
) {
  const showToast = options.showToast ?? vi.fn();
  const setSettingsLoading = options.setSettingsLoading ?? vi.fn();
  const rendered = renderHook(() => useOpenLogDir({ t, showToast, setSettingsLoading }));
  return { ...rendered, showToast, setSettingsLoading };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(openLogDir).mockResolvedValue(Result.succeed(null));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useOpenLogDir", () => {
  it("delegates log directory opening to the native command", async () => {
    const { result, showToast, setSettingsLoading } = renderOpenLogDir();

    await act(async () => {
      await result.current.handleOpenLogDir();
    });

    expect(openLogDir).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
    expect(result.current.openingLogDir).toBe(false);
    expect(result.current.openLogDirError).toBeNull();
    expect(setSettingsLoading).toHaveBeenCalledWith(true);
    expect(setSettingsLoading).toHaveBeenLastCalledWith(false);
  });

  it("shows a non-duplicated inline error and toast when opening fails", async () => {
    vi.mocked(openLogDir).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "Check OS permissions and try again.",
      }),
    );
    const showToast = vi.fn();
    const { result } = renderOpenLogDir({ showToast });

    await act(async () => {
      await result.current.handleOpenLogDir();
    });

    expect(result.current.openLogDirError).toBe("Failed to open log directory: Check OS permissions and try again.");
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Failed to open log directory: Check OS permissions and try again.",
        severity: "error",
      }),
    );
    expect(showToast.mock.calls[0]?.[0].message.match(/Failed to open log directory/g)).toHaveLength(1);
  });

  it("shows an inline error and toast when the native command throws", async () => {
    vi.mocked(openLogDir).mockRejectedValueOnce(new Error("bridge closed"));
    const { result, showToast } = renderOpenLogDir();

    await act(async () => {
      await result.current.handleOpenLogDir();
    });

    expect(result.current.openLogDirError).toBe("Failed to open log directory: bridge closed");
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Failed to open log directory: bridge closed", severity: "error" }),
    );
  });

  it("clears the failure when the user retries successfully", async () => {
    vi.mocked(openLogDir).mockResolvedValueOnce(
      Result.fail({ type: "UserVisible", message: "Check OS permissions and try again." }),
    );
    const { result } = renderOpenLogDir();

    await act(async () => {
      await result.current.handleOpenLogDir();
    });
    expect(result.current.openLogDirError).not.toBeNull();

    await act(async () => {
      await result.current.handleOpenLogDir();
    });

    expect(result.current.openLogDirError).toBeNull();
    expect(openLogDir).toHaveBeenCalledTimes(2);
  });

  it("suppresses duplicate opens from the same render closure", async () => {
    let resolveOpenLogDir: (() => void) | undefined;
    vi.mocked(openLogDir).mockReturnValue(
      new Promise((resolve) => {
        resolveOpenLogDir = () => resolve(Result.succeed(null));
      }),
    );
    const { result } = renderOpenLogDir();
    const { handleOpenLogDir } = result.current;

    await act(async () => {
      void handleOpenLogDir();
      void handleOpenLogDir();
    });

    expect(result.current.openingLogDir).toBe(true);
    expect(openLogDir).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveOpenLogDir?.();
    });

    expect(result.current.openingLogDir).toBe(false);
  });

  it("suppresses post-unmount errors while still clearing settings loading", async () => {
    let rejectOpenLogDir: ((error: Error) => void) | undefined;
    vi.mocked(openLogDir).mockReturnValue(
      new Promise((_, reject) => {
        rejectOpenLogDir = reject;
      }),
    );
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { result, unmount, showToast, setSettingsLoading } = renderOpenLogDir();

    await act(async () => {
      void result.current.handleOpenLogDir();
    });
    expect(result.current.openingLogDir).toBe(true);
    expect(setSettingsLoading).toHaveBeenCalledWith(true);

    unmount();

    await act(async () => {
      rejectOpenLogDir?.(new Error("open log failed"));
    });

    expect(setSettingsLoading).toHaveBeenLastCalledWith(false);
    expect(showToast).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});
