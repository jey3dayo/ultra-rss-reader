import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useRef } from "react";
import { type AccountDto, updateAccountSync } from "@/api/tauri-commands";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import { invalidateQueryKeysLogOnly } from "@/lib/query/query-invalidation";
import { updateCachedAccount } from "../account-detail/query-cache";
import { createAccountDetailErrorToast } from "../account-detail/toast";

export function useAccountSyncToggle(accounts: AccountDto[] | undefined, t: TFunction<"settings">) {
  const queryClient = useQueryClient();
  const pendingAccountIdsRef = useRef(new Set<string>());

  return async (accountId: string, enabled: boolean) => {
    const account = accounts?.find((item) => item.id === accountId);
    if (!account || pendingAccountIdsRef.current.has(accountId)) return;

    pendingAccountIdsRef.current.add(accountId);
    try {
      const result = await updateAccountSync(
        account.id,
        account.sync_interval_secs,
        account.sync_on_startup,
        account.sync_on_wake,
        account.keep_read_items_days,
        enabled,
      );
      Result.pipe(
        result,
        Result.inspectError(createAccountDetailErrorToast(t, "account.failed_to_update_sync")),
        Result.inspect((updated) => updateCachedAccount(queryClient, updated)),
      );
      if (Result.isSuccess(result)) {
        await invalidateQueryKeysLogOnly(queryClient, [accountSyncStatusQueryKey(account.id)]);
      }
    } finally {
      pendingAccountIdsRef.current.delete(accountId);
    }
  };
}
