import { cn } from "cn";
import { type RefObject, useId } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_CARD_CONTENT_INSET_CLASS,
  SETTINGS_DETAIL_MAX_WIDTH_CLASS,
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_LIST_ROW_CLASS,
} from "@/components/settings/shared/settings-surface";
import { Checkbox, Input } from "@/design-system";
import { resolveSiteHostLabel } from "@/lib/feed/feed";

type PendingKind = "add" | "remove" | null;

type FeedChecklistProps = {
  feeds: readonly FeedDto[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (feedId: string, checked: boolean) => void;
};

function FeedChecklist({ feeds, selected, disabled, onToggle }: FeedChecklistProps) {
  const prefix = useId();
  return (
    <ul className="m-0 list-none p-0">
      {feeds.map((feed) => {
        const id = `${prefix}-${feed.id}`;
        const host = resolveSiteHostLabel(feed.site_url, feed.url);
        const checked = selected.has(feed.id);
        return (
          <li key={feed.id} className={`border-b last:border-b-0 ${SETTINGS_DIVIDER_CLASS}`}>
            <label
              htmlFor={id}
              className={cn(
                "flex min-w-0 cursor-pointer items-center gap-2.5 rounded-md",
                SETTINGS_LIST_ROW_CLASS,
                checked && "bg-surface-selected",
              )}
            >
              <Checkbox
                id={id}
                tone="neutral"
                aria-label={feed.title}
                checked={checked}
                disabled={disabled}
                onCheckedChange={(onChecked) => onToggle(feed.id, onChecked)}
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

type FeedLabelAssignedSectionProps = {
  feeds: readonly FeedDto[];
  selected: ReadonlySet<string>;
  pending: boolean;
  onToggle: (feedId: string, checked: boolean) => void;
};

export function FeedLabelAssignedSection({ feeds, selected, pending, onToggle }: FeedLabelAssignedSectionProps) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection
      heading={t("labels.assigned_heading")}
      headingAccessory={<span className="text-xs tabular-nums text-foreground-muted">{feeds.length}</span>}
      surface="flat"
    >
      {feeds.length === 0 ? (
        <p className="text-sm text-foreground-soft">{t("labels.assigned_empty")}</p>
      ) : (
        <FeedChecklist feeds={feeds} selected={selected} disabled={pending} onToggle={onToggle} />
      )}
    </SettingsSection>
  );
}

type FeedLabelRemoveActionBarProps = {
  selectedCount: number;
  pending: boolean;
  pendingKind: PendingKind;
  error: string | null;
  onRemove: () => void;
};

export function FeedLabelRemoveActionBar({
  selectedCount,
  pending,
  pendingKind,
  error,
  onRemove,
}: FeedLabelRemoveActionBarProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  return (
    <section
      data-testid="feed-label-assigned-footer"
      aria-label={t("labels.assigned_heading")}
      className={cn("shrink-0 border-t", SETTINGS_DIVIDER_CLASS)}
      style={{ backgroundColor: "var(--settings-shell-content)" }}
    >
      <div
        className={cn(
          "mx-auto flex w-full flex-col gap-2 py-3",
          SETTINGS_DETAIL_MAX_WIDTH_CLASS,
          SETTINGS_CARD_CONTENT_INSET_CLASS,
        )}
      >
        {error ? <SettingsErrorCard message={error} ariaLive="assertive" /> : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {selectedCount > 0 ? (
            <span role="status" className="text-xs tabular-nums text-foreground-soft">
              {t("labels.selected_count", { count: selectedCount })}
            </span>
          ) : null}
          <SettingsLoadingActionButton
            type="button"
            size="compact"
            loading={pendingKind === "remove"}
            loadingLabel={tc("saving")}
            disabled={selectedCount === 0 || pending}
            onClick={onRemove}
          >
            {t("labels.remove_action")}
          </SettingsLoadingActionButton>
        </div>
      </div>
    </section>
  );
}

type FeedLabelAddSectionProps = {
  feeds: readonly FeedDto[];
  availableCount: number;
  selected: ReadonlySet<string>;
  query: string;
  pending: boolean;
  pendingKind: PendingKind;
  error: string | null;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (value: string) => void;
  onToggle: (feedId: string, checked: boolean) => void;
  onAdd: () => void;
  onCancel: () => void;
};

export function FeedLabelAddSection({
  feeds,
  availableCount,
  selected,
  query,
  pending,
  pendingKind,
  error,
  searchInputRef,
  onQueryChange,
  onToggle,
  onAdd,
  onCancel,
}: FeedLabelAddSectionProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  return (
    <SettingsSection
      heading={t("labels.add_trigger")}
      headingAccessory={<span className="text-xs tabular-nums text-foreground-muted">{availableCount}</span>}
      surface="flat"
    >
      <div className="space-y-3">
        <Input
          ref={searchInputRef}
          type="search"
          aria-label={t("labels.add_search_label")}
          placeholder={t("labels.add_search_placeholder")}
          value={query}
          disabled={pending}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
        {feeds.length === 0 ? (
          <p className="text-sm text-foreground-soft">
            {availableCount === 0 ? t("labels.add_empty") : t("labels.add_no_match")}
          </p>
        ) : (
          <FeedChecklist feeds={feeds} selected={selected} disabled={pending} onToggle={onToggle} />
        )}
        {error ? <SettingsErrorCard message={error} ariaLive="assertive" /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <SettingsLoadingActionButton
            type="button"
            size="compact"
            loading={pendingKind === "add"}
            loadingLabel={tc("adding")}
            disabled={selected.size === 0 || pending}
            onClick={onAdd}
          >
            {t("labels.add_submit")}
          </SettingsLoadingActionButton>
          <SettingsActionButton type="button" size="compact" tone="subtle" disabled={pending} onClick={onCancel}>
            {tc("cancel")}
          </SettingsActionButton>
          {selected.size > 0 ? (
            <span role="status" className="text-xs tabular-nums text-foreground-soft">
              {t("labels.selected_count", { count: selected.size })}
            </span>
          ) : null}
        </div>
      </div>
    </SettingsSection>
  );
}
