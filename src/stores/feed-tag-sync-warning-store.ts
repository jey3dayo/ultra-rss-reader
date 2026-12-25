import { create } from "zustand";
import { MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH, STORAGE_KEYS } from "@/constants/storage";
import {
  FeedTagSyncGlobalWarningSchema,
  FeedTagSyncWarningsSchema,
  serializeFeedTagSyncGlobalWarning,
  serializeFeedTagSyncWarnings,
} from "@/schemas/feed-tag-sync-warnings";
import { parseJsonWithSchemaOrNull, type RuntimeSchema, type SchemaOutput } from "@/schemas/parse";

const EMPTY_ACCOUNT_IDS: ReadonlySet<string> = new Set();

function isUsableAccountId(accountId: string): boolean {
  return (
    accountId.length > 0 &&
    accountId === accountId.trim() &&
    !accountId.includes("://") &&
    !accountId.includes("@") &&
    !/\p{Cc}/u.test(accountId)
  );
}

function removeStoredValue(storageKey: string): void {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    return;
  }
}

function readStoredValue<TSchema extends RuntimeSchema>(
  storageKey: string,
  schema: TSchema,
): SchemaOutput<TSchema> | null {
  if (typeof window === "undefined") {
    return null;
  }

  let raw: string | null;
  try {
    raw = window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }

  if (!raw) {
    return null;
  }

  if (raw.length > MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH) {
    removeStoredValue(storageKey);
    return null;
  }

  const parsed = parseJsonWithSchemaOrNull(raw, schema);
  if (!parsed) {
    removeStoredValue(storageKey);
    return null;
  }

  return parsed;
}

function readStoredAccountIds(): ReadonlySet<string> {
  const parsed = readStoredValue(STORAGE_KEYS.feedTagSyncWarnings, FeedTagSyncWarningsSchema);
  return parsed && parsed.accountIds.length > 0 ? new Set(parsed.accountIds) : EMPTY_ACCOUNT_IDS;
}

function readStoredGlobalWarning(): boolean {
  return readStoredValue(STORAGE_KEYS.feedTagSyncGlobalWarning, FeedTagSyncGlobalWarningSchema)?.unresolved === true;
}

function writeStoredAccountIds(accountIds: ReadonlySet<string>): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (accountIds.size === 0) {
      window.localStorage.removeItem(STORAGE_KEYS.feedTagSyncWarnings);
      return;
    }
    const serialized = serializeFeedTagSyncWarnings([...accountIds]);
    if (serialized === null) {
      return;
    }
    window.localStorage.setItem(STORAGE_KEYS.feedTagSyncWarnings, serialized);
  } catch {
    return;
  }
}

function writeStoredGlobalWarning(globalWarning: boolean): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (!globalWarning) {
      window.localStorage.removeItem(STORAGE_KEYS.feedTagSyncGlobalWarning);
      return;
    }
    const serialized = serializeFeedTagSyncGlobalWarning();
    if (serialized === null) {
      return;
    }
    window.localStorage.setItem(STORAGE_KEYS.feedTagSyncGlobalWarning, serialized);
  } catch {
    return;
  }
}

type FeedTagSyncWarningState = {
  accountIds: ReadonlySet<string>;
  globalWarning: boolean;
  markUnresolved: (accountId: string) => boolean;
  resolve: (accountId: string) => void;
  markGlobalUnresolved: () => boolean;
  resolveGlobal: () => void;
};

export const useFeedTagSyncWarningStore = create<FeedTagSyncWarningState>()((set, get) => ({
  accountIds: readStoredAccountIds(),
  globalWarning: readStoredGlobalWarning(),
  markUnresolved: (accountId) => {
    if (!isUsableAccountId(accountId) || get().accountIds.has(accountId)) {
      return false;
    }
    set((state) => ({ accountIds: new Set(state.accountIds).add(accountId) }));
    return true;
  },
  resolve: (accountId) => {
    if (!get().accountIds.has(accountId)) {
      return;
    }
    set((state) => {
      const next = new Set(state.accountIds);
      next.delete(accountId);
      return { accountIds: next };
    });
  },
  markGlobalUnresolved: () => {
    if (get().globalWarning) {
      return false;
    }
    set({ globalWarning: true });
    return true;
  },
  resolveGlobal: () => {
    if (!get().globalWarning) {
      return;
    }
    set({ globalWarning: false });
  },
}));

useFeedTagSyncWarningStore.subscribe((state, previousState) => {
  if (state.accountIds !== previousState.accountIds) {
    writeStoredAccountIds(state.accountIds);
  }
  if (state.globalWarning !== previousState.globalWarning) {
    writeStoredGlobalWarning(state.globalWarning);
  }
});

export function useFeedTagSyncWarningAccountIds(): ReadonlySet<string> {
  return useFeedTagSyncWarningStore((state) => state.accountIds);
}

export function useFeedTagSyncGlobalWarning(): boolean {
  return useFeedTagSyncWarningStore((state) => state.globalWarning);
}
