import {
  BooleanResponseSchema,
  exportOpmlToFileArgs,
  importOpmlArgs,
  NullResponseSchema,
  OpmlExportReceiptSchema,
  OpmlImportResultSchema,
  openSyncFolderArgs,
  revealExportedOpmlArgs,
  SyncResultSchema,
  startupSyncArgs,
  syncAccountArgs,
  syncFeedArgs,
  WakeSyncResultSchema,
} from "@/api/schemas";
import { safeInvoke } from "./runtime";

export const getSyncState = () => safeInvoke("get_sync_state", { response: BooleanResponseSchema });

export const triggerSync = () => safeInvoke("trigger_sync", { response: SyncResultSchema });

export const triggerStartupSync = (preferredAccountId?: string) =>
  safeInvoke(
    "trigger_startup_sync",
    { response: SyncResultSchema, args: startupSyncArgs },
    preferredAccountId === undefined ? undefined : { preferredAccountId },
  );

export const triggerAutomaticSync = () => safeInvoke("trigger_automatic_sync", { response: SyncResultSchema });

export const triggerWakeSync = () => safeInvoke("trigger_wake_sync", { response: WakeSyncResultSchema });

export const syncAccount = (accountId: string, credentialAccess?: "background" | "interactive") =>
  safeInvoke(
    "trigger_sync_account",
    { response: SyncResultSchema, args: syncAccountArgs },
    credentialAccess === undefined ? { accountId } : { accountId, credentialAccess },
  );

export const syncFeed = (feedId: string) =>
  safeInvoke("trigger_sync_feed", { response: SyncResultSchema, args: syncFeedArgs }, { feedId });

export const exportOpmlToFile = (accountId: string, path: string) =>
  safeInvoke(
    "export_opml_to_file",
    { response: OpmlExportReceiptSchema, args: exportOpmlToFileArgs },
    { accountId, path },
  );

export const revealExportedOpml = (exportId: string) =>
  safeInvoke("reveal_exported_opml", { response: NullResponseSchema, args: revealExportedOpmlArgs }, { exportId });

export const importOpml = (accountId: string, opmlContent: string) =>
  safeInvoke("import_opml", { response: OpmlImportResultSchema, args: importOpmlArgs }, { accountId, opmlContent });

export const openSyncFolder = (accountId: string) =>
  safeInvoke("open_sync_folder", { response: NullResponseSchema, args: openSyncFolderArgs }, { accountId });
