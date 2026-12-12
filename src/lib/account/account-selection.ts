type SelectableAccountLike = {
  id: string;
  disabled?: boolean;
  enabled?: boolean;
};

export function hasNoAccounts(query: {
  isSuccess: boolean;
  data: readonly SelectableAccountLike[] | undefined;
}): boolean {
  return query.isSuccess && query.data?.length === 0;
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
