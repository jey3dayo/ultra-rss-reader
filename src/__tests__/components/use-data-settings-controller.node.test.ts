import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { parse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_PROFILE_IMPORT_MAX_BYTES } from "@/api/schemas/commands/settings-profile";
import { DatabaseInfoDtoSchema } from "@/api/schemas/database-info";
import {
  backupDatabase,
  exportSettingsProfileToFile,
  getDatabaseInfo,
  importSettingsProfile,
  openLogDir,
  previewSettingsProfileImport,
  vacuumDatabase,
} from "@/api/tauri-commands";
import { classifyDatabaseRuntimeRecoverySurface, formatBytes } from "@/components/settings/hooks/recovery";
import { useDataSettingsController } from "@/components/settings/hooks/use-data-settings-controller";
import { showSaveDialog } from "@/lib/platform/save-dialog";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

afterEach(() => {
  cleanup();
});

vi.mock("@/api/tauri-commands", () => ({
  exportSettingsProfileToFile: vi.fn(async () => Result.succeed(null)),
  getDatabaseInfo: vi.fn(async () =>
    Result.succeed({
      db_size_bytes: 1024,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: 1024,
    }),
  ),
  openLogDir: vi.fn(async () => Result.succeed(null)),
  backupDatabase: vi.fn(async () => Result.succeed(null)),
  importSettingsProfile: vi.fn(),
  previewSettingsProfileImport: vi.fn(),
  vacuumDatabase: vi.fn(async () =>
    Result.succeed({
      db_size_bytes: 512,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: 512,
    }),
  ),
}));

vi.mock("@/lib/platform/save-dialog", () => ({
  showSaveDialog: vi.fn(async () => "/tmp/ultra-rss-reader-settings-profile.json"),
}));

beforeEach(() => {
  vi.clearAllMocks();
  useUiStore.getState().closeConfirm();
  vi.mocked(getDatabaseInfo).mockResolvedValue(
    Result.succeed({
      db_size_bytes: 1024,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: 1024,
    }),
  );
  vi.mocked(exportSettingsProfileToFile).mockResolvedValue(Result.succeed(null));
  vi.mocked(showSaveDialog).mockResolvedValue("/tmp/ultra-rss-reader-settings-profile.json");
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
  vi.mocked(importSettingsProfile).mockResolvedValue(emptyImport);
  vi.mocked(previewSettingsProfileImport).mockResolvedValue(emptyImport);
});

describe("formatBytes", () => {
  it("formats byte, kibibyte, and mebibyte values for data settings", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KiB");
    expect(formatBytes(1536)).toBe("1.5 KiB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MiB");
  });

  it("falls back to 0 B for invalid database size DTO values", () => {
    expect(formatBytes(-1)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe("0 B");
  });
});

describe("classifyDatabaseRuntimeRecoverySurface", () => {
  it("maps migration and downgrade startup failures to blocked recovery surfaces", () => {
    expect(
      classifyDatabaseRuntimeRecoverySurface(
        {
          type: "UserVisible",
          message: "Migration error: Migration failed: duplicate column",
        },
        "read",
      ),
    ).toEqual({
      failureKind: "migration_failed",
      mode: "startup_blocked",
      actions: ["preserve_backup_and_restart", "restore_backup"],
      actionSafety: ["read_only", "requires_explicit_confirmation"],
      diagnosticsIdRequired: true,
    });
    expect(
      classifyDatabaseRuntimeRecoverySurface(
        {
          type: "UserVisible",
          message:
            "Database schema version 19 is newer than this application supports (v18). Downgrade startup is blocked.",
        },
        "read",
      )?.failureKind,
    ).toBe("downgrade_blocked");
  });

  it("maps runtime database failures to recovery categories and user actions", () => {
    expect(
      classifyDatabaseRuntimeRecoverySurface(
        { type: "UserVisible", message: "database disk image is malformed" },
        "read",
      ),
    ).toEqual({
      failureKind: "read_corruption",
      mode: "read_only_degraded",
      actions: ["run_integrity_check", "restore_backup"],
      actionSafety: ["read_only", "requires_explicit_confirmation"],
      diagnosticsIdRequired: true,
    });
    expect(
      classifyDatabaseRuntimeRecoverySurface(
        {
          type: "UserVisible",
          message: "SQLITE_CORRUPT: database disk image is malformed",
        },
        "write",
      )?.failureKind,
    ).toBe("write_corruption");
    expect(
      classifyDatabaseRuntimeRecoverySurface({ type: "UserVisible", message: "Database is busy" }, "read"),
    ).toMatchObject({
      failureKind: "locked",
      mode: "retry_when_idle",
      actions: ["retry"],
    });
    expect(
      classifyDatabaseRuntimeRecoverySurface({ type: "UserVisible", message: "permission denied" }, "read"),
    ).toMatchObject({
      failureKind: "permission_denied",
      mode: "user_permission_fix",
      actions: ["check_os_permissions"],
    });
    expect(
      classifyDatabaseRuntimeRecoverySurface({ type: "UserVisible", message: "database or disk is full" }, "write"),
    ).toMatchObject({
      failureKind: "disk_full",
      mode: "free_disk_space",
      actions: ["free_disk_space"],
    });
  });

  it("leaves unrelated command failures out of the database recovery surface", () => {
    expect(
      classifyDatabaseRuntimeRecoverySurface({ type: "UserVisible", message: "Account not found" }, "read"),
    ).toBeNull();
  });
});

describe("useDataSettingsController", () => {
  const renderDataSettingsController = ({
    setSettingsLoading = vi.fn(),
    showToast = vi.fn(),
  }: {
    setSettingsLoading?: (loading: boolean) => void;
    showToast?: (message: string | ToastData) => void;
  } = {}) =>
    renderHook(() =>
      useDataSettingsController({
        t: ((key: string) => key) as never,
        showToast,
        setSettingsLoading,
      }),
    );

  it("reports loading and ready database size states without using placeholder text as state", async () => {
    const { result } = renderDataSettingsController();

    expect(result.current.databaseSizeStatus).toBe("loading");
    expect(result.current.databaseSizeValue).toBe("");

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    expect(result.current.databaseSizeValue).toBe("1.0 KiB");
  });

  it("uses schema-validated total size including WAL and SHM for display and vacuum saved copy", async () => {
    const initialInfo = parse(DatabaseInfoDtoSchema, {
      db_size_bytes: 1024,
      wal_size_bytes: 256,
      shm_size_bytes: 128,
      total_size_bytes: 1408,
    });
    const vacuumedInfo = parse(DatabaseInfoDtoSchema, {
      db_size_bytes: 768,
      wal_size_bytes: 256,
      shm_size_bytes: 0,
      total_size_bytes: 1024,
    });
    vi.mocked(getDatabaseInfo).mockResolvedValue(Result.succeed(initialInfo));
    vi.mocked(vacuumDatabase).mockResolvedValue(Result.succeed(vacuumedInfo));
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useDataSettingsController({
        t: ((key: string, options?: { saved?: string }) =>
          key === "data.vacuum_success" ? `Saved ${options?.saved ?? ""}` : key) as never,
        showToast,
      }),
    );

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });
    expect(result.current.databaseSizeValue).toBe("1.4 KiB");

    await act(async () => {
      await result.current.handleVacuum();
    });

    expect(result.current.databaseSizeValue).toBe("1.0 KiB");
    expect(showToast).toHaveBeenCalledWith("Saved -384 B");
  });

  it("clamps vacuum saved copy when the database grows after cleanup", async () => {
    const initialInfo = parse(DatabaseInfoDtoSchema, {
      db_size_bytes: 1024,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: 1024,
    });
    const vacuumedInfo = parse(DatabaseInfoDtoSchema, {
      db_size_bytes: 2048,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: 2048,
    });
    vi.mocked(getDatabaseInfo).mockResolvedValue(Result.succeed(initialInfo));
    vi.mocked(vacuumDatabase).mockResolvedValue(Result.succeed(vacuumedInfo));
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useDataSettingsController({
        t: ((key: string, options?: { saved?: string }) =>
          key === "data.vacuum_success" ? `Saved ${options?.saved ?? ""}` : key) as never,
        showToast,
      }),
    );

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      await result.current.handleVacuum();
    });

    expect(result.current.databaseSizeValue).toBe("2.0 KiB");
    expect(showToast).toHaveBeenCalledWith("Saved 0 B");
  });

  it("shows a success toast and clears busy state after a manual database backup", async () => {
    vi.mocked(backupDatabase).mockResolvedValue(Result.succeed(null));
    const showToast = vi.fn();
    const { result } = renderDataSettingsController({ showToast });

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      await result.current.handleBackupDatabase();
    });

    expect(backupDatabase).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("data.backup_success");
    expect(result.current.backingUp).toBe(false);
  });

  it("surfaces a failure toast and recovery surface when a manual database backup fails", async () => {
    vi.mocked(backupDatabase).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "no space left on device",
      }),
    );
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const showToast = vi.fn();
    const { result } = renderDataSettingsController({ showToast });

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      await result.current.handleBackupDatabase();
    });

    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "data.backup_failed", severity: "error" }),
    );
    expect(result.current.databaseRuntimeRecoverySurface).toMatchObject({
      failureKind: "disk_full",
      mode: "free_disk_space",
    });
    expect(result.current.backingUp).toBe(false);
    consoleWarn.mockRestore();
    consoleError.mockRestore();
  });

  it("exports settings profile to a selected JSON file and blocks duplicate profile actions", async () => {
    let resolveExport: (value: ReturnType<typeof Result.succeed<null>>) => void = () => undefined;
    vi.mocked(exportSettingsProfileToFile).mockReturnValue(
      new Promise((resolve) => {
        resolveExport = resolve;
      }),
    );
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useDataSettingsController({
        t: ((key: string) => key) as never,
        showToast,
      }),
    );

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    void act(() => {
      void result.current.handleExportSettingsProfile();
    });
    await waitFor(() => {
      expect(result.current.exportingSettingsProfile).toBe(true);
    });
    await act(async () => {
      await result.current.handleImportSettingsProfileFile(new File(["{}"], "profile.json"));
    });
    expect(importSettingsProfile).not.toHaveBeenCalled();

    await act(async () => {
      resolveExport(Result.succeed(null));
    });
    await waitFor(() => {
      expect(result.current.exportingSettingsProfile).toBe(false);
    });

    expect(exportSettingsProfileToFile).toHaveBeenCalledTimes(1);
    expect(showSaveDialog).toHaveBeenCalledWith({
      defaultPath: "ultra-rss-reader-settings-profile.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    expect(exportSettingsProfileToFile).toHaveBeenCalledWith("/tmp/ultra-rss-reader-settings-profile.json");
    expect(showToast).toHaveBeenCalledWith("data.settings_profile_export_success");
  });

  it("does not export settings profile when the save dialog is canceled", async () => {
    vi.mocked(showSaveDialog).mockResolvedValue(null);
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useDataSettingsController({
        t: ((key: string) => key) as never,
        showToast,
      }),
    );

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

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
      useDataSettingsController({
        t: ((key: string, options?: Record<string, number>) =>
          key === "data.settings_profile_import_success"
            ? `Imported ${options?.accountsCreated}/${options?.preferencesImported}/${options?.muteKeywordsSkipped}`
            : key) as never,
        showToast,
      }),
    );

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      await result.current.handleImportSettingsProfileFile(new File(['{"version":1}'], "profile.json"));
    });

    await act(async () => {
      await useUiStore.getState().confirmDialog.onConfirm?.();
    });

    expect(importSettingsProfile).toHaveBeenCalledWith('{"version":1}');
    expect(showToast).toHaveBeenCalledWith("Imported 1/3/8");
  });

  it("rejects oversized settings profile files before reading them", async () => {
    const file = new File(["a".repeat(SETTINGS_PROFILE_IMPORT_MAX_BYTES + 1)], "profile.json");
    const readFile = vi.spyOn(file, "text");
    const showToast = vi.fn();
    const { result } = renderDataSettingsController({ showToast });

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      await result.current.handleImportSettingsProfileFile(file);
    });

    expect(readFile).not.toHaveBeenCalled();
    expect(importSettingsProfile).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "data.settings_profile_import_failed", severity: "error" }),
    );
    expect(result.current.importingSettingsProfile).toBe(false);
  });

  it("exposes write corruption from vacuum as runtime recovery surface", async () => {
    const initialInfo = parse(DatabaseInfoDtoSchema, {
      db_size_bytes: 1024,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: 1024,
    });
    vi.mocked(getDatabaseInfo).mockResolvedValue(Result.succeed(initialInfo));
    vi.mocked(vacuumDatabase).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "SQLITE_CORRUPT: database disk image is malformed",
      }),
    );
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const showToast = vi.fn();
    const { result } = renderDataSettingsController({ showToast });

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      await result.current.handleVacuum();
    });

    expect(result.current.databaseRuntimeRecoverySurface).toMatchObject({
      failureKind: "write_corruption",
      mode: "read_only_degraded",
      actions: ["run_integrity_check", "restore_backup"],
    });
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "data.vacuum_failed", severity: "error" }),
    );
    expect(consoleWarn).toHaveBeenCalledWith(
      "Database runtime recovery surface detected",
      expect.objectContaining({
        operation: "write",
        failureKind: "write_corruption",
      }),
    );
    consoleWarn.mockRestore();
    consoleError.mockRestore();
  });

  it("reports database size failures separately from loading", async () => {
    vi.mocked(getDatabaseInfo).mockResolvedValue(Result.fail({ type: "UserVisible", message: "db unavailable" }));

    const { result } = renderDataSettingsController();

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("error");
    });

    expect(result.current.databaseSizeValue).toBe("");
  });

  it("exposes read corruption as runtime recovery surface with diagnostics", async () => {
    vi.mocked(getDatabaseInfo).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "database disk image is malformed",
      }),
    );
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const { result } = renderDataSettingsController();

    await waitFor(() => {
      expect(result.current.databaseRuntimeRecoverySurface?.failureKind).toBe("read_corruption");
    });

    expect(result.current.databaseRuntimeRecoverySurface).toMatchObject({
      mode: "read_only_degraded",
      actions: ["run_integrity_check", "restore_backup"],
      actionSafety: ["read_only", "requires_explicit_confirmation"],
      diagnosticsIdRequired: true,
    });
    expect(consoleWarn).toHaveBeenCalledWith(
      "Database runtime recovery surface detected",
      expect.objectContaining({
        operation: "read",
        failureKind: "read_corruption",
        mode: "read_only_degraded",
      }),
    );
    consoleWarn.mockRestore();
    consoleError.mockRestore();
  });

  it("does not run vacuum while database size is unavailable", async () => {
    vi.mocked(getDatabaseInfo).mockResolvedValue(Result.fail({ type: "UserVisible", message: "db unavailable" }));
    const { result } = renderDataSettingsController();

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("error");
    });

    await act(async () => {
      await result.current.handleVacuum();
    });

    expect(vacuumDatabase).not.toHaveBeenCalled();
  });

  it("delegates log directory opening to the native command", async () => {
    const showToast = vi.fn();
    const { result } = renderDataSettingsController({ showToast });

    await act(async () => {
      await result.current.handleOpenLogDir();
    });

    expect(openLogDir).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("shows non-duplicated copy when opening the log directory fails", async () => {
    vi.mocked(openLogDir).mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "Check OS permissions and try again.",
      }),
    );
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useDataSettingsController({
        t: ((key: string, options?: { message?: string }) =>
          key === "data.open_log_dir_failed"
            ? `Failed to open log directory: ${options?.message ?? ""}`
            : key) as never,
        showToast,
        setSettingsLoading: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.handleOpenLogDir();
    });

    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Failed to open log directory: Check OS permissions and try again.",
        severity: "error",
      }),
    );
    expect(showToast.mock.calls[0]?.[0].message.match(/Failed to open log directory/g)).toHaveLength(1);
  });

  it("tracks log directory pending state and suppresses duplicate data actions", async () => {
    let resolveOpenLogDir: (() => void) | undefined;
    vi.mocked(openLogDir).mockReturnValue(
      new Promise((resolve) => {
        resolveOpenLogDir = () => resolve(Result.succeed(null));
      }),
    );
    const { result } = renderDataSettingsController();

    await act(async () => {
      void result.current.handleOpenLogDir();
    });

    expect(result.current.openingLogDir).toBe(true);

    await act(async () => {
      void result.current.handleOpenLogDir();
      void result.current.handleVacuum();
    });

    expect(openLogDir).toHaveBeenCalledTimes(1);
    expect(vacuumDatabase).not.toHaveBeenCalled();

    await act(async () => {
      resolveOpenLogDir?.();
    });

    expect(result.current.openingLogDir).toBe(false);
  });

  it("suppresses duplicate vacuum commands from the same render closure", async () => {
    let resolveVacuum: (() => void) | undefined;
    vi.mocked(vacuumDatabase).mockReturnValue(
      new Promise((resolve) => {
        resolveVacuum = () =>
          resolve(
            Result.succeed({
              db_size_bytes: 512,
              wal_size_bytes: 0,
              shm_size_bytes: 0,
              total_size_bytes: 512,
            }),
          );
      }),
    );
    const { result } = renderDataSettingsController();

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    const { handleVacuum } = result.current;

    await act(async () => {
      void handleVacuum();
      void handleVacuum();
    });

    expect(vacuumDatabase).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveVacuum?.();
    });
  });

  it("keeps vacuum action in flight across settings close and reopen", async () => {
    let resolveVacuum: (() => void) | undefined;
    vi.mocked(vacuumDatabase).mockReturnValue(
      new Promise((resolve) => {
        resolveVacuum = () =>
          resolve(
            Result.succeed({
              db_size_bytes: 512,
              wal_size_bytes: 0,
              shm_size_bytes: 0,
              total_size_bytes: 512,
            }),
          );
      }),
    );
    const first = renderDataSettingsController();

    await waitFor(() => {
      expect(first.result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      void first.result.current.handleVacuum();
    });

    expect(first.result.current.vacuuming).toBe(true);
    first.unmount();

    const second = renderDataSettingsController();

    expect(second.result.current.vacuuming).toBe(true);

    await act(async () => {
      void second.result.current.handleVacuum();
    });

    expect(vacuumDatabase).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveVacuum?.();
    });

    expect(second.result.current.vacuuming).toBe(false);
  });

  it("refreshes reopened database size after a pending vacuum completes", async () => {
    let resolveFirstDatabaseInfo: ((value: Awaited<ReturnType<typeof getDatabaseInfo>>) => void) | undefined;
    let resolveReopenedDatabaseInfo: ((value: Awaited<ReturnType<typeof getDatabaseInfo>>) => void) | undefined;
    let resolvePostVacuumDatabaseInfo: ((value: Awaited<ReturnType<typeof getDatabaseInfo>>) => void) | undefined;
    let resolveVacuum: (() => void) | undefined;
    vi.mocked(getDatabaseInfo)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirstDatabaseInfo = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveReopenedDatabaseInfo = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolvePostVacuumDatabaseInfo = resolve;
        }),
      );
    vi.mocked(vacuumDatabase).mockReturnValue(
      new Promise((resolve) => {
        resolveVacuum = () =>
          resolve(
            Result.succeed({
              db_size_bytes: 512,
              wal_size_bytes: 0,
              shm_size_bytes: 0,
              total_size_bytes: 512,
            }),
          );
      }),
    );
    const first = renderDataSettingsController();

    await act(async () => {
      resolveFirstDatabaseInfo?.(
        Result.succeed({
          db_size_bytes: 1024,
          wal_size_bytes: 0,
          shm_size_bytes: 0,
          total_size_bytes: 1024,
        }),
      );
    });

    await act(async () => {
      void first.result.current.handleVacuum();
    });

    first.unmount();
    const second = renderDataSettingsController();

    expect(second.result.current.vacuuming).toBe(true);

    await act(async () => {
      resolveReopenedDatabaseInfo?.(
        Result.succeed({
          db_size_bytes: 1024,
          wal_size_bytes: 0,
          shm_size_bytes: 0,
          total_size_bytes: 1024,
        }),
      );
    });

    expect(second.result.current.databaseSizeValue).toBe("1.0 KiB");

    await act(async () => {
      resolveVacuum?.();
    });

    expect(second.result.current.vacuuming).toBe(false);
    expect(getDatabaseInfo).toHaveBeenCalledTimes(3);

    await act(async () => {
      resolvePostVacuumDatabaseInfo?.(
        Result.succeed({
          db_size_bytes: 512,
          wal_size_bytes: 0,
          shm_size_bytes: 0,
          total_size_bytes: 512,
        }),
      );
    });

    expect(second.result.current.databaseSizeValue).toBe("512 B");
  });

  it("does not run vacuum until database size has loaded", async () => {
    let resolveDatabaseInfo: ((value: Awaited<ReturnType<typeof getDatabaseInfo>>) => void) | undefined;
    vi.mocked(getDatabaseInfo).mockReturnValue(
      new Promise((resolve) => {
        resolveDatabaseInfo = resolve;
      }),
    );
    const { result } = renderDataSettingsController();

    await act(async () => {
      await result.current.handleVacuum();
    });

    expect(vacuumDatabase).not.toHaveBeenCalled();
    expect(result.current.databaseSizeStatus).toBe("loading");

    await act(async () => {
      resolveDatabaseInfo?.(
        Result.succeed({
          db_size_bytes: 1024,
          wal_size_bytes: 0,
          shm_size_bytes: 0,
          total_size_bytes: 1024,
        }),
      );
    });

    expect(result.current.databaseSizeStatus).toBe("ready");
    expect(result.current.databaseSizeValue).toBe("1.0 KiB");
  });

  it("suppresses duplicate open log directory commands from the same render closure", async () => {
    let resolveOpenLogDir: (() => void) | undefined;
    vi.mocked(openLogDir).mockReturnValue(
      new Promise((resolve) => {
        resolveOpenLogDir = () => resolve(Result.succeed(null));
      }),
    );
    const { result } = renderDataSettingsController();
    const { handleOpenLogDir } = result.current;

    await act(async () => {
      void handleOpenLogDir();
      void handleOpenLogDir();
    });

    expect(openLogDir).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveOpenLogDir?.();
    });
  });

  it("ignores initial database info resolution after unmount", async () => {
    let resolveDatabaseInfo: ((value: Awaited<ReturnType<typeof getDatabaseInfo>>) => void) | undefined;
    vi.mocked(getDatabaseInfo).mockReturnValue(
      new Promise((resolve) => {
        resolveDatabaseInfo = resolve;
      }),
    );
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { unmount } = renderDataSettingsController();

    unmount();

    await act(async () => {
      resolveDatabaseInfo?.(
        Result.succeed({
          db_size_bytes: 4096,
          wal_size_bytes: 0,
          shm_size_bytes: 0,
          total_size_bytes: 4096,
        }),
      );
    });

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("ignores initial database info rejection after unmount", async () => {
    let rejectDatabaseInfo: ((error: Error) => void) | undefined;
    vi.mocked(getDatabaseInfo).mockReturnValue(
      new Promise((_, reject) => {
        rejectDatabaseInfo = reject;
      }),
    );
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { unmount } = renderDataSettingsController();

    unmount();

    await act(async () => {
      rejectDatabaseInfo?.(new Error("db transport failed"));
    });

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("syncs vacuum loading with settings-wide loading while pending across unmount", async () => {
    let resolveVacuum: (() => void) | undefined;
    vi.mocked(vacuumDatabase).mockReturnValue(
      new Promise((resolve) => {
        resolveVacuum = () =>
          resolve(
            Result.succeed({
              db_size_bytes: 512,
              wal_size_bytes: 0,
              shm_size_bytes: 0,
              total_size_bytes: 512,
            }),
          );
      }),
    );
    const setSettingsLoading = vi.fn();
    const { result, unmount } = renderDataSettingsController({
      setSettingsLoading,
    });

    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      void result.current.handleVacuum();
    });
    expect(result.current.vacuuming).toBe(true);
    expect(setSettingsLoading).toHaveBeenCalledWith(true);

    unmount();

    expect(setSettingsLoading).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveVacuum?.();
    });

    expect(setSettingsLoading).toHaveBeenLastCalledWith(false);
  });

  it("syncs open log loading with settings-wide loading and suppresses post-unmount errors", async () => {
    let rejectOpenLogDir: ((error: Error) => void) | undefined;
    vi.mocked(openLogDir).mockReturnValue(
      new Promise((_, reject) => {
        rejectOpenLogDir = reject;
      }),
    );
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const setSettingsLoading = vi.fn();
    const showToast = vi.fn();
    const { result, unmount } = renderDataSettingsController({
      setSettingsLoading,
      showToast,
    });

    await act(async () => {
      void result.current.handleOpenLogDir();
    });
    expect(result.current.openingLogDir).toBe(true);
    expect(setSettingsLoading).toHaveBeenCalledWith(true);

    unmount();

    expect(setSettingsLoading).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectOpenLogDir?.(new Error("open log failed"));
    });

    expect(setSettingsLoading).toHaveBeenLastCalledWith(false);
    expect(showToast).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

describe("useDataSettingsController action failures", () => {
  type FailureOperation = "vacuum" | "backup" | "openLogDir" | "exportProfile" | "importProfile";

  const profileFile = () => new File(['{"version":1}'], "profile.json");
  const infoSuccess = (size: number) =>
    Result.succeed({
      db_size_bytes: size,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: size,
    });
  const importSuccess = Result.succeed({
    accounts_created: 0,
    accounts_updated: 0,
    preferences_imported: 0,
    preferences_skipped: 0,
    tags_created: 0,
    tags_updated: 0,
    mute_keywords_created: 0,
    mute_keywords_skipped: 0,
  });

  const operations = [
    {
      operation: "vacuum",
      failureKey: "data.vacuum_failed",
      run: (controller) => controller.handleVacuum(),
      failOnce: (error) => vi.mocked(vacuumDatabase).mockResolvedValueOnce(Result.fail(error)),
      rejectOnce: (error) => vi.mocked(vacuumDatabase).mockRejectedValueOnce(error),
      succeedOnce: () => vi.mocked(vacuumDatabase).mockResolvedValueOnce(infoSuccess(512)),
    },
    {
      operation: "backup",
      failureKey: "data.backup_failed",
      run: (controller) => controller.handleBackupDatabase(),
      failOnce: (error) => vi.mocked(backupDatabase).mockResolvedValueOnce(Result.fail(error)),
      rejectOnce: (error) => vi.mocked(backupDatabase).mockRejectedValueOnce(error),
      succeedOnce: () => vi.mocked(backupDatabase).mockResolvedValueOnce(Result.succeed(null)),
    },
    {
      operation: "openLogDir",
      failureKey: "data.open_log_dir_failed",
      run: (controller) => controller.handleOpenLogDir(),
      failOnce: (error) => vi.mocked(openLogDir).mockResolvedValueOnce(Result.fail(error)),
      rejectOnce: (error) => vi.mocked(openLogDir).mockRejectedValueOnce(error),
      succeedOnce: () => vi.mocked(openLogDir).mockResolvedValueOnce(Result.succeed(null)),
    },
    {
      operation: "exportProfile",
      failureKey: "data.settings_profile_export_failed",
      run: (controller) => controller.handleExportSettingsProfile(),
      failOnce: (error) => vi.mocked(exportSettingsProfileToFile).mockResolvedValueOnce(Result.fail(error)),
      rejectOnce: (error) => vi.mocked(exportSettingsProfileToFile).mockRejectedValueOnce(error),
      succeedOnce: () => vi.mocked(exportSettingsProfileToFile).mockResolvedValueOnce(Result.succeed(null)),
    },
    {
      operation: "importProfile",
      failureKey: "data.settings_profile_import_failed",
      run: async (controller) => {
        await controller.handleImportSettingsProfileFile(profileFile());
        await useUiStore.getState().confirmDialog.onConfirm?.();
      },
      failOnce: (error) => vi.mocked(importSettingsProfile).mockResolvedValueOnce(Result.fail(error)),
      rejectOnce: (error) => vi.mocked(importSettingsProfile).mockRejectedValueOnce(error),
      succeedOnce: () => vi.mocked(importSettingsProfile).mockResolvedValueOnce(importSuccess),
    },
  ] satisfies {
    operation: FailureOperation;
    failureKey: string;
    run: (controller: ReturnType<typeof useDataSettingsController>) => Promise<void>;
    failOnce: (error: { type: "UserVisible"; message: string }) => unknown;
    rejectOnce: (error: Error) => unknown;
    succeedOnce: () => unknown;
  }[];

  const renderController = async () => {
    const showToast = vi.fn();
    const rendered = renderHook(() =>
      useDataSettingsController({
        t: ((key: string, options?: Record<string, string>) =>
          options?.message === undefined ? key : `${key}: ${options.message}`) as never,
        showToast,
      }),
    );
    await waitFor(() => {
      expect(rendered.result.current.databaseSizeStatus).toBe("ready");
    });
    return { ...rendered, showToast };
  };

  const noFailures = {
    vacuum: null,
    backup: null,
    openLogDir: null,
    exportProfile: null,
    importProfile: null,
  };

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(operations)("keeps a $operation failure result in actionFailures and the toast", async (op) => {
    op.failOnce({ type: "UserVisible", message: "disk is read-only" });
    const { result, showToast } = await renderController();

    await act(async () => {
      await op.run(result.current);
    });

    const expected = `${op.failureKey}: disk is read-only`;
    expect(result.current.actionFailures).toEqual({ ...noFailures, [op.operation]: expected });
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expected, severity: "error" }));
  });

  it.each(operations)("keeps a thrown $operation failure in actionFailures and the toast", async (op) => {
    op.rejectOnce(new Error("bridge closed"));
    const { result, showToast } = await renderController();

    await act(async () => {
      await op.run(result.current);
    });

    const expected = `${op.failureKey}: bridge closed`;
    expect(result.current.actionFailures).toEqual({ ...noFailures, [op.operation]: expected });
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expected, severity: "error" }));
  });

  it.each(operations)("clears the $operation failure when the operation is retried", async (op) => {
    op.failOnce({ type: "UserVisible", message: "disk is read-only" });
    const { result } = await renderController();
    await act(async () => {
      await op.run(result.current);
    });
    expect(result.current.actionFailures[op.operation]).not.toBeNull();

    op.succeedOnce();
    await act(async () => {
      await op.run(result.current);
    });

    expect(result.current.actionFailures).toEqual(noFailures);
  });

  it("keeps each operation's failure when another operation fails or succeeds afterwards", async () => {
    vi.mocked(backupDatabase).mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "disk is full" }));
    vi.mocked(vacuumDatabase).mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "locked" }));
    vi.mocked(openLogDir).mockResolvedValueOnce(Result.succeed(null));
    const { result } = await renderController();

    await act(async () => {
      await result.current.handleBackupDatabase();
    });
    await act(async () => {
      await result.current.handleVacuum();
    });
    await act(async () => {
      await result.current.handleOpenLogDir();
    });

    expect(result.current.actionFailures).toEqual({
      ...noFailures,
      backup: "data.backup_failed: disk is full",
      vacuum: "data.vacuum_failed: locked",
    });
  });

  it("shows no export failure when the save location picker is canceled after an earlier failure", async () => {
    vi.mocked(exportSettingsProfileToFile).mockResolvedValueOnce(
      Result.fail({ type: "UserVisible", message: "permission denied" }),
    );
    const { result, showToast } = await renderController();
    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });
    expect(result.current.actionFailures.exportProfile).not.toBeNull();
    showToast.mockClear();

    vi.mocked(showSaveDialog).mockResolvedValueOnce(null);
    await act(async () => {
      await result.current.handleExportSettingsProfile();
    });

    expect(result.current.actionFailures).toEqual(noFailures);
    expect(showToast).toHaveBeenCalledWith({ message: "data.settings_profile_export_canceled", severity: "info" });
  });

  it("tells the user in their language that an oversized settings file is too large to import", async () => {
    const file = new File(["a".repeat(SETTINGS_PROFILE_IMPORT_MAX_BYTES + 1)], "profile.json");
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useDataSettingsController({
        t: ((key: string, options?: Record<string, string>) => {
          if (key === "data.settings_profile_import_too_large") {
            return `too large (max ${options?.max})`;
          }
          return options?.message === undefined ? key : `${key}: ${options.message}`;
        }) as never,
        showToast,
      }),
    );
    await waitFor(() => {
      expect(result.current.databaseSizeStatus).toBe("ready");
    });

    await act(async () => {
      await result.current.handleImportSettingsProfileFile(file);
    });

    const expected = "data.settings_profile_import_failed: too large (max 1.0 MiB)";
    expect(result.current.actionFailures.importProfile).toBe(expected);
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expected, severity: "error" }));
    expect(importSettingsProfile).not.toHaveBeenCalled();
  });
});

describe("useDataSettingsController stale results and overlapping actions", () => {
  type DatabaseInfoResult = Awaited<ReturnType<typeof getDatabaseInfo>>;
  type VacuumResult = Awaited<ReturnType<typeof vacuumDatabase>>;
  type BackupResult = Awaited<ReturnType<typeof backupDatabase>>;
  type ProfileImportResult = Awaited<ReturnType<typeof importSettingsProfile>>;

  const infoResult = (size: number) =>
    Result.succeed({
      db_size_bytes: size,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: size,
    });
  const emptyProfileImport = Result.succeed({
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

  const renderController = (options: { reactStrictMode?: boolean } = {}) => {
    const showToast = vi.fn();
    const rendered = renderHook(
      () =>
        useDataSettingsController({
          t: ((key: string) => key) as never,
          showToast,
        }),
      options,
    );
    return { ...rendered, showToast };
  };

  const renderReadyController = async () => {
    const rendered = renderController();
    await waitFor(() => {
      expect(rendered.result.current.databaseSizeStatus).toBe("ready");
    });
    return rendered;
  };

  const openProfileImportConfirm = async (controller: ReturnType<typeof useDataSettingsController>) => {
    await act(async () => {
      await controller.handleImportSettingsProfileFile(profileFile());
    });
  };

  const confirmProfileImport = async () => {
    await act(async () => {
      void useUiStore.getState().confirmDialog.onConfirm?.();
    });
  };

  it("ignores a database size response that a newer refresh has already superseded", async () => {
    const staleInfo = createDeferred<DatabaseInfoResult>();
    const refreshedInfo = createDeferred<DatabaseInfoResult>();
    vi.mocked(getDatabaseInfo).mockReturnValueOnce(staleInfo.promise).mockReturnValueOnce(refreshedInfo.promise);
    const { result } = renderController();

    await openProfileImportConfirm(result.current);
    await confirmProfileImport();

    await act(async () => {
      refreshedInfo.resolve(infoResult(2048));
    });
    expect(result.current.databaseSizeValue).toBe("2.0 KiB");

    await act(async () => {
      staleInfo.resolve(infoResult(1024));
    });
    expect(result.current.databaseSizeValue).toBe("2.0 KiB");
  });

  it("keeps the newest database size when a strict-mode remount requests it again", async () => {
    const firstMountInfo = createDeferred<DatabaseInfoResult>();
    const remountInfo = createDeferred<DatabaseInfoResult>();
    vi.mocked(getDatabaseInfo).mockReturnValueOnce(firstMountInfo.promise).mockReturnValueOnce(remountInfo.promise);
    const { result } = renderController({ reactStrictMode: true });

    await act(async () => {
      remountInfo.resolve(infoResult(2048));
    });
    expect(result.current.databaseSizeValue).toBe("2.0 KiB");

    await act(async () => {
      firstMountInfo.resolve(infoResult(1024));
    });
    expect(result.current.databaseSizeValue).toBe("2.0 KiB");
  });

  it("shows no vacuum result toast when the panel unmounts while vacuum is running", async () => {
    const vacuumResult = createDeferred<VacuumResult>();
    vi.mocked(vacuumDatabase).mockReturnValueOnce(vacuumResult.promise);
    const { result, showToast, unmount } = await renderReadyController();

    await act(async () => {
      void result.current.handleVacuum();
    });
    unmount();

    await act(async () => {
      vacuumResult.resolve(infoResult(512));
    });

    expect(showToast).not.toHaveBeenCalled();
  });

  it("refreshes the database size after importing a confirmed settings profile", async () => {
    vi.mocked(getDatabaseInfo).mockResolvedValueOnce(infoResult(1024)).mockResolvedValueOnce(infoResult(2048));
    const { result } = await renderReadyController();
    expect(result.current.databaseSizeValue).toBe("1.0 KiB");

    await openProfileImportConfirm(result.current);
    await confirmProfileImport();

    await waitFor(() => {
      expect(result.current.databaseSizeValue).toBe("2.0 KiB");
    });
  });

  it("stops the settings profile import when the panel unmounts while the file is being read", async () => {
    const fileRead = createDeferred<string>();
    const file = profileFile();
    vi.spyOn(file, "text").mockReturnValue(fileRead.promise);
    const { result, showToast, unmount } = await renderReadyController();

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

  it("ignores a vacuum result that a newer database size refresh has superseded", async () => {
    const profileImport = createDeferred<ProfileImportResult>();
    const vacuumResult = createDeferred<VacuumResult>();
    vi.mocked(getDatabaseInfo).mockResolvedValueOnce(infoResult(1024)).mockResolvedValueOnce(infoResult(4096));
    vi.mocked(importSettingsProfile).mockReturnValueOnce(profileImport.promise);
    vi.mocked(vacuumDatabase).mockReturnValueOnce(vacuumResult.promise);
    const { result, showToast } = await renderReadyController();

    await openProfileImportConfirm(result.current);
    await confirmProfileImport();
    await act(async () => {
      void result.current.handleVacuum();
    });
    await act(async () => {
      profileImport.resolve(emptyProfileImport);
    });
    expect(result.current.databaseSizeValue).toBe("4.0 KiB");

    await act(async () => {
      vacuumResult.resolve(infoResult(512));
    });

    expect(result.current.databaseSizeValue).toBe("4.0 KiB");
    expect(showToast).not.toHaveBeenCalledWith("data.vacuum_success");
  });

  it("does not start vacuum while a database backup is running", async () => {
    const backup = createDeferred<BackupResult>();
    vi.mocked(backupDatabase).mockReturnValueOnce(backup.promise);
    const { result } = await renderReadyController();

    await act(async () => {
      void result.current.handleBackupDatabase();
    });
    expect(result.current.backingUp).toBe(true);

    await act(async () => {
      await result.current.handleVacuum();
    });
    expect(vacuumDatabase).not.toHaveBeenCalled();

    await act(async () => {
      backup.resolve(Result.succeed(null));
    });
  });

  it("does not start a database backup while a settings profile import is running", async () => {
    const preview = createDeferred<ProfileImportResult>();
    vi.mocked(previewSettingsProfileImport).mockReturnValueOnce(preview.promise);
    const { result } = await renderReadyController();

    await act(async () => {
      void result.current.handleImportSettingsProfileFile(profileFile());
    });
    expect(result.current.importingSettingsProfile).toBe(true);

    await act(async () => {
      await result.current.handleBackupDatabase();
    });
    expect(backupDatabase).not.toHaveBeenCalled();

    await act(async () => {
      preview.resolve(emptyProfileImport);
    });
  });

  it("does not open the log directory while a database backup is running", async () => {
    const backup = createDeferred<BackupResult>();
    vi.mocked(backupDatabase).mockReturnValueOnce(backup.promise);
    const { result } = await renderReadyController();

    await act(async () => {
      void result.current.handleBackupDatabase();
    });
    expect(result.current.backingUp).toBe(true);

    await act(async () => {
      await result.current.handleOpenLogDir();
    });
    expect(openLogDir).not.toHaveBeenCalled();

    await act(async () => {
      backup.resolve(Result.succeed(null));
    });
  });
});
