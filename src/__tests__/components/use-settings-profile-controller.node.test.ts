import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { SETTINGS_PROFILE_IMPORT_MAX_BYTES } from "@/api/schemas/commands/settings-profile";
import { exportSettingsProfileToFile, importSettingsProfile, previewSettingsProfileImport } from "@/api/tauri-commands";
import { useSettingsProfileController } from "@/components/settings/hooks/use-settings-profile-controller";
import { showSaveDialog } from "@/lib/platform/save-dialog";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

afterEach(() => {
  cleanup();
});

vi.mock("@/api/tauri-commands", () => ({
  exportSettingsProfileToFile: vi.fn(async () => Result.succeed(null)),
  importSettingsProfile: vi.fn(),
  previewSettingsProfileImport: vi.fn(),
}));

vi.mock("@/lib/platform/save-dialog", () => ({
  showSaveDialog: vi.fn(async () => "/tmp/ultra-rss-reader-settings-profile.json"),
}));

const emptyImport = Result.succeed({
  accounts_created: 0,
  accounts_updated: 0,
  preferences_imported: 0,
  preferences_skipped: 0,
  tags_created: 0,
  tags_updated: 0,
  mute_keywords_created: 0,
  mute_keywords_skipped: 0,
});

const profileFile = () => new File(['{"version":1}'], "profile.json");

type Controller = ReturnType<typeof useSettingsProfileController>;

function renderProfileController({
  showToast = vi.fn(),
  setSettingsLoading = vi.fn(),
}: {
  showToast?: (message: string | ToastData) => void;
  setSettingsLoading?: (loading: boolean) => void;
} = {}) {
  return renderHook(() =>
    useSettingsProfileController({
      t: ((key: string, options?: Record<string, string | number>) =>
        options?.message === undefined ? key : `${key}: ${options.message}`) as never,
      showToast,
      setSettingsLoading,
    }),
  );
}

async function confirmImport(controller: Controller, file: File = profileFile()) {
  await act(async () => {
    await controller.handleImportSettingsProfileFile(file);
  });
  await act(async () => {
    void useUiStore.getState().confirmDialog.onConfirm?.();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useUiStore.getState().closeConfirm();
  vi.mocked(exportSettingsProfileToFile).mockResolvedValue(Result.succeed(null));
  vi.mocked(showSaveDialog).mockResolvedValue("/tmp/ultra-rss-reader-settings-profile.json");
  vi.mocked(importSettingsProfile).mockResolvedValue(emptyImport);
  vi.mocked(previewSettingsProfileImport).mockResolvedValue(emptyImport);
});

describe("useSettingsProfileController", () => {
  it("exports a settings profile to the selected JSON file and blocks duplicate profile actions", async () => {
    const exportResult = createDeferred<Awaited<ReturnType<typeof exportSettingsProfileToFile>>>();
    vi.mocked(exportSettingsProfileToFile).mockReturnValue(exportResult.promise);
    const showToast = vi.fn();
    const { result } = renderProfileController({ showToast });

    void act(() => {
      void result.current.handleExportSettingsProfile();
    });
    await waitFor(() => {
      expect(result.current.exporting).toBe(true);
    });
    await act(async () => {
      await result.current.handleImportSettingsProfileFile(new File(["{}"], "profile.json"));
    });
    expect(previewSettingsProfileImport).not.toHaveBeenCalled();

    await act(async () => {
      exportResult.resolve(Result.succeed(null));
    });
    await waitFor(() => {
      expect(result.current.exporting).toBe(false);
    });

    expect(exportSettingsProfileToFile).toHaveBeenCalledTimes(1);
    expect(showSaveDialog).toHaveBeenCalledWith({
      defaultPath: "ultra-rss-reader-settings-profile.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    expect(exportSettingsProfileToFile).toHaveBeenCalledWith("/tmp/ultra-rss-reader-settings-profile.json");
    expect(showToast).toHaveBeenCalledWith("data.settings_profile_export_success");
  });

  it("does not export a settings profile when the save dialog is canceled", async () => {
    vi.mocked(showSaveDialog).mockResolvedValue(null);
    const showToast = vi.fn();
    const { result } = renderProfileController({ showToast });

    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });

    expect(showSaveDialog).toHaveBeenCalledTimes(1);
    expect(exportSettingsProfileToFile).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith({ message: "data.settings_profile_export_canceled", severity: "info" });
    expect(result.current.actionFailures.exportProfile).toBeNull();
  });

  it("reports merged counts after importing a confirmed settings profile", async () => {
    const mergeCounts = Result.succeed({
      accounts_created: 1,
      accounts_updated: 2,
      preferences_imported: 3,
      preferences_skipped: 4,
      tags_created: 5,
      tags_updated: 6,
      mute_keywords_created: 7,
      mute_keywords_skipped: 8,
    });
    vi.mocked(importSettingsProfile).mockResolvedValue(mergeCounts);
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useSettingsProfileController({
        t: ((key: string, options?: Record<string, number>) =>
          key === "data.settings_profile_import_success"
            ? `Imported ${options?.accountsCreated}/${options?.preferencesImported}/${options?.muteKeywordsSkipped}`
            : key) as never,
        showToast,
      }),
    );

    await confirmImport(result.current);

    expect(importSettingsProfile).toHaveBeenCalledWith('{"version":1}');
    expect(showToast).toHaveBeenCalledWith("Imported 1/3/8");
  });

  it("rejects oversized settings profile files before reading them", async () => {
    const file = new File(["a".repeat(SETTINGS_PROFILE_IMPORT_MAX_BYTES + 1)], "profile.json");
    const readFile = vi.spyOn(file, "text");
    const showToast = vi.fn();
    const { result } = renderProfileController({ showToast });

    await act(async () => {
      await result.current.handleImportSettingsProfileFile(file);
    });

    expect(readFile).not.toHaveBeenCalled();
    expect(importSettingsProfile).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "data.settings_profile_import_failed: data.settings_profile_import_too_large",
        severity: "error",
      }),
    );
    expect(result.current.importing).toBe(false);
  });

  it.each([
    {
      operation: "exportProfile",
      failureKey: "data.settings_profile_export_failed",
      run: (controller: Controller) => controller.handleExportSettingsProfile(),
      failOnce: (error: { type: "UserVisible"; message: string }) =>
        vi.mocked(exportSettingsProfileToFile).mockResolvedValueOnce(Result.fail(error)),
      rejectOnce: (error: Error) => vi.mocked(exportSettingsProfileToFile).mockRejectedValueOnce(error),
      succeedOnce: () => vi.mocked(exportSettingsProfileToFile).mockResolvedValueOnce(Result.succeed(null)),
    },
    {
      operation: "importProfile",
      failureKey: "data.settings_profile_import_failed",
      run: (controller: Controller) => confirmImport(controller),
      failOnce: (error: { type: "UserVisible"; message: string }) =>
        vi.mocked(importSettingsProfile).mockResolvedValueOnce(Result.fail(error)),
      rejectOnce: (error: Error) => vi.mocked(importSettingsProfile).mockRejectedValueOnce(error),
      succeedOnce: () => vi.mocked(importSettingsProfile).mockResolvedValueOnce(emptyImport),
    },
  ] as const)(
    "keeps a $operation failure result in actionFailures and the toast",
    async ({ operation, failureKey, run, failOnce }) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      failOnce({ type: "UserVisible", message: "disk is read-only" });
      const showToast = vi.fn();
      const { result } = renderProfileController({ showToast });

      await act(async () => {
        await run(result.current);
      });

      const expected = `${failureKey}: disk is read-only`;
      expect(result.current.actionFailures[operation]).toBe(expected);
      expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expected, severity: "error" }));
    },
  );

  it("keeps a thrown export failure in actionFailures and the toast", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(exportSettingsProfileToFile).mockRejectedValueOnce(new Error("bridge closed"));
    const showToast = vi.fn();
    const { result } = renderProfileController({ showToast });

    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });

    expect(result.current.actionFailures.exportProfile).toBe("data.settings_profile_export_failed: bridge closed");
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "data.settings_profile_export_failed: bridge closed", severity: "error" }),
    );
  });

  it("clears a failure when the same operation is retried", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(exportSettingsProfileToFile).mockResolvedValueOnce(
      Result.fail({ type: "UserVisible", message: "disk is read-only" }),
    );
    const { result } = renderProfileController();
    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });
    expect(result.current.actionFailures.exportProfile).not.toBeNull();

    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });

    expect(result.current.actionFailures.exportProfile).toBeNull();
  });

  it("shows no export failure when the save location picker is canceled after an earlier failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(exportSettingsProfileToFile).mockResolvedValueOnce(
      Result.fail({ type: "UserVisible", message: "permission denied" }),
    );
    const showToast = vi.fn();
    const { result } = renderProfileController({ showToast });
    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });
    expect(result.current.actionFailures.exportProfile).not.toBeNull();
    showToast.mockClear();

    vi.mocked(showSaveDialog).mockResolvedValueOnce(null);
    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });

    expect(result.current.actionFailures.exportProfile).toBeNull();
    expect(showToast).toHaveBeenCalledWith({ message: "data.settings_profile_export_canceled", severity: "info" });
  });

  it("tells the user in their language that an oversized settings file is too large to import", async () => {
    const file = new File(["a".repeat(SETTINGS_PROFILE_IMPORT_MAX_BYTES + 1)], "profile.json");
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useSettingsProfileController({
        t: ((key: string, options?: Record<string, string>) => {
          if (key === "data.settings_profile_import_too_large") {
            return `too large (max ${options?.max})`;
          }
          return options?.message === undefined ? key : `${key}: ${options.message}`;
        }) as never,
        showToast,
      }),
    );

    await act(async () => {
      await result.current.handleImportSettingsProfileFile(file);
    });

    const expected = "data.settings_profile_import_failed: too large (max 1.0 MiB)";
    expect(result.current.actionFailures.importProfile).toBe(expected);
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expected, severity: "error" }));
    expect(importSettingsProfile).not.toHaveBeenCalled();
  });

  it("stops the settings profile import when the panel unmounts while the file is being read", async () => {
    const fileRead = createDeferred<string>();
    const file = profileFile();
    vi.spyOn(file, "text").mockReturnValue(fileRead.promise);
    const showToast = vi.fn();
    const { result, unmount } = renderProfileController({ showToast });

    let importing = Promise.resolve();
    await act(async () => {
      importing = result.current.handleImportSettingsProfileFile(file);
    });
    unmount();

    await act(async () => {
      fileRead.resolve('{"version":1}');
      await importing;
    });

    expect(previewSettingsProfileImport).not.toHaveBeenCalled();
    expect(importSettingsProfile).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });
});
