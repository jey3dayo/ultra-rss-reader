import { nullable } from "valibot";
import {
  BooleanResponseSchema,
  type CredentialStorageKind,
  CredentialStorageSchema,
  DatabaseInfoDtoSchema,
  DevRuntimeOptionsSchema,
  getReleaseHistoryArgs,
  getReleaseNotesArgs,
  NotificationHistoryListSchema,
  NullResponseSchema,
  PlatformInfoSchema,
  type ReadDiagnosticEventArgs,
  type RecordNotificationHistoryEntryArgs,
  ReleaseHistoryDtoSchema,
  ReleaseNotesDtoSchema,
  recordNotificationHistoryEntryArgs,
  recordReadDiagnosticsBatchArgs,
  setCredentialStorageArgs,
  UpdateInfoDtoSchema,
} from "@/api/schemas";
import { downloadUpdateArgs } from "@/api/schemas/update-info";
import { safeInvoke } from "./runtime";

export const getPlatformInfo = () => safeInvoke("get_platform_info", { response: PlatformInfoSchema });
export const getCredentialStorage = () => safeInvoke("get_credential_storage", { response: CredentialStorageSchema });
export const setCredentialStorage = (storage: CredentialStorageKind) =>
  safeInvoke(
    "set_credential_storage",
    { response: CredentialStorageSchema, args: setCredentialStorageArgs },
    { storage },
  );
export const getDevRuntimeOptions = () => safeInvoke("get_dev_runtime_options", { response: DevRuntimeOptionsSchema });
export const resetOversizedDevCredentialsStore = () =>
  safeInvoke("reset_oversized_dev_credentials_store", {
    response: BooleanResponseSchema,
  });

export const checkForUpdate = () => safeInvoke("check_for_update", { response: nullable(UpdateInfoDtoSchema) });

export const getReleaseHistory = (page: number) =>
  safeInvoke("get_release_history", { response: ReleaseHistoryDtoSchema, args: getReleaseHistoryArgs }, { page });

export const getReleaseNotes = (version: string) =>
  safeInvoke("get_release_notes", { response: ReleaseNotesDtoSchema, args: getReleaseNotesArgs }, { version });

export const downloadUpdate = (candidateId: string, review: boolean, language: "ja" | "en") =>
  safeInvoke(
    "download_update",
    { response: BooleanResponseSchema, args: downloadUpdateArgs },
    { candidateId, review, language },
  );

export const restartApp = () => safeInvoke("restart_app", { response: NullResponseSchema });

export const getDatabaseInfo = () => safeInvoke("get_database_info", { response: DatabaseInfoDtoSchema });

export const vacuumDatabase = () => safeInvoke("vacuum_database", { response: DatabaseInfoDtoSchema });

export const backupDatabase = () => safeInvoke("backup_database", { response: NullResponseSchema });

export const openLogDir = () => safeInvoke("open_log_dir", { response: NullResponseSchema });

export const recordNotificationHistoryEntry = (entry: RecordNotificationHistoryEntryArgs) =>
  safeInvoke(
    "record_notification_history_entry",
    { response: NullResponseSchema, args: recordNotificationHistoryEntryArgs },
    entry,
  );

export const listNotificationHistory = () =>
  safeInvoke("list_notification_history", { response: NotificationHistoryListSchema });

export const clearNotificationHistory = () =>
  safeInvoke("clear_notification_history", { response: NullResponseSchema });

// Read-state diagnostics (see src/components/reader/hooks/article/read-state-diagnostics.ts)
export const recordReadDiagnosticsBatch = (events: readonly ReadDiagnosticEventArgs[], droppedCount: number) =>
  safeInvoke(
    "record_read_diagnostics_batch",
    { response: NullResponseSchema, args: recordReadDiagnosticsBatchArgs },
    { events: [...events], droppedCount },
  );
