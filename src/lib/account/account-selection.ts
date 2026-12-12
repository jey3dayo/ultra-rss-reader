import type { FetchStatus } from "@tanstack/react-query";

type SelectableAccountLike = {
  id: string;
  disabled?: boolean;
  enabled?: boolean;
};

export function resolveReaderAccounts<T extends SelectableAccountLike>(query: {
  isSuccess: boolean;
  fetchStatus: FetchStatus;
  data: T[] | undefined;
}) {
  const accounts = query.isSuccess && query.fetchStatus === "idle" ? query.data : undefined;
  return { accounts, isFirstRun: accounts?.length === 0 };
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
