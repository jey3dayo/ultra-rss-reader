import { create } from "zustand";
import { MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH, STORAGE_KEYS } from "@/constants/storage";
import { FeedTagSyncWarningsSchema, serializeFeedTagSyncWarnings } from "@/schemas/feed-tag-sync-warnings";
import { parseJsonWithSchemaOrNull } from "@/schemas/parse";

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

function readStoredAccountIds(): ReadonlySet<string> {
  if (typeof window === "undefined") {
    return EMPTY_ACCOUNT_IDS;
  }

  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEYS.feedTagSyncWarnings);
  } catch {
    return EMPTY_ACCOUNT_IDS;
  }

  if (!raw) {
    return EMPTY_ACCOUNT_IDS;
  }

  if (raw.length > MAX_STORED_FEED_TAG_SYNC_WARNINGS_STORAGE_LENGTH) {
    try {
      window.localStorage.removeItem(STORAGE_KEYS.feedTagSyncWarnings);
    } catch {
      return EMPTY_ACCOUNT_IDS;
    }
    return EMPTY_ACCOUNT_IDS;
  }

  const parsed = parseJsonWithSchemaOrNull(raw, FeedTagSyncWarningsSchema);
  if (!parsed) {
    try {
      window.localStorage.removeItem(STORAGE_KEYS.feedTagSyncWarnings);
    } catch {
      return EMPTY_ACCOUNT_IDS;
    }
    return EMPTY_ACCOUNT_IDS;
  }

  return parsed.accountIds.length > 0 ? new Set(parsed.accountIds) : EMPTY_ACCOUNT_IDS;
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

type FeedTagSyncWarningState = {
  accountIds: ReadonlySet<string>;
  markUnresolved: (accountId: string) => boolean;
  resolve: (accountId: string) => void;
};

export const useFeedTagSyncWarningStore = create<FeedTagSyncWarningState>()((set, get) => ({
  accountIds: readStoredAccountIds(),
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
}));

useFeedTagSyncWarningStore.subscribe((state, previousState) => {
  if (state.accountIds === previousState.accountIds) {
    return;
  }
  writeStoredAccountIds(state.accountIds);
});

export function useFeedTagSyncWarningAccountIds(): ReadonlySet<string> {
  return useFeedTagSyncWarningStore((state) => state.accountIds);
}
