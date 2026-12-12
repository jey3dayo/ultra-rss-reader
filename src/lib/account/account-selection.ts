import type { FetchStatus } from "@tanstack/react-query";

type SelectableAccountLike = {
  id: string;
  disabled?: boolean;
  enabled?: boolean;
};

export function resolveReaderAccountScope(
  query: {
    isSuccess: boolean;
    fetchStatus: FetchStatus;
    data: readonly SelectableAccountLike[] | undefined;
  },
  selectedAccountId: string | null,
) {
  const hasEmptyAccountList = query.data?.length === 0;
  return {
    hasEmptyAccountList,
    isFirstRun: hasEmptyAccountList && query.isSuccess && query.fetchStatus === "idle",
    queryAccountId: hasEmptyAccountList ? null : selectedAccountId,
  };
}

function isSelectableAccount(account: SelectableAccountLike): boolean {
  return account.disabled !== true && account.enabled !== false;
}

export function getPreferredAccountId<T extends SelectableAccountLike>(
  accounts: readonly T[],
  savedAccountId: string | null | undefined,
): string | null {
  const selectableAccounts = accounts.filter(isSelectableAccount);
  if (selectableAccounts.length === 0) {
    return null;
  }

  const normalizedSavedAccountId = savedAccountId?.trim();
  if (normalizedSavedAccountId && selectableAccounts.some((account) => account.id === normalizedSavedAccountId)) {
    return normalizedSavedAccountId;
  }

  return selectableAccounts[0].id;
}
