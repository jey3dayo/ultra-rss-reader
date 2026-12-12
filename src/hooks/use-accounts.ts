import { Result } from "@praha/byethrow";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect } from "react";
import { resolveReaderAccounts } from "@/lib/account/account-selection";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";
import { listAccounts } from "../api/tauri-commands";

export function useAccounts() {
  return useQuery({
    queryKey: queryKeys.accounts.root,
    queryFn: () => listAccounts().then(Result.unwrap()),
  });
}

export function useReconcileReaderAccountSelection() {
  const { accounts } = resolveReaderAccounts(useAccounts());
  const selectedAccountId = useUiStore((state) => state.selectedAccountId);
  const missing =
    selectedAccountId !== null &&
    accounts !== undefined &&
    !accounts.some((account) => account.id === selectedAccountId.trim());

  useLayoutEffect(() => {
    if (!missing) return;
    const reader = useUiStore.getState();
    if (reader.selectedAccountId === selectedAccountId) reader.clearSelectedAccount();
  }, [missing, selectedAccountId]);

  return !missing;
}
