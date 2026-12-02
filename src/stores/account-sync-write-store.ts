import { create } from "zustand";

type AccountSyncWriteState = {
  pendingAccountIds: ReadonlySet<string>;
};

type AccountSyncWriteActions = {
  tryAcquire: (accountId: string) => boolean;
  release: (accountId: string) => void;
};

export const useAccountSyncWriteStore = create<AccountSyncWriteState & AccountSyncWriteActions>((set, get) => ({
  pendingAccountIds: new Set(),
  tryAcquire: (accountId) => {
    if (get().pendingAccountIds.has(accountId)) return false;
    set((state) => ({ pendingAccountIds: new Set(state.pendingAccountIds).add(accountId) }));
    return true;
  },
  release: (accountId) => {
    set((state) => {
      const next = new Set(state.pendingAccountIds);
      next.delete(accountId);
      return { pendingAccountIds: next };
    });
  },
}));
