import { cn } from "cn";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import {
  type FeedTagSyncSummaryState,
  feedTagSyncSummary,
} from "@/components/settings/account-detail/feed-tag-sync-summary";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SETTINGS_DETAIL_MAX_WIDTH_CLASS } from "@/components/settings/shared/settings-surface";
import { MOTION_DATA_ROUTE_DIRECTION_ATTRIBUTE, MOTION_SETTINGS_ROUTE_CLASS_NAME } from "@/constants/motion";
import { FeedTagIcon, LabeledSelectRow } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { saveFeedTagColor, useFeedTagColors } from "@/hooks/use-feed-tag-colors";
import { useFeedTagSync } from "@/hooks/use-feed-tag-sync";
import { useChangeFeedTags, useFeedTags, useReorderFeedTags } from "@/hooks/use-feed-tags";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { useUiStore } from "@/stores/ui-store";
import { FeedLabelSubscriptionsView } from "./feed-label-subscriptions";
import { useReducedMotionPreference } from "./hooks/use-reduced-motion-preference";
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
        maxWidthClassName={SETTINGS_DETAIL_MAX_WIDTH_CLASS}
        alignTitleToCardContent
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

function AccountLabelSync({ account, disabled }: { account: AccountDto; disabled: boolean }) {
  const { t } = useTranslation("settings");
  if (account.kind !== "FreshRss") {
    return (
      <p className="flex items-center gap-1.5 text-sm text-foreground-soft">
        <FeedTagIcon className="size-3.5" />
        {t("labels.device_only")}
      </p>
    );
  }

  if (isValidRequiredHttpServerUrl(account.server_url ?? "")) {
    return <FreshRssLabelSync accountId={account.id} disabled={disabled} />;
  }
  return <LabelSyncStatus accountId={account.id} state="off" disabled={disabled} />;
}

function FreshRssLabelSync({ accountId, disabled }: { accountId: string; disabled: boolean }) {
  const sync = useFeedTagSync(accountId);
  const state = feedTagSyncSummary({
    status: sync.status,
    failed: sync.failed,
    pending: sync.pending,
  });
  return <LabelSyncStatus accountId={accountId} state={state} disabled={disabled} />;
}

function LabelSyncStatus({
  accountId,
  state,
  disabled,
}: {
  accountId: string;
  state: FeedTagSyncSummaryState;
  disabled: boolean;
}) {
  const { t } = useTranslation("settings");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="text-sm text-foreground-soft">
        {t("tag_sync.heading")}: {t(`tag_sync.summary_${state}`)}
      </p>
      <SettingsActionButton
        size="compact"
        disabled={disabled}
        onClick={() => useUiStore.getState().openSettings("sync", accountId)}
      >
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
  const reorder = useReorderFeedTags(account.id);
  const reducedMotion = useReducedMotionPreference();
  const selectedTagId = useUiStore((state) => state.settingsLabelsTagId);
  const setSelectedTagId = useUiStore((state) => state.setSettingsLabelsTagId);
  const [routeDirection, setRouteDirection] = useState<"forward" | "back" | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const listScrollTopRef = useRef(0);
  const returnFocusTagIdRef = useRef<string | null>(null);
  const restoreListRef = useRef(false);
  const pending = mutation.isPending ? mutation.variables?.kind : undefined;
  const selectedTag = selectedTagId === null ? undefined : (tags.data ?? []).find(({ id }) => id === selectedTagId);
  const showingDetail = selectedTag !== undefined;
  const routeAnimated = !reducedMotion && routeDirection !== null;
  const routeDirectionProps = routeAnimated ? { [MOTION_DATA_ROUTE_DIRECTION_ATTRIBUTE]: routeDirection } : {};

  useLayoutEffect(() => {
    if (selectedTagId !== null || !restoreListRef.current) return;
    restoreListRef.current = false;
    const root = contentRef.current;
    if (!root) return;
    const viewport = root.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (viewport) viewport.scrollTop = listScrollTopRef.current;
    const tagId = returnFocusTagIdRef.current;
    if (tagId === null) return;
    const button = Array.from(root.querySelectorAll<HTMLElement>("[data-feed-label-subscription-count]")).find(
      (item) => item.dataset.feedLabelSubscriptionCount === tagId,
    );
    button?.focus({ preventScroll: true });
    if (viewport) viewport.scrollTop = listScrollTopRef.current;
  }, [selectedTagId]);

  const openSubscriptions = (tagId: string) => {
    if (mutation.isPending) return;
    const viewport = contentRef.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
    listScrollTopRef.current = viewport?.scrollTop ?? 0;
    returnFocusTagIdRef.current = tagId;
    setRouteDirection("forward");
    setSelectedTagId(tagId);
  };

  const backToList = () => {
    setRouteDirection("back");
    restoreListRef.current = true;
    setSelectedTagId(null);
  };

  return (
    <div ref={contentRef} className="h-full min-h-0">
      <div
        key={showingDetail ? `detail-${selectedTag.id}` : "list"}
        data-testid="feed-labels-route"
        {...routeDirectionProps}
        className={cn("h-full min-h-0", routeAnimated && MOTION_SETTINGS_ROUTE_CLASS_NAME)}
      >
        {showingDetail ? (
          <FeedLabelSubscriptionsView accountId={account.id} tag={selectedTag} onBack={backToList} />
        ) : (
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
            retryLoad={async () => {
              const failedVersion = reorder.failure?.version;
              const result = await tags.refetch();
              if (result.isError) return false;
              if (failedVersion !== undefined) reorder.clearFailure(failedVersion);
              return true;
            }}
            creating={pending === "create"}
            renaming={pending === "rename"}
            deleting={pending === "delete"}
            reordering={reorder.isPending}
            reorderFailure={reorder.failure}
            onRetryReorder={(orderedIds) => reorder.mutate({ orderedIds: [...orderedIds] })}
            create={(name) => mutation.mutateAsync({ kind: "create", accountId: account.id, name })}
            rename={(tagId, name) => mutation.mutateAsync({ kind: "rename", accountId: account.id, tagId, name })}
            saveLocalColor={(tagId, color) => saveFeedTagColor(account.id, tagId, color)}
            remove={(tagId) => mutation.mutateAsync({ kind: "delete", accountId: account.id, tagId })}
            onReorder={async (orderedIds) => {
              try {
                await reorder.mutateAsync({ orderedIds: [...orderedIds] });
                return true;
              } catch {
                return false;
              }
            }}
            onOpenSubscriptions={openSubscriptions}
            subscriptionCountAriaLabel={(tag) =>
              t("labels.open_subscriptions_aria", {
                name: tag.name,
                countLabel: tag.countLabel ?? "",
              })
            }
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
                <AccountLabelSync account={account} disabled={disabled} />
              </div>
            )}
          />
        )}
      </div>
    </div>
  );
}
