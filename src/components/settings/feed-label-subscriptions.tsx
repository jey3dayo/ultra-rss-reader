import { ChevronLeft, Plus } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_LIST_ROW_CLASS,
  SETTINGS_SECTION_PADDING_CLASS,
} from "@/components/settings/shared/settings-surface";
import { Checkbox, Input } from "@/design-system";
import { useChangeFeedTags } from "@/hooks/use-feed-tags";
import { useFeeds } from "@/hooks/use-feeds";
import { resolveSiteHostLabel } from "@/lib/feed/feed";
import { getErrorMessage } from "@/lib/ui/errors";
import { useUiStore } from "@/stores/ui-store";
import { useRegisterSettingsDirtyState } from "./hooks/use-settings-dirty-state-registry";

type FeedLabelSubscriptionsViewProps = {
  accountId: string;
  tag: FeedTagDto;
  onBack: () => void;
};

type FeedChecklistProps = {
  feeds: readonly FeedDto[];
  selected: readonly string[];
  disabled: boolean;
  onToggle: (feedId: string, checked: boolean) => void;
};

function toggleId(ids: readonly string[], id: string, checked: boolean) {
  if (checked) {
    return ids.includes(id) ? [...ids] : [...ids, id];
  }
  return ids.filter((value) => value !== id);
}

function FeedChecklist({ feeds, selected, disabled, onToggle }: FeedChecklistProps) {
  const prefix = useId();
  return (
    <ul className="m-0 list-none p-0">
      {feeds.map((feed) => {
        const id = `${prefix}-${feed.id}`;
        const host = resolveSiteHostLabel(feed.site_url, feed.url);
        return (
          <li key={feed.id} className={`border-b last:border-b-0 ${SETTINGS_DIVIDER_CLASS}`}>
            <label
              htmlFor={id}
              className={`flex min-w-0 cursor-pointer items-center gap-2.5 ${SETTINGS_LIST_ROW_CLASS}`}
            >
              <Checkbox
                id={id}
                aria-label={feed.title}
                checked={selected.includes(feed.id)}
                disabled={disabled}
                onCheckedChange={(checked) => onToggle(feed.id, checked)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground" dir="auto">
                  {feed.title}
                </span>
                {host ? <span className="block truncate text-xs text-foreground-soft">{host}</span> : null}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function FeedLabelSubscriptionsView({ accountId, tag, onBack }: FeedLabelSubscriptionsViewProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const feedsQuery = useFeeds(accountId);
  const mutation = useChangeFeedTags();
  const showToast = useUiStore((state) => state.showToast);
  const [selectedAssigned, setSelectedAssigned] = useState<string[]>([]);
  const [selectedCandidates, setSelectedCandidates] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [pendingKind, setPendingKind] = useState<"add" | "remove" | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const addTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreAddTriggerFocusRef = useRef(false);
  const pending = pendingKind !== null;

  useRegisterSettingsDirtyState({
    owner: "tag",
    dirty: false,
    pending,
    blockingReason: pending ? "tag-save-pending" : null,
  });

  useLayoutEffect(() => {
    if (adding) {
      searchInputRef.current?.focus();
    }
  }, [adding]);

  useLayoutEffect(() => {
    if (adding || !restoreAddTriggerFocusRef.current) return;
    restoreAddTriggerFocusRef.current = false;
    addTriggerRef.current?.focus();
  }, [adding]);

  const feeds = feedsQuery.data;
  const accountFeeds = useMemo(() => (feeds ?? []).filter((feed) => feed.account_id === accountId), [feeds, accountId]);
  const assignedSet = useMemo(() => new Set(tag.feed_ids), [tag.feed_ids]);
  const assignedFeeds = useMemo(
    () => accountFeeds.filter((feed) => assignedSet.has(feed.id)),
    [accountFeeds, assignedSet],
  );
  const availableFeeds = useMemo(
    () => accountFeeds.filter((feed) => !assignedSet.has(feed.id)),
    [accountFeeds, assignedSet],
  );
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredCandidates = useMemo(() => {
    if (!normalizedQuery) return availableFeeds;
    return availableFeeds.filter((feed) =>
      [feed.title, feed.url, resolveSiteHostLabel(feed.site_url, feed.url)]
        .join(" ")
        .toLocaleLowerCase()
        .includes(normalizedQuery),
    );
  }, [availableFeeds, normalizedQuery]);

  async function removeSelected() {
    if (!selectedAssigned.length || pending) return;
    const feedIds = [...selectedAssigned];
    setRemoveError(null);
    setPendingKind("remove");
    try {
      await mutation.mutateAsync({ kind: "remove", accountId, tagIds: [tag.id], feedIds });
      setSelectedAssigned([]);
      showToast(t("labels.remove_success", { count: feedIds.length }));
    } catch (error) {
      setRemoveError(t("labels.remove_failed", { message: getErrorMessage(error) }));
    } finally {
      setPendingKind(null);
    }
  }

  async function addSelected() {
    if (!selectedCandidates.length || pending) return;
    const feedIds = [...selectedCandidates];
    setAddError(null);
    setPendingKind("add");
    try {
      await mutation.mutateAsync({ kind: "add", accountId, tagIds: [tag.id], feedIds });
      setSelectedCandidates([]);
      setQuery("");
      restoreAddTriggerFocusRef.current = true;
      setAdding(false);
      showToast(t("labels.add_success", { count: feedIds.length }));
    } catch (error) {
      setAddError(t("labels.add_failed", { message: getErrorMessage(error) }));
    } finally {
      setPendingKind(null);
    }
  }

  function closeAddPanel() {
    setAdding(false);
    setAddError(null);
    setSelectedCandidates([]);
    setQuery("");
    restoreAddTriggerFocusRef.current = true;
  }

  return (
    <SettingsContentLayout
      title={tag.name}
      subtitle={t("labels.subscription_count", { count: tag.feed_ids.length })}
      titleLayout="stacked-left"
      outerTestId="feed-label-subscriptions-root"
    >
      <div className="space-y-5">
        <SettingsActionButton
          type="button"
          tone="subtle"
          size="compact"
          onClick={onBack}
          className="gap-0.5 bg-transparent px-2 shadow-none"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          {tc("back")}
        </SettingsActionButton>

        {feedsQuery.isError ? (
          <div className="flex flex-wrap items-center gap-2">
            <SettingsErrorCard message={t("labels.load_feeds_failed")} animate />
            <SettingsActionButton
              type="button"
              size="compact"
              disabled={feedsQuery.isFetching}
              onClick={() => void feedsQuery.refetch()}
            >
              {t("tag_manage.reload")}
            </SettingsActionButton>
          </div>
        ) : null}

        {feedsQuery.isPending ? (
          <p role="status" className="text-sm text-foreground-soft">
            {tc("loading")}
          </p>
        ) : null}

        {feeds !== undefined ? (
          <>
            <SettingsSection
              heading={t("labels.assigned_heading")}
              headingAccessory={
                <span className="text-xs tabular-nums text-foreground-muted">{assignedFeeds.length}</span>
              }
              surface="flat"
              className={SETTINGS_SECTION_PADDING_CLASS}
            >
              <div className="space-y-3">
                {assignedFeeds.length === 0 ? (
                  <p className="text-sm text-foreground-soft">{t("labels.assigned_empty")}</p>
                ) : (
                  <FeedChecklist
                    feeds={assignedFeeds}
                    selected={selectedAssigned}
                    disabled={pending}
                    onToggle={(feedId, checked) => {
                      setRemoveError(null);
                      setSelectedAssigned((current) => toggleId(current, feedId, checked));
                    }}
                  />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <SettingsLoadingActionButton
                    type="button"
                    size="compact"
                    loading={pendingKind === "remove"}
                    loadingLabel={tc("saving")}
                    disabled={!selectedAssigned.length || pending}
                    onClick={() => void removeSelected()}
                  >
                    {t("labels.remove_action")}
                  </SettingsLoadingActionButton>
                  {selectedAssigned.length > 0 ? (
                    <span role="status" className="text-xs tabular-nums text-foreground-soft">
                      {t("labels.selected_count", { count: selectedAssigned.length })}
                    </span>
                  ) : null}
                </div>
                {removeError ? <SettingsErrorCard message={removeError} ariaLive="assertive" /> : null}
              </div>
            </SettingsSection>

            {adding ? (
              <SettingsSection
                heading={t("labels.add_trigger")}
                headingAccessory={
                  <span className="text-xs tabular-nums text-foreground-muted">{availableFeeds.length}</span>
                }
                surface="flat"
                className={SETTINGS_SECTION_PADDING_CLASS}
              >
                <div className="space-y-3">
                  <Input
                    ref={searchInputRef}
                    type="search"
                    aria-label={t("labels.add_search_label")}
                    placeholder={t("labels.add_search_placeholder")}
                    value={query}
                    disabled={pending}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                  {filteredCandidates.length === 0 ? (
                    <p className="text-sm text-foreground-soft">
                      {availableFeeds.length === 0 ? t("labels.add_empty") : t("labels.add_no_match")}
                    </p>
                  ) : (
                    <FeedChecklist
                      feeds={filteredCandidates}
                      selected={selectedCandidates}
                      disabled={pending}
                      onToggle={(feedId, checked) => {
                        setAddError(null);
                        setSelectedCandidates((current) => toggleId(current, feedId, checked));
                      }}
                    />
                  )}
                  {addError ? <SettingsErrorCard message={addError} ariaLive="assertive" /> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <SettingsLoadingActionButton
                      type="button"
                      size="compact"
                      loading={pendingKind === "add"}
                      loadingLabel={tc("adding")}
                      disabled={!selectedCandidates.length || pending}
                      onClick={() => void addSelected()}
                    >
                      {t("labels.add_submit")}
                    </SettingsLoadingActionButton>
                    <SettingsActionButton
                      type="button"
                      size="compact"
                      tone="subtle"
                      disabled={pending}
                      onClick={closeAddPanel}
                    >
                      {tc("cancel")}
                    </SettingsActionButton>
                    {selectedCandidates.length > 0 ? (
                      <span role="status" className="text-xs tabular-nums text-foreground-soft">
                        {t("labels.selected_count", { count: selectedCandidates.length })}
                      </span>
                    ) : null}
                  </div>
                </div>
              </SettingsSection>
            ) : (
              <SettingsActionButton
                ref={addTriggerRef}
                type="button"
                size="standalone"
                onClick={() => {
                  setAddError(null);
                  setAdding(true);
                }}
              >
                <Plus className="size-4" aria-hidden="true" />
                {t("labels.add_trigger")}
              </SettingsActionButton>
            )}
          </>
        ) : null}
      </div>
    </SettingsContentLayout>
  );
}
