import type { AppError } from "@/api/tauri-commands";
import {
  BYTES_PER_KIBIBYTE,
  BYTES_PER_MEBIBYTE,
  DATA_SIZE_FRACTION_DIGITS,
  DATA_SIZE_UNIT_LABELS,
} from "@/constants/data-size";
import { logRuntimeDiagnostic } from "@/lib/runtime/diagnostics";

export type DatabaseSizeStatus = "loading" | "ready" | "error";

type DatabaseRuntimeFailureKind =
  | "read_corruption"
  | "write_corruption"
  | "migration_failed"
  | "downgrade_blocked"
  | "locked"
  | "permission_denied"
  | "file_moved"
  | "disk_full";

type DatabaseRuntimeRecoveryMode =
  | "read_only_degraded"
  | "startup_blocked"
  | "retry_when_idle"
  | "user_permission_fix"
  | "restart_required"
  | "free_disk_space";

type DatabaseRuntimeRecoveryAction =
  | "run_integrity_check"
  | "restore_backup"
  | "preserve_backup_and_restart"
  | "retry"
  | "check_os_permissions"
  | "free_disk_space";

type DatabaseRecoveryActionSafety = "read_only" | "requires_dry_run" | "requires_explicit_confirmation";

export type DatabaseRuntimeRecoverySurface = {
  failureKind: DatabaseRuntimeFailureKind;
  mode: DatabaseRuntimeRecoveryMode;
  actions: readonly DatabaseRuntimeRecoveryAction[];
  actionSafety: readonly DatabaseRecoveryActionSafety[];
  diagnosticsIdRequired: true;
};

type DatabaseRuntimeOperation = "read" | "write";

function databaseRecoveryKind({ kind, message }: AppError): AppError["kind"] | "downgrade_blocked" {
  if (kind !== undefined) return kind;
  if (/newer than this application supports|downgrade startup is blocked/i.test(message)) return "downgrade_blocked";
  if (/migration error|migration failed|failed migration|schema_version/i.test(message)) {
    return "database_migration_failed";
  }
  if (/\b(database is )?(busy|locked)\b/i.test(message)) return "database_locked";
  if (/permission denied|access denied|readonly database|read-only database/i.test(message)) {
    return "database_permission_denied";
  }
  if (/disk full|database or disk is full|no space left/i.test(message)) return "database_disk_full";
  if (/corrupt|malformed|not a database/i.test(message)) return "database_corrupt";
  return undefined;
}

export function classifyDatabaseRuntimeRecoverySurface(
  error: AppError,
  operation: DatabaseRuntimeOperation,
): DatabaseRuntimeRecoverySurface | null {
  const kind = databaseRecoveryKind(error);
  switch (kind) {
    case "downgrade_blocked":
    case "database_migration_failed":
      return {
        failureKind: kind === "downgrade_blocked" ? "downgrade_blocked" : "migration_failed",
        mode: "startup_blocked",
        actions: ["preserve_backup_and_restart", "restore_backup"],
        actionSafety: ["read_only", "requires_explicit_confirmation"],
        diagnosticsIdRequired: true,
      };
    case "database_locked":
      return {
        failureKind: "locked",
        mode: "retry_when_idle",
        actions: ["retry"],
        actionSafety: ["read_only"],
        diagnosticsIdRequired: true,
      };
    case "database_permission_denied":
      return {
        failureKind: "permission_denied",
        mode: "user_permission_fix",
        actions: ["check_os_permissions"],
        actionSafety: ["read_only"],
        diagnosticsIdRequired: true,
      };
    case "database_file_moved":
      return {
        failureKind: "file_moved",
        mode: "restart_required",
        actions: ["preserve_backup_and_restart"],
        actionSafety: ["read_only"],
        diagnosticsIdRequired: true,
      };
    case "database_disk_full":
      return {
        failureKind: "disk_full",
        mode: "free_disk_space",
        actions: ["free_disk_space"],
        actionSafety: ["read_only"],
        diagnosticsIdRequired: true,
      };
    case "database_corrupt":
      return {
        failureKind: operation === "read" ? "read_corruption" : "write_corruption",
        mode: "read_only_degraded",
        actions: ["run_integrity_check", "restore_backup"],
        actionSafety: ["read_only", "requires_explicit_confirmation"],
        diagnosticsIdRequired: true,
      };
    default:
      return null;
  }
}

export function logDatabaseRuntimeRecoverySurface(
  recoverySurface: DatabaseRuntimeRecoverySurface | null,
  operation: DatabaseRuntimeOperation,
  error: AppError,
): void {
  if (recoverySurface === null) {
    return;
  }
  logRuntimeDiagnostic("database-runtime-recovery", "Database runtime recovery surface detected", {
    operation,
    failureKind: recoverySurface.failureKind,
    mode: recoverySurface.mode,
    actions: recoverySurface.actions,
    diagnosticsIdRequired: recoverySurface.diagnosticsIdRequired,
    message: error.message,
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return `0 ${DATA_SIZE_UNIT_LABELS.byte}`;
  }
  if (bytes < BYTES_PER_KIBIBYTE) {
    return `${bytes} ${DATA_SIZE_UNIT_LABELS.byte}`;
  }
  if (bytes < BYTES_PER_MEBIBYTE) {
    return `${(bytes / BYTES_PER_KIBIBYTE).toFixed(DATA_SIZE_FRACTION_DIGITS)} ${DATA_SIZE_UNIT_LABELS.kibibyte}`;
  }
  return `${(bytes / BYTES_PER_MEBIBYTE).toFixed(DATA_SIZE_FRACTION_DIGITS)} ${DATA_SIZE_UNIT_LABELS.mebibyte}`;
}
