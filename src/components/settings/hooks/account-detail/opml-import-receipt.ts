import type { QueryClient } from "@tanstack/react-query";

type ActiveImports = { started: number; latestSettled: number; pending: number };

const activeImportsByClient = new WeakMap<QueryClient, Map<string, ActiveImports>>();

export function startOpmlImportReceipt(queryClient: QueryClient, accountId: string) {
  const accounts = activeImportsByClient.get(queryClient) ?? new Map<string, ActiveImports>();
  activeImportsByClient.set(queryClient, accounts);
  const active = accounts.get(accountId) ?? { started: 0, latestSettled: 0, pending: 0 };
  accounts.set(accountId, active);
  const sequence = ++active.started;
  active.pending += 1;
  return {
    settle: () => {
      if (sequence <= active.latestSettled) return false;
      active.latestSettled = sequence;
      return true;
    },
    release: () => {
      active.pending -= 1;
      if (active.pending === 0) accounts.delete(accountId);
    },
  };
}
