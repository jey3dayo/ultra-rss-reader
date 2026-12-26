import { Result } from "@praha/byethrow";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { deleteAccount } from "@/api/tauri-commands";
import { forgetFeedTagColors } from "@/hooks/use-feed-tag-colors";
import {
  getQueryKeyRootName,
  getQueryKeyScopeValue,
  invalidateAccountDeletionQueries,
  invalidateQueryKeysLogOnly,
  queryKeys,
} from "@/lib/query/query-invalidation";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useSubscriptionReviewStore } from "@/stores/subscription-review-store";
import { useUiStore } from "@/stores/ui-store";
import { createAccountDetailErrorToast } from "../../account-detail/toast";
import type { AccountDetailAccount } from "../../account-detail/types";
import { useAccountOpmlTransfer } from "./use-account-opml-transfer";

export { buildOpmlExportFilename } from "./use-account-opml-transfer";

type AccountDetailDangerZoneParams = {
  account: AccountDetailAccount;
  queryClient: QueryClient;
  t: TFunction<"settings">;
  onAccountDeleted: () => void;
};

export type AccountDetailDangerZoneResult = {
  handleImportOpml: (file: File) => Promise<void>;
  handleExportOpml: () => Promise<void>;
  handleRequestDelete: () => void;
  importingOpml: boolean;
  exportingOpml: boolean;
  dataSectionErrorMessage: string | null;
  opmlImportSummary: string | null;
};

function collectDeletedAccountFeedIds(queryClient: QueryClient, deletedAccountId: string): Set<string> {
  const feedIds = new Set<string>();
  const feedQueryResults = queryClient.getQueriesData<unknown>({
    queryKey: queryKeys.feeds.root,
  });

  for (const [, data] of feedQueryResults) {
    if (!Array.isArray(data)) {
      continue;
    }

    for (const candidate of data) {
      if (
        candidate &&
        typeof candidate === "object" &&
        "id" in candidate &&
        typeof candidate.id === "string" &&
        "account_id" in candidate &&
        candidate.account_id === deletedAccountId
      ) {
        feedIds.add(candidate.id);
      }
    }
  }

  return feedIds;
}

function isDeletedAccountArticleQuery(
  queryKey: QueryKey,
  deletedAccountId: string,
  deletedFeedIds: Set<string>,
): boolean {
  const root = getQueryKeyRootName(queryKey);

  if (
    (root === queryKeys.accountArticles.root[1] ||
      root === queryKeys.feedTagged.root[1] ||
      root === queryKeys.feedTags.root[1] ||
      root === queryKeys.starredArticles.root[1] ||
      root === queryKeys.recentArticles.root[1] ||
      root === queryKeys.search.root[1] ||
      root === queryKeys.feedArticleSummaries.root[1] ||
      root === queryKeys.accountStarredCount.root[1]) &&
    getQueryKeyScopeValue(queryKey, 0) === deletedAccountId
  ) {
    return true;
  }

  if (root === queryKeys.articlesByTag.root[1] && getQueryKeyScopeValue(queryKey, 1) === deletedAccountId) {
    return true;
  }

  const feedId = getQueryKeyScopeValue(queryKey, 0);
  return root === queryKeys.articles.root[1] && typeof feedId === "string" && deletedFeedIds.has(feedId);
}

function removeDeletedAccountArticleCaches(queryClient: QueryClient, deletedAccountId: string): void {
  const deletedFeedIds = collectDeletedAccountFeedIds(queryClient, deletedAccountId);
  queryClient.removeQueries({
    predicate: ({ queryKey }) => isDeletedAccountArticleQuery(queryKey, deletedAccountId, deletedFeedIds),
  });
}

export function useAccountDetailDangerZone({
  account,
  queryClient,
  t,
  onAccountDeleted,
}: AccountDetailDangerZoneParams): AccountDetailDangerZoneResult {
  const { t: tc } = useTranslation("common");
  const showConfirm = useUiStore((state) => state.showConfirm);
  const showDeleteError = createAccountDetailErrorToast(t, "account.failed_to_delete");
  const savedAccountId = usePreferencesStore((state) => state.prefs.selected_account_id ?? "");
  const setPref = usePreferencesStore((state) => state.setPref);
  const opml = useAccountOpmlTransfer({ account, queryClient, t });

  const handleDelete = async () => {
    Result.pipe(
      await deleteAccount(account.id),
      Result.inspectError(showDeleteError),
      Result.inspect(() => {
        const accounts = queryClient.getQueryData<AccountDetailAccount[]>(queryKeys.accounts.root) ?? [];
        const remainingAccountIds = accounts
          .filter((cachedAccount) => cachedAccount.id !== account.id)
          .map((cachedAccount) => cachedAccount.id);
        const fallbackAccountId = remainingAccountIds[0] ?? "";

        useUiStore.getState().handleAccountDeleted(account.id, remainingAccountIds);
        useSubscriptionReviewStore.getState().forgetAccount(account.id);
        forgetFeedTagColors(account.id);
        removeDeletedAccountArticleCaches(queryClient, account.id);
        if (savedAccountId.trim() === account.id) {
          setPref("selected_account_id", fallbackAccountId);
        }

        invalidateQueryKeysLogOnly(queryClient, [queryKeys.accounts.root]);
        invalidateAccountDeletionQueries(queryClient);
        onAccountDeleted();
      }),
    );
  };

  const handleRequestDelete = () => {
    showConfirm(t("account.confirm_delete", { name: account.name }), () => handleDelete(), {
      actionLabel: tc("delete"),
      actionAccessibleLabel: t("account.delete_account_accessible_label", {
        defaultValue: `${tc("delete")} "${account.name}". This cannot be undone.`,
        name: account.name,
      }),
      variant: "destructive",
    });
  };

  return {
    handleImportOpml: opml.handleImportOpml,
    handleExportOpml: opml.handleExportOpml,
    handleRequestDelete,
    importingOpml: opml.importingOpml,
    exportingOpml: opml.exportingOpml,
    dataSectionErrorMessage: opml.errorMessage,
    opmlImportSummary: opml.importSummary,
  };
}
