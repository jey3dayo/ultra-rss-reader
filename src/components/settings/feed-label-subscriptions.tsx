import { ChevronLeft, Plus } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagDto } from "@/api/tauri-commands";
import {
  FeedLabelAddSection,
  FeedLabelAssignedSection,
  FeedLabelRemoveActionBar,
} from "@/components/settings/feed-label-subscription-sections";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SETTINGS_DETAIL_MAX_WIDTH_CLASS } from "@/components/settings/shared/settings-surface";
import { Button } from "@/design-system";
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

function toggleId(ids: readonly string[], id: string, checked: boolean) {
  if (checked) {
    return ids.includes(id) ? [...ids] : [...ids, id];
  }
  return ids.filter((value) => value !== id);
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
  const selectedAssignedSet = useMemo(() => new Set(selectedAssigned), [selectedAssigned]);
  const selectedCandidatesSet = useMemo(() => new Set(selectedCandidates), [selectedCandidates]);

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
      maxWidthClassName={SETTINGS_DETAIL_MAX_WIDTH_CLASS}
      alignTitleToCardContent
      outerTestId="feed-label-subscriptions-root"
      footer={
        feeds !== undefined && !adding ? (
          <FeedLabelRemoveActionBar
            selectedCount={selectedAssigned.length}
            pending={pending}
            pendingKind={pendingKind}
            error={removeError}
            onRemove={() => void removeSelected()}
          />
        ) : undefined
      }
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2">
          <SettingsActionButton
            type="button"
            tone="subtle"
            size="standalone"
            disabled={pending}
            onClick={() => {
              if (!pending) onBack();
            }}
            className="gap-0.5 bg-transparent px-2 shadow-none"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            {tc("back")}
          </SettingsActionButton>
          {feeds !== undefined && !adding ? (
            <Button
              ref={addTriggerRef}
              type="button"
              size="multiline"
              disabled={pending}
              onClick={() => {
                if (pending) return;
                setAddError(null);
                setRemoveError(null);
                setAdding(true);
              }}
            >
              <Plus className="size-4" aria-hidden="true" />
              {t("labels.add_trigger")}
            </Button>
          ) : null}
        </div>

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
            <FeedLabelAssignedSection
              feeds={assignedFeeds}
              selected={selectedAssignedSet}
              pending={pending}
              onToggle={(feedId, checked) => {
                setRemoveError(null);
                setSelectedAssigned((current) => toggleId(current, feedId, checked));
              }}
            />

            {adding ? (
              <FeedLabelAddSection
                feeds={filteredCandidates}
                availableCount={availableFeeds.length}
                selected={selectedCandidatesSet}
                query={query}
                pending={pending}
                pendingKind={pendingKind}
                error={addError}
                searchInputRef={searchInputRef}
                onQueryChange={setQuery}
                onToggle={(feedId, checked) => {
                  setAddError(null);
                  setSelectedCandidates((current) => toggleId(current, feedId, checked));
                }}
                onAdd={() => void addSelected()}
                onCancel={closeAddPanel}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </SettingsContentLayout>
  );
}
