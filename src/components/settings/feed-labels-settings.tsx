import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { FeedTagSyncSection } from "@/components/settings/account-detail/feed-tag-sync-section";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { LabeledSelectRow } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { useChangeFeedTags, useFeedTags } from "@/hooks/use-feed-tags";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { useUiStore } from "@/stores/ui-store";
import { NamedTagSettings } from "./tags-settings";

export function FeedLabelsSettings() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  const defaultAccount = useUiStore((state) => state.subscriptionsWorkspace?.accountId ?? state.selectedAccountId);
  const [accountId, setAccountId] = useState<string | null>(null);
  const items = accounts.data ?? [];
  const current = items.find(({ id }) => id === (accountId ?? defaultAccount)) ?? items[0];

  if (!current) {
    return (
      <SettingsContentLayout title={t("labels.heading")} titleLayout="stacked-left">
        <p role="status" className="text-sm text-foreground-soft">
          {accounts.isPending ? tc("loading") : t(accounts.isError ? "labels.accounts_failed" : "labels.no_account")}
        </p>
      </SettingsContentLayout>
    );
  }

  return <AccountLabels key={current.id} account={current} accounts={items} onAccountChange={setAccountId} />;
}

function AccountLabels({
  account,
  accounts,
  onAccountChange,
}: {
  account: AccountDto;
  accounts: readonly AccountDto[];
  onAccountChange: (id: string) => void;
}) {
  const { t } = useTranslation("settings");
  const tags = useFeedTags(account.id);
  const mutation = useChangeFeedTags();
  const pending = mutation.isPending ? mutation.variables?.kind : undefined;
  const canSync = account.kind === "FreshRss" && isValidRequiredHttpServerUrl(account.server_url ?? "");
  return (
    <NamedTagSettings
      kind="label"
      tags={(tags.data ?? []).map(({ id, name, feed_ids }) => ({
        id,
        name,
        color: null,
        countLabel: t("labels.subscription_count", { count: feed_ids.length }),
      }))}
      writable={tags.data !== undefined && !tags.isError}
      loadFailureState={tags.isError ? t("labels.load_failed") : null}
      creating={pending === "create"}
      renaming={pending === "rename"}
      deleting={pending === "delete"}
      create={(name) => mutation.mutateAsync({ kind: "create", accountId: account.id, name })}
      rename={(tagId, name) => mutation.mutateAsync({ kind: "rename", accountId: account.id, tagId, name })}
      remove={(tagId) => mutation.mutateAsync({ kind: "delete", accountId: account.id, tagId })}
      before={(disabled) => (
        <LabeledSelectRow
          label={t("labels.account")}
          name="labels-account"
          settingsControlId="manage-labels"
          value={account.id}
          options={accounts.map(({ id, name }) => ({ value: id, label: name }))}
          disabled={disabled}
          onChange={onAccountChange}
        />
      )}
      after={canSync ? <FeedTagSyncSection accountId={account.id} /> : undefined}
    />
  );
}
