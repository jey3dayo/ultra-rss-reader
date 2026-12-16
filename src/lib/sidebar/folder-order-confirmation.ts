import {
  MAX_STORED_FOLDER_ORDER_CONFIRMATION_ACCOUNTS,
  MAX_STORED_FOLDER_ORDER_CONFIRMATIONS_LENGTH,
  STORAGE_KEYS,
} from "@/constants/storage";
import {
  FolderOrderConfirmationsSchema,
  serializeFolderOrderConfirmations,
} from "@/schemas/folder-order-confirmations";
import { parseJsonWithSchema } from "@/schemas/parse";

function readConfirmations(storage: Storage): string[] {
  try {
    const raw = storage.getItem(STORAGE_KEYS.folderOrderConfirmations);
    return raw && raw.length <= MAX_STORED_FOLDER_ORDER_CONFIRMATIONS_LENGTH
      ? parseJsonWithSchema(raw, FolderOrderConfirmationsSchema).accountIds
      : [];
  } catch {
    return [];
  }
}

export function hasConfirmedFolderOrder(accountId: string): boolean {
  try {
    return typeof window !== "undefined" && readConfirmations(window.localStorage).includes(accountId);
  } catch {
    return false;
  }
}

export function rememberFolderOrderConfirmation(accountId: string): void {
  if (typeof window === "undefined") return;
  try {
    const storage = window.localStorage;
    const accountIds = [...new Set([accountId, ...readConfirmations(storage)])].slice(
      0,
      MAX_STORED_FOLDER_ORDER_CONFIRMATION_ACCOUNTS,
    );
    const confirmation = serializeFolderOrderConfirmations(accountIds);
    if (confirmation !== null) storage.setItem(STORAGE_KEYS.folderOrderConfirmations, confirmation);
  } catch {
    return;
  }
}
