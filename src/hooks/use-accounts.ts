import { Result } from "@praha/byethrow";
import { useQuery } from "@tanstack/react-query";
import { resolveReaderAccountScope } from "@/lib/account/account-selection";
import { queryKeys } from "@/lib/query/query-invalidation";
import { listAccounts } from "../api/tauri-commands";

export function useAccounts({ enabled = true } = {}) {
  return useQuery({
    enabled,
    queryKey: queryKeys.accounts.root,
    queryFn: () => listAccounts().then(Result.unwrap()),
  });
}

export function useCachedReaderAccountId(selectedAccountId: string | null) {
  const accounts = useAccounts({ enabled: false });
  return resolveReaderAccountScope(accounts, selectedAccountId).queryAccountId;
}
