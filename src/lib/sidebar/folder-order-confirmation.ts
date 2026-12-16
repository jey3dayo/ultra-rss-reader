import { safeParse } from "valibot";
import { STORAGE_KEYS } from "@/constants/storage";
import { FolderOrderConfirmationsSchema } from "@/schemas/folder-order-confirmations";
import { parseJsonWithSchema } from "@/schemas/parse";

function readConfirmations(storage: Storage): string[] {
  try {
    const raw = storage.getItem(STORAGE_KEYS.folderOrderConfirmations);
    return raw && raw.length <= 65_536 ? parseJsonWithSchema(raw, FolderOrderConfirmationsSchema).accountIds : [];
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
    const accountIds = [...new Set([accountId, ...readConfirmations(storage)])].slice(0, 128);
    const confirmation = safeParse(FolderOrderConfirmationsSchema, { version: 1, accountIds });
    if (confirmation.success)
      storage.setItem(STORAGE_KEYS.folderOrderConfirmations, JSON.stringify(confirmation.output));
  } catch {
    return;
  }
}
