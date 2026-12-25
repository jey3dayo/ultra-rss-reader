import { cn } from "cn";
import { ChevronRight, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_LIST_ROW_CLASS,
  SETTINGS_SECTION_PADDING_CLASS,
} from "@/components/settings/shared/settings-surface";
import type { TagViewItem } from "@/lib/tags.types";

type TagsSettingsListItem = TagViewItem & { countLabel?: string };

type TagsSettingsViewProps = {
  title: string;
  feedTagsHint: string;
  savedHeading: string;
  emptyState: string;
  loadPending?: boolean;
  loadFailureState?: string | null;
  retryLoad?: () => void;
  before?: ReactNode;
  createForm?: ReactNode;
  actionsDisabled?: boolean;
  tags: TagsSettingsListItem[];
  editAriaLabel: (name: string) => string;
  deleteAriaLabel: (name: string) => string;
  onEdit: (tagId: string) => void;
  onDelete: (tagId: string) => void;
  onOpenSubscriptions?: (tagId: string) => void;
  subscriptionCountAriaLabel?: (tag: TagsSettingsListItem) => string;
};

export function TagsSettingsView({
  title,
  feedTagsHint,
  savedHeading,
  emptyState,
  loadPending,
  loadFailureState,
  retryLoad,
  before,
  createForm,
  actionsDisabled,
  tags,
  editAriaLabel,
  deleteAriaLabel,
  onEdit,
  onDelete,
  onOpenSubscriptions,
  subscriptionCountAriaLabel,
}: TagsSettingsViewProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const ready = !loadPending && !loadFailureState;

  return (
    <SettingsContentLayout
      title={title}
      subtitle={feedTagsHint}
      titleLayout="stacked-left"
      outerTestId="tags-settings-root"
    >
      <div className="space-y-5">
        {before}
        {createForm}
        <SettingsSection
          heading={savedHeading}
          headingAccessory={
            ready ? (
              <span className="text-xs tabular-nums text-foreground-muted">
                {t("tag_manage.count", { count: tags.length })}
              </span>
            ) : undefined
          }
          surface="flat"
          className={SETTINGS_SECTION_PADDING_CLASS}
        >
          {loadFailureState ? (
            <div className="flex flex-wrap items-center gap-2">
              <SettingsErrorCard message={loadFailureState} />
              {retryLoad && (
                <SettingsActionButton onClick={retryLoad} disabled={loadPending}>
                  {t("tag_manage.reload")}
                </SettingsActionButton>
              )}
            </div>
          ) : loadPending ? (
            <p role="status" className="text-sm text-foreground-soft">
              {tc("loading")}
            </p>
          ) : tags.length === 0 ? (
            <p className="text-sm text-foreground-soft">{emptyState}</p>
          ) : (
            <ul className="@container/managed-tags m-0 list-none p-0">
              {tags.map((tag) => (
                <li
                  key={tag.id}
                  data-testid={`tags-settings-row-${tag.id}`}
                  className={cn(
                    "motion-contextual-surface flex items-center justify-between gap-2 border-b last:border-b-0",
                    SETTINGS_LIST_ROW_CLASS,
                    SETTINGS_DIVIDER_CLASS,
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      data-testid={`tags-settings-icon-${tag.id}`}
                      className={cn(
                        "mt-1 size-4 shrink-0 rounded-full",
                        tag.color ? undefined : "border border-foreground-muted bg-transparent",
                      )}
                      {...(tag.color ? { style: { backgroundColor: tag.color } } : {})}
                    />
                    <div className="min-w-0 flex-1 @sm/managed-tags:flex @sm/managed-tags:items-center @sm/managed-tags:gap-3">
                      <span
                        className="block min-w-0 flex-1 text-(length:--font-size-sm) leading-[1.45] break-words text-[color:var(--form-row-label)]"
                        dir="auto"
                      >
                        {tag.name}
                      </span>
                      {tag.countLabel &&
                        (onOpenSubscriptions ? (
                          <SettingsActionButton
                            type="button"
                            size="compact"
                            tone="subtle"
                            disabled={actionsDisabled}
                            aria-label={subscriptionCountAriaLabel?.(tag) ?? tag.countLabel}
                            data-feed-label-subscription-count={tag.id}
                            onClick={() => onOpenSubscriptions(tag.id)}
                            className="shrink-0 gap-0.5 px-1.5 text-xs font-normal tabular-nums text-foreground-soft"
                          >
                            {tag.countLabel}
                            <ChevronRight aria-hidden="true" className="size-3.5" />
                          </SettingsActionButton>
                        ) : (
                          <span className="block shrink-0 text-xs tabular-nums text-foreground-soft">
                            {tag.countLabel}
                          </span>
                        ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <SettingsActionButton
                      type="button"
                      size="icon"
                      tone="subtle"
                      disabled={actionsDisabled}
                      aria-label={editAriaLabel(tag.name)}
                      data-managed-tag-focus={tag.id}
                      onClick={() => onEdit(tag.id)}
                    >
                      <Pencil className="size-3.5" />
                    </SettingsActionButton>
                    <SettingsActionButton
                      type="button"
                      size="icon"
                      tone="danger"
                      disabled={actionsDisabled}
                      aria-label={deleteAriaLabel(tag.name)}
                      data-managed-tag-delete={tag.id}
                      onClick={() => onDelete(tag.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </SettingsActionButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SettingsSection>
      </div>
    </SettingsContentLayout>
  );
}
