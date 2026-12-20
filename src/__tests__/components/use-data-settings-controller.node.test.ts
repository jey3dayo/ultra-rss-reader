import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { parse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseInfoDtoSchema } from "@/api/schemas/database-info";
import { backupDatabase, getDatabaseInfo, openLogDir, vacuumDatabase } from "@/api/tauri-commands";
import { classifyDatabaseRuntimeRecoverySurface, formatBytes } from "@/components/settings/hooks/recovery";
import { useDataSettingsController } from "@/components/settings/hooks/use-data-settings-controller";
import type { ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

afterEach(() => {
  cleanup();
});

vi.mock("@/api/tauri-commands", () => ({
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
  vacuumDatabase: vi.fn(async () =>
    Result.succeed({
      db_size_bytes: 512,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: 512,
    }),
  ),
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
  type FailureOperation = "vacuum" | "backup" | "openLogDir";
  const infoSuccess = (size: number) =>
    Result.succeed({
      db_size_bytes: size,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: size,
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
});

describe("useDataSettingsController stale results and overlapping actions", () => {
  type DatabaseInfoResult = Awaited<ReturnType<typeof getDatabaseInfo>>;
  type VacuumResult = Awaited<ReturnType<typeof vacuumDatabase>>;
  type BackupResult = Awaited<ReturnType<typeof backupDatabase>>;

  const infoResult = (size: number) =>
    Result.succeed({
      db_size_bytes: size,
      wal_size_bytes: 0,
      shm_size_bytes: 0,
      total_size_bytes: size,
    });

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
