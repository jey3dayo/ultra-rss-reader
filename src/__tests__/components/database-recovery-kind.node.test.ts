import { describe, expect, it } from "vite-plus/test";
import { type AppError, parseAppErrorOrNull } from "@/api/schemas/error";
import { classifyDatabaseRuntimeRecoverySurface } from "@/components/settings/hooks/recovery";

describe("database recovery IPC kinds", () => {
  it.each<{
    kind: NonNullable<AppError["kind"]>;
    operation: "read" | "write";
    expected: string;
  }>([
    { kind: "database_locked", operation: "read", expected: "locked" },
    { kind: "database_permission_denied", operation: "write", expected: "permission_denied" },
    { kind: "database_disk_full", operation: "write", expected: "disk_full" },
    { kind: "database_corrupt", operation: "read", expected: "read_corruption" },
    { kind: "database_corrupt", operation: "write", expected: "write_corruption" },
    { kind: "database_migration_failed", operation: "write", expected: "migration_failed" },
  ])("uses $kind for a $operation even if the message says otherwise", ({ kind, operation, expected }) => {
    const error = { type: "UserVisible", kind, message: "Migration error: failed migration" } satisfies AppError;

    expect(classifyDatabaseRuntimeRecoverySurface(error, operation)?.failureKind).toBe(expected);
  });

  it("keeps a busy maintenance guard out of database storage recovery", () => {
    const error = {
      type: "UserVisible",
      kind: "database_maintenance_busy",
      message: "Database is busy",
    } satisfies AppError;

    expect(classifyDatabaseRuntimeRecoverySurface(error, "write")).toBeNull();
  });

  it("distinguishes a moved database file from write permission errors with the same message", () => {
    const error = { type: "UserVisible", message: "attempt to write a readonly database" };
    const moved = parseAppErrorOrNull({ ...error, kind: "database_file_moved" });
    const denied = parseAppErrorOrNull({ ...error, kind: "database_permission_denied" });

    expect(moved?.kind).toBe("database_file_moved");
    expect(moved && classifyDatabaseRuntimeRecoverySurface(moved, "write")?.actions).toEqual([
      "preserve_backup_and_restart",
    ]);
    expect(denied && classifyDatabaseRuntimeRecoverySurface(denied, "write")?.actions).toEqual([
      "check_os_permissions",
    ]);
  });
});
