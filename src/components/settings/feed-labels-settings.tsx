import { Bookmark } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import {
  type FeedTagSyncSummaryState,
  feedTagSyncSummary,
} from "@/components/settings/account-detail/feed-tag-sync-summary";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { LabeledSelectRow } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { saveFeedTagColor, useFeedTagColors } from "@/hooks/use-feed-tag-colors";
import { useFeedTagSync } from "@/hooks/use-feed-tag-sync";
import { useChangeFeedTags, useFeedTags } from "@/hooks/use-feed-tags";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { useUiStore } from "@/stores/ui-store";
import { NamedTagSettings } from "./tags-settings";

export function FeedLabelsSettings() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  const defaultAccount = useUiStore(
    (state) => state.settingsLabelsAccountId ?? state.subscriptionsWorkspace?.accountId ?? state.selectedAccountId,
  );
  const [accountId, setAccountId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const items = accounts.data ?? [];
  const current = items.find(({ id }) => id === (accountId ?? defaultAccount)) ?? items[0];

  if (!current) {
    return (
      <SettingsContentLayout
        title={t("labels.heading")}
        subtitle={t("labels.feed_tags_hint")}
        titleLayout="stacked-left"
      >
        <p role="status" className="text-sm text-foreground-soft">
          {accounts.isPending ? tc("loading") : t(accounts.isError ? "labels.accounts_failed" : "labels.no_account")}
        </p>
      </SettingsContentLayout>
    );
  }

  return (
    <AccountLabels
      key={current.id}
      account={current}
      accounts={items}
      onAccountChange={setAccountId}
      draft={{
        name: drafts[current.id] ?? "",
        setName: (name) => setDrafts((previous) => ({ ...previous, [current.id]: name })),
      }}
    />
  );
}

function AccountLabelSync({ account }: { account: AccountDto }) {
  const { t } = useTranslation("settings");
  if (account.kind !== "FreshRss") {
    return (
      <p className="flex items-center gap-1.5 text-sm text-foreground-soft">
        <Bookmark aria-hidden="true" className="size-3.5 shrink-0" />
        {t("labels.device_only")}
      </p>
    );
  }

  if (isValidRequiredHttpServerUrl(account.server_url ?? "")) {
    return <FreshRssLabelSync accountId={account.id} />;
  }
  return <LabelSyncStatus accountId={account.id} state="off" />;
}

function FreshRssLabelSync({ accountId }: { accountId: string }) {
  const sync = useFeedTagSync(accountId);
  const state = feedTagSyncSummary({
    status: sync.status,
    failed: sync.failed,
    inboxFailed: sync.inboxFailed,
    pending: sync.pending,
  });
  return <LabelSyncStatus accountId={accountId} state={state} />;
}

function LabelSyncStatus({ accountId, state }: { accountId: string; state: FeedTagSyncSummaryState }) {
  const { t } = useTranslation("settings");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="text-sm text-foreground-soft">
        {t("tag_sync.heading")}: {t(`tag_sync.summary_${state}`)}
      </p>
      <SettingsActionButton size="compact" onClick={() => useUiStore.getState().openSettings("sync", accountId)}>
        {t("tag_sync.open_settings")}
      </SettingsActionButton>
    </div>
  );
}

function AccountLabels({
  account,
  accounts,
  onAccountChange,
  draft,
}: {
  account: AccountDto;
  accounts: readonly AccountDto[];
  onAccountChange: (id: string) => void;
  draft: { name: string; setName: (name: string) => void };
}) {
  const { t } = useTranslation("settings");
  const tags = useFeedTags(account.id);
  const colors = useFeedTagColors(account.id);
  const mutation = useChangeFeedTags();
  const pending = mutation.isPending ? mutation.variables?.kind : undefined;
  return (
    <NamedTagSettings
      kind="label"
      draft={draft}
      labelAccount={{
        name: account.name,
        canSync: account.kind === "FreshRss" && isValidRequiredHttpServerUrl(account.server_url ?? ""),
      }}
      tags={(tags.data ?? []).map(({ id, name, feed_ids }) => ({
        id,
        name,
        color: colors.get(id) ?? null,
        countLabel: t("labels.subscription_count", { count: feed_ids.length }),
        subscriptionCount: feed_ids.length,
      }))}
      writable={tags.data !== undefined && !tags.isError}
      loadPending={tags.isPending}
      loadFailureState={tags.isError ? t("labels.load_failed") : null}
      retryLoad={() => void tags.refetch()}
      creating={pending === "create"}
      renaming={pending === "rename"}
      deleting={pending === "delete"}
      create={(name) => mutation.mutateAsync({ kind: "create", accountId: account.id, name })}
      rename={(tagId, name) => mutation.mutateAsync({ kind: "rename", accountId: account.id, tagId, name })}
      saveLocalColor={(tagId, color) => saveFeedTagColor(account.id, tagId, color)}
      remove={(tagId) => mutation.mutateAsync({ kind: "delete", accountId: account.id, tagId })}
      before={(disabled) => (
        <div className="space-y-3">
          <LabeledSelectRow
            label={t("labels.account")}
            name="labels-account"
            settingsControlId="manage-labels"
            value={account.id}
            options={accounts.map(({ id, name }) => ({ value: id, label: name }))}
            disabled={disabled}
            onChange={onAccountChange}
          />
          <AccountLabelSync account={account} />
        </div>
      )}
    />
  );
}
