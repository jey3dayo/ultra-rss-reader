import { Result } from "@praha/byethrow";
import { useQuery } from "@tanstack/react-query";
import { getAccountSyncStatus } from "@/api/tauri-commands";
import { accountSyncStatusQueryKey } from "@/lib/query/query-keys";

export { accountSyncStatusQueryKey } from "@/lib/query/query-keys";

function requireAccountSyncStatusId(accountId: string | null): string {
  if (!accountId) {
    throw new Error("useAccountSyncStatus queryFn called without accountId");
  }

  return accountId;
}

export function useAccountSyncStatus(accountId: string | null) {
  const normalizedAccountId = accountId?.trim() || null;

  return useQuery({
    queryKey: accountSyncStatusQueryKey(normalizedAccountId),
    queryFn: async () => Result.unwrap(await getAccountSyncStatus(requireAccountSyncStatusId(normalizedAccountId))),
    enabled: Boolean(normalizedAccountId),
  });
}
