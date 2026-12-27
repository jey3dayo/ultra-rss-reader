import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { type AccountDto, updateAccountSync } from "@/api/tauri-commands";
import { isAccountQuarantined } from "@/components/settings/lib/account-quarantine";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import { invalidateQueryKeysLogOnly } from "@/lib/query/query-invalidation";
import { useAccountSyncWriteStore } from "@/stores/account-sync-write-store";
import { updateCachedAccount } from "../account-detail/query-cache";
import { createAccountDetailErrorToast } from "../account-detail/toast";

export function useAccountSyncToggle(accounts: AccountDto[] | undefined, t: TFunction<"settings">) {
  const queryClient = useQueryClient();

  return async (accountId: string, enabled: boolean) => {
    const account = accounts?.find((item) => item.id === accountId);
    if (!account || isAccountQuarantined(account) || !useAccountSyncWriteStore.getState().tryAcquire(accountId)) {
      return;
    }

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
      useAccountSyncWriteStore.getState().release(accountId);
    }
  };
}
